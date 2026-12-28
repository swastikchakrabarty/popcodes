"""Multi-agent contract auditing DAG orchestration, handoff verification, and receipts."""

import json
from typing import Any, cast
from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.adapters import AdapterError, AuditModelAdapter
from backend.adapters.deterministic import DeterministicAdapter
from backend.adapters.ollama_adapter import OllamaAdapter
from backend.config import Settings
from backend.core import dag
from backend.core.canonical import canonical, digest
from backend.core.ledger import append
from backend.core.offsets import source_digest
from backend.core.policy import evaluate_claim_set, missing_source_policy_flags
from backend.database.models import (
    Agent,
    Assignment,
    AuditArtifact,
    AuditExecution,
    AuditStep,
    ReceiptProof,
)
from backend.database.repositories import find_lease, require_agent
from backend.exceptions import Problem
from backend.schemas.audit import (
    ArtifactKind,
    ClaimSet,
    ExecuteRequest,
    ExecutionArtifactPayloadView,
    ExecutionArtifactView,
    ExecutionStatus,
    ExecutionStepView,
    ExecutionView,
    MemoStatus,
    RiskMemo,
    StageName,
    TaskReceiptView,
    TeamPlan,
    VerdictSet,
)
from backend.schemas.discovery import Discovery
from backend.schemas.market import Signed
from backend.services import discovery as discovery_service
from backend.services import execution as execution_service
from backend.services import receipts as receipt_service
from backend.services import registry as registry_service
from backend.services.authentication import signed_action
from backend.services.defects import record_verified_defect
from backend.services.execution_control import ExecutionBudget, ExecutionControl
from backend.services.tasks import describe, owned, require_task


def _validate_worker_lease(
    db: Session,
    agent_id: str,
    scope: str,
    creator_owner: str,
    now: int,
    *,
    config: Settings,
    assigned_task_id: str | None = None,
    allow_probation: bool = False,
) -> Agent:
    agent = require_agent(db, agent_id)
    if agent.owner_id == creator_owner:
        raise Problem(403, "OWNER_CONFLICT", "Participant shares owner with task creator")
    if agent.revoked_at is not None or agent.status in {"QUARANTINED", "REVOKED"}:
        raise Problem(403, "inactive_agent", "Participant agent is inactive")
    if agent.status == "PROBATION" and not allow_probation:
        raise Problem(403, "inactive_agent", "Participant role requires ACTIVE lifecycle")
    lease = find_lease(db, agent, scope)
    if lease is None:
        raise Problem(403, "missing_lease", "Participant lacks required scope lease")
    if lease.revoked_at is not None:
        raise Problem(403, "revoked_lease", "Participant scope lease was revoked")
    if not lease.issued_at <= now < lease.expires_at:
        raise Problem(403, "expired_lease", "Participant scope lease is outside validity")
    load = registry_service.current(db, agent_id, config, now)
    if load.availability == "OFFLINE":
        raise Problem(409, "AGENT_OFFLINE", "Participant heartbeat is stale or missing")
    if load.availability == "DRAINING":
        raise Problem(409, "AGENT_DRAINING", "Participant is not accepting work")
    # The assigned Scout already owns a slot; a verifier or backup must have a free one.
    own_reservation = assigned_task_id is not None and assigned_task_id in load.active_tasks
    if (load.available_capacity < 1 and not own_reservation) or (
        own_reservation and load.workload > load.maximum_concurrency
    ):
        raise Problem(409, "CONCURRENCY_LIMIT", "Participant has no available capacity")
    return agent


