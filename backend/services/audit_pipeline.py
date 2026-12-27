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
from backend.core.policy import evaluate_claim_set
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
    VerdictSet,
)
from backend.schemas.discovery import Discovery
from backend.schemas.market import Signed
from backend.services import discovery as discovery_service
from backend.services import execution as execution_service
from backend.services import receipts as receipt_service
from backend.services.authentication import signed_action
from backend.services.tasks import owned


def _validate_worker_lease(
    db: Session,
    agent_id: str,
    scope: str,
    creator_owner: str,
    now: int,
    *,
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
    return agent


def _choose_backup(
    db: Session,
    task_id: str,
    req: ExecuteRequest,
    creator_owner: str,
    excluded: set[str],
    now: int,
) -> str | None:
    if req.backup_agent_id is not None:
        if req.backup_agent_id in excluded:
            raise Problem(403, "invalid_participants", "Backup agent must be independent")
        _validate_worker_lease(
            db, req.backup_agent_id, "emit:claims", creator_owner, now, allow_probation=True
        )
        return req.backup_agent_id

    try:
        run = discovery_service.latest(db, task_id)
        decision = Discovery.model_validate_json(run.result_json)
    except Problem:
        return None
    for alt in decision.ranked_alternates:
        if alt.agent_id in excluded:
            continue
        try:
            _validate_worker_lease(
                db, alt.agent_id, "emit:claims", creator_owner, now, allow_probation=True
            )
            return alt.agent_id
        except Problem:
            continue
    return None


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
) -> ExecutionView:
    task = owned(db, task_id, creator, req.specification_hash)
    assignment = db.get(Assignment, task_id)
    if assignment is None or task.task_status != "ASSIGNED":
        raise Problem(409, "not_executable", "Task must be assigned before execution")

    primary_scout_id = assignment.agent_id
    verifier_id = req.verifier_agent_id
    synthesizer_id = req.synthesizer_agent_id
    if len({creator.agent_id, primary_scout_id, verifier_id, synthesizer_id}) != 4:
        raise Problem(
            403,
            "invalid_participants",
            "Creator, scout, verifier, and synthesizer must be distinct agents",
        )

    _validate_worker_lease(
        db, primary_scout_id, "emit:claims", creator.owner_id, now, allow_probation=True
    )
    _validate_worker_lease(db, verifier_id, "emit:verdicts", creator.owner_id, now)
    _validate_worker_lease(db, synthesizer_id, "emit:memo", creator.owner_id, now)
    backup_scout_id = _choose_backup(
        db,
        task_id,
        req,
        creator.owner_id,
        {creator.agent_id, primary_scout_id, verifier_id, synthesizer_id},
        now,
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

    try:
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
            if claim_set_1.task_id != task_id or claim_set_1.attempt != 1:
                raise Problem(409, "invalid_artifact_binding", "ClaimSet metadata mismatch")
        else:
            claim_set_1 = adapter.extract_claims(
                task_id, primary_scout_id, 1, req.contract_text, scenario=req.scenario
            )
            claim_sig_1 = None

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
                or verdict_set_1.claim_set_hash != digest(claim_set_1.model_dump())
                or verdict_set_1.verdicts != det_verdicts_1
                or verdict_set_1.has_contradiction != det_contradiction_1
            ):
                raise Problem(
                    409, "verdict_mismatch", "Signed verdicts disagree with deterministic policy"
                )
        else:
            verdict_set_1 = adapter.verify_claims(
                task_id, verifier_id, 1, req.contract_text, claim_set_1
            )
            verdict_sig_1 = None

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
                if claim_set_2.task_id != task_id or claim_set_2.attempt != 2:
                    raise Problem(409, "invalid_artifact_binding", "Retry ClaimSet mismatch")
            else:
                claim_set_2 = adapter.extract_claims(
                    task_id, attempt_2_scout, 2, req.contract_text, scenario=req.scenario
                )
                claim_sig_2 = None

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
                    or verdict_set_2.claim_set_hash != digest(claim_set_2.model_dump())
                    or verdict_set_2.verdicts != det_verdicts_2
                    or verdict_set_2.has_contradiction != det_contradiction_2
                ):
                    raise Problem(
                        409,
                        "verdict_mismatch",
                        "Signed retry verdicts disagree with deterministic policy",
                    )
            else:
                verdict_set_2 = adapter.verify_claims(
                    task_id, verifier_id, 2, req.contract_text, claim_set_2
                )
                verdict_sig_2 = None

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
            verified_ids = {c.claim_id for c in expected_memo.verified_claims}
            submitted_ids = {c.claim_id for c in memo.verified_claims}
            if (
                memo.task_id != task_id
                or memo.source_sha256 != sha
                or memo.memo_status != expected_memo.memo_status
                or not submitted_ids <= verified_ids
                or receipt_1.receipt_id not in memo.receipt_references
                or set(memo.policy_flags) != set(expected_memo.policy_flags)
            ):
                raise Problem(
                    409,
                    "unverified_claim_in_memo",
                    "Synthesizer memo included unverified claims or invalid status",
                )
        else:
            memo = adapter.synthesize_memo(
                task_id,
                synthesizer_id,
                req.contract_text,
                final_claims,
                final_verdicts,
                [receipt_1.receipt_id],
            )
            memo_sig = None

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
    except AdapterError as exc:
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

    return view(db, exec_row)