def _choose_backup(
    db: Session,
    task_id: str,
    requested_backup_id: str | None,
    creator_owner: str,
    excluded: set[str],
    excluded_owners: set[str],
    now: int,
    config: Settings,
) -> str | None:
    if requested_backup_id is not None:
        if requested_backup_id in excluded:
            raise Problem(403, "invalid_participants", "Backup agent must be independent")
        backup = _validate_worker_lease(
            db,
            requested_backup_id,
            "emit:claims",
            creator_owner,
            now,
            config=config,
            allow_probation=True,
        )
        if backup.owner_id in excluded_owners:
            raise Problem(403, "OWNER_CONFLICT", "Backup owner must be independent")
        return requested_backup_id

    try:
        run = discovery_service.latest(db, task_id)
        decision = Discovery.model_validate_json(run.result_json)
    except Problem:
        return None
    for alt in decision.ranked_alternates:
        if alt.agent_id in excluded:
            continue
        try:
            backup = _validate_worker_lease(
                db,
                alt.agent_id,
                "emit:claims",
                creator_owner,
                now,
                config=config,
                allow_probation=True,
            )
            if backup.owner_id not in excluded_owners:
                return alt.agent_id
        except Problem:
            continue
    return None


def discover_team(db: Session, task_id: str, config: Settings, now: int) -> TeamPlan:
    """Rank eligible independent Verifier and Synthesizer partners, without a human pick.

    Evaluate viable pairs rather than taking the top two greedily: a top-scoring
    verifier could share an owner with the only eligible synthesizer.
    """
    task = require_task(db, task_id)
    assignment = db.get(Assignment, task_id)
    if assignment is None or task.task_status != "ASSIGNED":
        raise Problem(409, "not_executable", "Assign the Scout before team discovery")
    creator = require_agent(db, task.creator_agent_id)
    scout = _validate_worker_lease(
        db,
        assignment.agent_id,
        "emit:claims",
        creator.owner_id,
        now,
        config=config,
        assigned_task_id=task_id,
        allow_probation=True,
    )
    excluded_owners = {creator.owner_id, scout.owner_id}
    eligible = [
        candidate
        for candidate in registry_service.profiles(db, config, now)
        if candidate.profile.owner_id not in excluded_owners
        and candidate.profile.status == "ACTIVE"
        and candidate.profile.availability == "ONLINE"
        and candidate.profile.available_capacity > 0
    ]
    eligible.sort(
        key=lambda candidate: (
            -candidate.effective_trust,
            -candidate.profile.available_capacity,
            candidate.profile.agent_id,
        )
    )
    verifiers = [
        c
        for c in eligible
        if "emit:verdicts" in c.profile.capabilities and "emit:verdicts" in c.profile.active_scopes
    ]
    synthesizers = [
        c
        for c in eligible
        if "emit:memo" in c.profile.capabilities and "emit:memo" in c.profile.active_scopes
    ]
    pairs = [
        (v, m) for v in verifiers for m in synthesizers if v.profile.owner_id != m.profile.owner_id
    ]
    if not pairs:
        raise Problem(
            409, "no_eligible_team", "No independent, available verification and synthesis pair"
        )
    verifier, synthesizer = min(
        pairs,
        key=lambda pair: (
            -(pair[0].effective_trust + pair[1].effective_trust),
            -(pair[0].profile.available_capacity + pair[1].profile.available_capacity),
            pair[0].profile.agent_id,
            pair[1].profile.agent_id,
        ),
    )
    owners = excluded_owners | {verifier.profile.owner_id, synthesizer.profile.owner_id}
    ids = {
        creator.agent_id,
        scout.agent_id,
        verifier.profile.agent_id,
        synthesizer.profile.agent_id,
    }
    backup = _choose_backup(db, task_id, None, creator.owner_id, ids, owners, now, config)
    return TeamPlan(
        task_id=task_id,
        scout_agent_id=scout.agent_id,
        verifier_agent_id=verifier.profile.agent_id,
        synthesizer_agent_id=synthesizer.profile.agent_id,
        backup_agent_id=backup,
        verifier_ranked=[c.profile.agent_id for c in verifiers],
        synthesizer_ranked=[c.profile.agent_id for c in synthesizers],
    )


def _record_stage(
    db: Session,
    *,
    execution_id: str,
    task_id: str,
    attempt: int,
    stage: StageName,
    agent_id: str,
    artifact_type: ArtifactKind,
    payload: ClaimSet | VerdictSet | RiskMemo,
    event_type: str | None,
    signature_reference: str | None,
    now: int,
) -> tuple[AuditStep, AuditArtifact]:
    body = payload.model_dump()
    artifact_hash = digest(body)
    event_seq = 0
    if event_type is not None:
        event = append(
            db,
            event_type,
            artifact_hash,
            actor=agent_id,
            task=task_id,
            metadata={"execution_id": execution_id, "attempt": attempt, "stage": stage},
        )
        event_seq = event.sequence_number
    else:
        from backend.core.ledger import head

        event_seq = head(db).sequence_number
    step = AuditStep(
        step_id=uuid4().hex,
        execution_id=execution_id,
        attempt=attempt,
        stage=stage,
        agent_id=agent_id,
        status="COMPLETED",
        ledger_sequence=event_seq,
        created_at=now,
    )
    db.add(step)
    db.flush()
    artifact = AuditArtifact(
        artifact_id=uuid4().hex,
        execution_id=execution_id,
        step_id=step.step_id,
        artifact_type=artifact_type,
        agent_id=agent_id,
        artifact_hash=artifact_hash,
        payload_json=canonical(body).decode(),
        signature_reference=signature_reference,
        created_at=now,
    )
    db.add(artifact)
    db.flush()
    return step, artifact


def _authenticate_stage[T: (ClaimSet, VerdictSet, RiskMemo)](
    db: Session,
    config: Settings,
    now: int,
    signed: Signed[T],
    expected_agent_id: str,
    expected_task_id: str,
    *,
    allow_probation: bool = False,
) -> tuple[T, str]:
    if signed.body.agent_id != expected_agent_id:
        raise Problem(403, "wrong_participant", "Signed envelope agent does not match stage role")
    with signed_action(
        db,
        config,
        now,
        signed.wire(),
        task_id=expected_task_id,
        worker_override=allow_probation,
    ):
        pass
    return signed.payload, digest(signed.model_dump())


def view(db: Session, row: AuditExecution) -> ExecutionView:
    steps = list(
        db.scalars(
            select(AuditStep)
            .filter_by(execution_id=row.execution_id)
            .order_by(AuditStep.attempt, AuditStep.created_at)
        )
    )
    artifacts = list(
        db.scalars(
            select(AuditArtifact)
            .filter_by(execution_id=row.execution_id)
            .order_by(AuditArtifact.created_at)
        )
    )
    proofs = list(db.scalars(select(ReceiptProof).filter_by(execution_id=row.execution_id)))
    receipt_views: list[TaskReceiptView] = [
        receipt_service.verify_receipt(db, p.receipt_id) for p in proofs
    ]
    memo: RiskMemo | None = None
    if row.memo_json is not None:
        try:
            memo = RiskMemo.model_validate_json(row.memo_json)
        except ValidationError as exc:
            raise Problem(409, "corrupt_execution", "Stored risk memo failed validation") from exc
    return ExecutionView(
        execution_id=row.execution_id,
        task_id=row.task_id,
        assignment_id=row.assignment_id,
        adapter_name=row.adapter_name,
        status=cast(ExecutionStatus, row.status),
        primary_scout_id=row.primary_scout_id,
        final_scout_id=row.final_scout_id,
        verifier_id=row.verifier_id,
        synthesizer_id=row.synthesizer_id,
        backup_escalated=row.backup_escalated,
        retry_count=row.retry_count,
        source_sha256=row.source_sha256,
        memo_status=cast(MemoStatus | None, row.memo_status),
        failure_reason=row.failure_reason,
        memo=memo,
        steps=[ExecutionStepView.model_validate(s, from_attributes=True) for s in steps],
        artifacts=[
            ExecutionArtifactView.model_validate(a, from_attributes=True) for a in artifacts
        ],
        receipts=receipt_views,
        started_at=row.started_at,
        completed_at=row.completed_at,
    )


def require_execution(db: Session, execution_id: str) -> AuditExecution:
    row = db.get(AuditExecution, execution_id)
    if row is None:
        raise Problem(404, "execution_not_found", "Unknown audit execution")
    return row


def artifact_payloads(db: Session, execution_id: str) -> list[ExecutionArtifactPayloadView]:
    require_execution(db, execution_id)
    stage_order = {"CLAIM_SET": 0, "VERDICT_SET": 1, "RISK_MEMO": 2}
    rows = list(
        db.execute(
            select(AuditArtifact, AuditStep.attempt)
            .join(AuditStep, AuditArtifact.step_id == AuditStep.step_id)
            .where(AuditArtifact.execution_id == execution_id)
        ).all()
    )
    rows.sort(key=lambda pair: (pair[1], stage_order.get(pair[0].artifact_type, 99)))
    out: list[ExecutionArtifactPayloadView] = []
    for row, _attempt in rows:
        try:
            decoded: object = json.loads(row.payload_json)
        except ValueError as exc:
            raise Problem(
                409, "corrupt_execution", "Stored audit artifact JSON is invalid"
            ) from exc
        if not isinstance(decoded, dict):
            raise Problem(409, "corrupt_execution", "Stored audit artifact must be a JSON object")
        payload_dict: dict[str, Any] = decoded
        out.append(
            ExecutionArtifactPayloadView(
                artifact_id=row.artifact_id,
                execution_id=row.execution_id,
                step_id=row.step_id,
                artifact_type=cast(ArtifactKind, row.artifact_type),
                agent_id=row.agent_id,
                artifact_hash=row.artifact_hash,
                signature_reference=row.signature_reference,
                created_at=row.created_at,
                payload=payload_dict,
            )
        )
    return out


def execute(
    db: Session,
    creator: Agent,
    task_id: str,
    req: ExecuteRequest,
    config: Settings,
    now: int,
    *,
    adapter_override: AuditModelAdapter | None = None,
    execution_control: ExecutionControl | None = None,
) -> ExecutionView:
    task = owned(db, task_id, creator, req.specification_hash)
    spec = describe(db, task)
    budget = ExecutionBudget(
        min(spec.maximum_execution_time, (spec.task_deadline - now) / 1000), execution_control
    )
    assignment = db.get(Assignment, task_id)
    if assignment is None or task.task_status != "ASSIGNED":
        raise Problem(409, "not_executable", "Task must be assigned before execution")

    primary_scout_id = assignment.agent_id
    team_plan = None
    if req.verifier_agent_id is None or req.synthesizer_agent_id is None:
        team_plan = discover_team(db, task_id, config, now)
        verifier_id = team_plan.verifier_agent_id
        synthesizer_id = team_plan.synthesizer_agent_id
    else:
        verifier_id = req.verifier_agent_id
        synthesizer_id = req.synthesizer_agent_id
    if len({creator.agent_id, primary_scout_id, verifier_id, synthesizer_id}) != 4:
        raise Problem(
            403,
            "invalid_participants",
            "Creator, scout, verifier, and synthesizer must be distinct agents",
        )

    primary = _validate_worker_lease(
        db,
        primary_scout_id,
        "emit:claims",
        creator.owner_id,
        now,
        config=config,
        assigned_task_id=task_id,
        allow_probation=True,
    )
    verifier = _validate_worker_lease(
        db, verifier_id, "emit:verdicts", creator.owner_id, now, config=config
    )
    synthesizer = _validate_worker_lease(
        db, synthesizer_id, "emit:memo", creator.owner_id, now, config=config
    )
    distinct_owners = {creator.owner_id, primary.owner_id, verifier.owner_id, synthesizer.owner_id}
    if len(distinct_owners) != 4:
        raise Problem(403, "OWNER_CONFLICT", "Audit participants must have independent owners")
    backup_scout_id = _choose_backup(
        db,
        task_id,
        req.backup_agent_id,
        creator.owner_id,
        {creator.agent_id, primary_scout_id, verifier_id, synthesizer_id},
        distinct_owners,
        now,
        config,
    )

    if team_plan is not None:
        append(
            db,
            "AUDIT_TEAM_DISCOVERED",
            digest(team_plan.model_dump()),
            actor=creator.agent_id,
            task=task_id,
            metadata={
                "scout": primary_scout_id,
                "verifier": verifier_id,
                "synthesizer": synthesizer_id,
                "policy": "aegismesh.team.v1",
            },
        )
    sha = source_digest(req.contract_text)
    adapter: AuditModelAdapter = (
        adapter_override
        if adapter_override is not None
        else (DeterministicAdapter() if req.adapter == "deterministic" else OllamaAdapter(config))
    )
    exec_row = execution_service.start(
        db,
        task,
        assignment,
        creator,
        adapter_name=adapter.name,
        primary_scout_id=primary_scout_id,
        verifier_id=verifier_id,
        synthesizer_id=synthesizer_id,
        source_sha256=sha,
        now=now,
    )

    final_scout_id = primary_scout_id
    backup_escalated = False
    retry_count = 0
    handoffs = req.signed_handoffs
    verified_defects: set[str] = set()
    stage_transaction = db.begin_nested()

    try:
        budget.checkpoint()
        # Attempt 1: SCOUT -> VERIFIER
        if handoffs is not None:
            claim_set_1, claim_sig_1 = _authenticate_stage(
                db,
                config,
                now,
                handoffs.claim_attempt_1,
                primary_scout_id,
                task_id,
                allow_probation=True,
            )
            if (
                claim_set_1.task_id != task_id
                or claim_set_1.attempt != 1
                or claim_set_1.agent_id != primary_scout_id
            ):
                raise Problem(409, "invalid_artifact_binding", "ClaimSet metadata mismatch")
        else:
            claim_set_1 = budget.call(
                lambda: adapter.extract_claims(
                    task_id, primary_scout_id, 1, req.contract_text, scenario=req.scenario
                )
            )
            claim_sig_1 = None

        budget.checkpoint()
        _record_stage(
            db,
            execution_id=exec_row.execution_id,
            task_id=task_id,
            attempt=1,
            stage="SCOUT",
            agent_id=primary_scout_id,
            artifact_type="CLAIM_SET",
            payload=claim_set_1,
            event_type="CLAIM_SET_RECORDED",
            signature_reference=claim_sig_1,
            now=now,
        )

        # Verifier ALWAYS runs deterministic offset + policy checks server-side.
        det_verdicts_1, det_contradiction_1 = evaluate_claim_set(
            req.contract_text, sha, claim_set_1
        )
        if handoffs is not None:
            verdict_set_1, verdict_sig_1 = _authenticate_stage(
                db, config, now, handoffs.verdict_attempt_1, verifier_id, task_id
            )
            if (
                verdict_set_1.task_id != task_id
                or verdict_set_1.attempt != 1
                or verdict_set_1.agent_id != verifier_id
                or verdict_set_1.source_sha256 != sha
                or verdict_set_1.claim_set_hash != digest(claim_set_1.model_dump())
                or verdict_set_1.verdicts != det_verdicts_1
                or verdict_set_1.has_contradiction != det_contradiction_1
                or verdict_set_1.missing_policy_flags
                != missing_source_policy_flags(req.contract_text, det_verdicts_1)
            ):
                raise Problem(
                    409, "verdict_mismatch", "Signed verdicts disagree with deterministic policy"
                )
        else:
            verdict_set_1 = budget.call(
                lambda: adapter.verify_claims(
                    task_id, verifier_id, 1, req.contract_text, claim_set_1
                )
            )
            verdict_sig_1 = None

        budget.checkpoint()
        _record_stage(
            db,
            execution_id=exec_row.execution_id,
            task_id=task_id,
            attempt=1,
            stage="VERIFIER",
            agent_id=verifier_id,
            artifact_type="VERDICT_SET",
            payload=verdict_set_1,
            event_type="VERDICT_SET_RECORDED",
            signature_reference=verdict_sig_1,
            now=now,
        )

        if handoffs is not None and (
            any(v.status != "PASS" for v in det_verdicts_1)
            or missing_source_policy_flags(req.contract_text, det_verdicts_1)
        ):
            verified_defects.add(primary_scout_id)
        final_claims = claim_set_1
        final_verdicts = verdict_set_1
        final_claim_sig: str | None = claim_sig_1
        final_verdict_sig: str | None = verdict_sig_1

        if dag.should_retry(1, verdict_set_1):
            retry_count = 1
            attempt_2_scout, backup_escalated = dag.select_attempt_worker(
                2, primary_scout_id, backup_scout_id
            )
            append(
                db,
                "CONTRADICTION_RETRY_TRIGGERED",
                digest(verdict_set_1.model_dump()),
                actor=verifier_id,
                task=task_id,
                metadata={
                    "execution_id": exec_row.execution_id,
                    "attempt": 2,
                    "target_agent": attempt_2_scout,
                },
            )
            if backup_escalated:
                append(
                    db,
                    "BACKUP_AGENT_ESCALATED",
                    digest({"primary": primary_scout_id, "backup": attempt_2_scout}),
                    actor=creator.agent_id,
                    task=task_id,
                    metadata={
                        "execution_id": exec_row.execution_id,
                        "primary_agent": primary_scout_id,
                        "backup_agent": attempt_2_scout,
                    },
                )
            final_scout_id = attempt_2_scout

            if handoffs is not None:
                if handoffs.claim_attempt_2 is None or handoffs.verdict_attempt_2 is None:
                    raise Problem(
                        409,
                        "missing_retry_handoff",
                        "Signed contradiction retry requires attempt 2 envelopes",
                    )
                claim_set_2, claim_sig_2 = _authenticate_stage(
                    db,
                    config,
                    now,
                    handoffs.claim_attempt_2,
                    attempt_2_scout,
                    task_id,
                    allow_probation=True,
                )
                if (
                    claim_set_2.task_id != task_id
                    or claim_set_2.attempt != 2
                    or claim_set_2.agent_id != attempt_2_scout
                ):
                    raise Problem(409, "invalid_artifact_binding", "Retry ClaimSet mismatch")
            else:
                claim_set_2 = budget.call(
                    lambda: adapter.extract_claims(
                        task_id, attempt_2_scout, 2, req.contract_text, scenario=req.scenario
                    )
                )
                claim_sig_2 = None

            budget.checkpoint()
            _record_stage(
                db,
                execution_id=exec_row.execution_id,
                task_id=task_id,
                attempt=2,
                stage="SCOUT",
                agent_id=attempt_2_scout,
                artifact_type="CLAIM_SET",
                payload=claim_set_2,
                event_type="CLAIM_SET_RECORDED",
                signature_reference=claim_sig_2,
                now=now,
            )

            det_verdicts_2, det_contradiction_2 = evaluate_claim_set(
                req.contract_text, sha, claim_set_2
            )
            if handoffs is not None:
                assert handoffs.verdict_attempt_2 is not None
                verdict_set_2, verdict_sig_2 = _authenticate_stage(
                    db, config, now, handoffs.verdict_attempt_2, verifier_id, task_id
                )
                if (
                    verdict_set_2.task_id != task_id
                    or verdict_set_2.attempt != 2
                    or verdict_set_2.agent_id != verifier_id
                    or verdict_set_2.source_sha256 != sha
                    or verdict_set_2.claim_set_hash != digest(claim_set_2.model_dump())
                    or verdict_set_2.verdicts != det_verdicts_2
                    or verdict_set_2.has_contradiction != det_contradiction_2
                    or verdict_set_2.missing_policy_flags
                    != missing_source_policy_flags(req.contract_text, det_verdicts_2)
                ):
                    raise Problem(
                        409,
                        "verdict_mismatch",
                        "Signed retry verdicts disagree with deterministic policy",
                    )
            else:
                verdict_set_2 = budget.call(
                    lambda: adapter.verify_claims(
                        task_id, verifier_id, 2, req.contract_text, claim_set_2
                    )
                )
                verdict_sig_2 = None

            budget.checkpoint()
            _record_stage(
                db,
                execution_id=exec_row.execution_id,
                task_id=task_id,
                attempt=2,
                stage="VERIFIER",
                agent_id=verifier_id,
                artifact_type="VERDICT_SET",
                payload=verdict_set_2,
                event_type="VERDICT_SET_RECORDED",
                signature_reference=verdict_sig_2,
                now=now,
            )

            if handoffs is not None and (
                any(v.status != "PASS" for v in det_verdicts_2)
                or missing_source_policy_flags(req.contract_text, det_verdicts_2)
            ):
                verified_defects.add(attempt_2_scout)
            final_claims = claim_set_2
            final_verdicts = verdict_set_2
            final_claim_sig = claim_sig_2
            final_verdict_sig = verdict_sig_2

        # Mint signed co-task receipt for final Scout -> Verifier handoff.
        receipt_1 = receipt_service.mint(
            db,
            task_id=task_id,
            execution_id=exec_row.execution_id,
            from_agent=final_scout_id,
            to_agent=verifier_id,
            artifact_hash=digest(final_claims.model_dump()),
            verifier_verdict_hash=digest(final_verdicts.model_dump()),
            from_signature_reference=final_claim_sig,
            verdict_signature_reference=final_verdict_sig,
            now=now,
        )

        expected_memo = dag.synthesize_memo(
            task_id, synthesizer_id, sha, final_claims, final_verdicts, [receipt_1.receipt_id]
        )
        if handoffs is not None:
            memo, memo_sig = _authenticate_stage(
                db, config, now, handoffs.memo, synthesizer_id, task_id
            )
        else:
            memo = budget.call(
                lambda: adapter.synthesize_memo(
                    task_id,
                    synthesizer_id,
                    req.contract_text,
                    final_claims,
                    final_verdicts,
                    [receipt_1.receipt_id],
                )
            )
            memo_sig = None

        # A valid signature proves who submitted a memo, not that its contents are
        # correct. Compare the entire typed memo to the server-derived verified
        # result, including claim evidence, omissions, receipt IDs, and summary.
        if memo != expected_memo:
            raise Problem(
                409,
                "unverified_claim_in_memo",
                "Synthesizer memo differs from the verified result",
            )

        budget.checkpoint()
        _record_stage(
            db,
            execution_id=exec_row.execution_id,
            task_id=task_id,
            attempt=1 + retry_count,
            stage="SYNTHESIZER",
            agent_id=synthesizer_id,
            artifact_type="RISK_MEMO",
            payload=memo,
            event_type=None,
            signature_reference=memo_sig,
            now=now,
        )

        # Mint signed co-task receipt for Verifier -> Synthesizer handoff.
        receipt_service.mint(
            db,
            task_id=task_id,
            execution_id=exec_row.execution_id,
            from_agent=verifier_id,
            to_agent=synthesizer_id,
            artifact_hash=digest(memo.model_dump()),
            verifier_verdict_hash=digest(final_verdicts.model_dump()),
            from_signature_reference=final_verdict_sig,
            verdict_signature_reference=memo_sig,
            now=now,
        )

        with budget.completing():
            execution_service.complete(
                db,
                exec_row,
                task,
                memo,
                final_scout_id=final_scout_id,
                backup_escalated=backup_escalated,
                retry_count=retry_count,
                now=now,
            )
            stage_transaction.commit()
    except AdapterError as exc:
        stage_transaction.rollback()
        verified_defects.clear()
        execution_service.fail(
            db,
            exec_row,
            task,
            exc.code,
            final_scout_id=final_scout_id,
            backup_escalated=backup_escalated,
            retry_count=retry_count,
            now=now,
        )

    except BaseException:
        stage_transaction.rollback()
        raise

    # Only cryptographically authenticated bad outputs trigger a penalty. Apply
    # at terminal state, after reservations are released, once per worker/task.
    for bad_agent_id in sorted(verified_defects):
        record_verified_defect(db, bad_agent_id, task_id, config, now)
    return view(db, exec_row)
