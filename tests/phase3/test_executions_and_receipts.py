import httpx
import pytest
from sqlalchemy import select

from backend.adapters.ollama_adapter import OllamaAdapter
from backend.database.models import (
    Agent,
    Assignment,
    AuditExecution,
    Lease,
    Receipt,
    ReceiptProof,
    Task,
)
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.services.audit_pipeline import execute
from backend.services.execution import start as exec_start
from backend.services.receipts import mint as mint_receipt
from backend.services.revocation import revoke
from scripts.demo_phase3 import (
    CLEAN_CONTRACT,
    REFUSAL_CONTRACT,
    RETRY_CONTRACT,
    build_signed_handoffs,
    sign_action_envelope,
)


async def test_signed_3agent_execution_and_receipts(audit_lab, assigned_task, client, engine):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="clean",
    )
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "backup_agent_id": "backup_scout",
        "adapter": "deterministic",
        "scenario": "clean",
        "signed_handoffs": handoffs,
    }
    res = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 201
    )
    assert res["status"] == "COMPLETED"
    assert res["memo_status"] == "COMPLETE"
    assert res["retry_count"] == 0 and not res["backup_escalated"]
    assert set(res["memo"]["policy_flags"]) == {
        "MISSING_CURE_PERIOD",
        "UNCAPPED_LIABILITY",
        "UNILATERAL_IP_ASSIGNMENT",
    }
    assert len(res["receipts"]) == 2
    assert res["receipts"][0]["receipt_id"] in res["memo"]["receipt_references"]

    # Nonces advanced for all participating independent keys.
    for agent_id in ("scout_01", "verifier_01", "synthesizer_01"):
        assert (await client.get(f"agents/{agent_id}")).json()["last_accepted_nonce"] >= 2

    # Reservations released & task completed.
    assert (await client.get(f"tasks/{task_id}")).json()["status"] == "COMPLETED"
    assert (await client.get("agents/scout_01")).json()["stake_locked"] == 0
    assert (await client.get("agents/scout_01/workload")).json()["active_tasks"] == []

    # Execution & receipt read endpoints verify proofs cleanly.
    exec_id = res["execution_id"]
    assert (await client.get(f"executions/{exec_id}")).json() == res
    assert (await client.get(f"tasks/{task_id}/executions")).json()["items"] == [res]
    rcpt_id = res["receipts"][0]["receipt_id"]
    assert (await client.get(f"receipts/{rcpt_id}")).json() == res["receipts"][0]

    # Ledger contains required Phase 3 events without leaking contract text or signatures.
    trace = await client.get(f"trace/{task_id}?limit=100")
    event_types = {e["event_type"] for e in trace.json()["items"]}
    assert {
        "EXECUTION_STARTED",
        "CLAIM_SET_RECORDED",
        "VERDICT_SET_RECORDED",
        "RECEIPT_MINTED",
        "EXECUTION_COMPLETED",
        "RESERVATION_RELEASED",
    } <= event_types
    assert "monthly compliance reports" not in trace.text
    assert handoffs["claim_attempt_1"]["signature"] not in trace.text
    assert (await client.get("ledger/verify")).json()["valid"]

    # Cannot execute an already completed task.
    await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 409
    )


async def test_contradiction_retry_backup_failover_and_single_retry_cap(
    audit_lab, assigned_task, client
):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        RETRY_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="backup_failover",
    )
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": RETRY_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "adapter": "deterministic",
        "scenario": "backup_failover",
        "signed_handoffs": handoffs,
    }
    res = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 201
    )
    assert res["status"] == "COMPLETED"
    assert res["retry_count"] == 1
    assert res["backup_escalated"] is True
    assert res["primary_scout_id"] == "scout_01"
    assert res["final_scout_id"] == "backup_scout"
    events = {
        e["event_type"] for e in (await client.get(f"trace/{task_id}?limit=100")).json()["items"]
    }
    assert {"CONTRADICTION_RETRY_TRIGGERED", "BACKUP_AGENT_ESCALATED"} <= events


async def test_insufficient_evidence_refusal_and_single_retry_cap(audit_lab, assigned_task):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": REFUSAL_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "adapter": "deterministic",
        "scenario": "insufficient_evidence",
    }
    res = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 201
    )
    assert res["status"] == "COMPLETED"
    assert res["retry_count"] == 1
    assert res["memo_status"] == "INSUFFICIENT_EVIDENCE"
    assert res["memo"]["verified_claims"] == []
    assert len(res["memo"]["omitted_claim_ids"]) == 1


async def test_forged_handoff_and_forged_receipt_detection(
    audit_lab, assigned_task, client, engine
):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    # Forged memo attempting to sneak an unverified claim or wrong verdict fails with 409.
    handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="clean",
    )
    bad_verdict = {**handoffs["verdict_attempt_1"]["payload"], "has_contradiction": True}
    from scripts.demo_phase3 import sign_action_envelope

    tampered = {
        **handoffs,
        "verdict_attempt_1": sign_action_envelope(
            audit_lab, "verifier_01", "submit_verdicts", "emit:verdicts", task_id, bad_verdict
        ),
    }
    req = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "signed_handoffs": tampered,
    }
    bad_res = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, req, 409
    )
    assert bad_res["error"]["code"] == "verdict_mismatch"

    # Now execute cleanly and verify tampered receipts fail with 409 forged_receipt.
    ok_req = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
    }
    done = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, ok_req, 201
    )
    rcpt_id = done["receipts"][0]["receipt_id"]
    with transaction(engine, write=True) as db:
        db.get_one(Receipt, rcpt_id).artifact_hash = "0" * 64
    forged = await client.get(f"receipts/{rcpt_id}")
    assert forged.status_code == 409 and forged.json()["error"]["code"] == "forged_receipt"
    assert (await client.get("receipts/unknown_receipt")).status_code == 404


async def test_ollama_fail_closed_releases_reservations_and_logs_failure(
    app, audit_lab, assigned_task, client, engine
):
    spec, _ = assigned_task
    task_id = spec["task_id"]

    def bad_ollama(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timeout", request=request)

    adapter = OllamaAdapter(app.state.settings, transport=httpx.MockTransport(bad_ollama))
    with transaction(engine, write=True) as db:
        creator = db.get_one(Agent, "creator")
        from backend.schemas.audit import ExecuteRequest

        res = execute(
            db,
            creator,
            task_id,
            ExecuteRequest(
                specification_hash=spec["specification_hash"],
                contract_text=CLEAN_CONTRACT,
                verifier_agent_id="verifier_01",
                synthesizer_agent_id="synthesizer_01",
                adapter="ollama",
            ),
            app.state.settings,
            audit_lab.now,
            adapter_override=adapter,
        )
    assert res.status == "FAILED" and res.failure_reason == "adapter_timeout"
    assert (await client.get(f"tasks/{task_id}")).json()["status"] == "FAILED"
    assert (await client.get("agents/scout_01")).json()["stake_locked"] == 0
    assert (await client.get("agents/scout_01/workload")).json()["active_tasks"] == []
    events = {
        e["event_type"] for e in (await client.get(f"trace/{task_id}?limit=100")).json()["items"]
    }
    assert {"EXECUTION_STARTED", "EXECUTION_FAILED", "RESERVATION_RELEASED"} <= events
    assert (await client.get("ledger/verify")).json()["valid"]


async def test_execution_guards_and_participant_checks(audit_lab, assigned_task, client, engine):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    base = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
    }
    # Duplicate participant role rejected.
    bad_roles = {**base, "synthesizer_agent_id": "verifier_01"}
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, bad_roles, 403
        )
    )["error"]["code"] == "invalid_participants"

    # Revoked verifier rejected.
    with transaction(engine, write=True) as db:
        revoke(db, "verifier_01")
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, base, 403
        )
    )["error"]["code"] == "inactive_agent"


async def test_additional_pipeline_receipt_and_auth_guards(
    audit_lab, assigned_task, client, engine
):
    spec, _ = assigned_task
    task_id = spec["task_id"]

    assert (await client.get("executions/missing_exec")).status_code == 404

    base = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
    }

    with transaction(engine, write=True) as db:
        db.get_one(Agent, "verifier_01").status = "PROBATION"
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, base, 403
        )
    )["error"]["code"] == "inactive_agent"

    with transaction(engine, write=True) as db:
        db.get_one(Agent, "verifier_01").status = "ACTIVE"
        db.get_one(Agent, "verifier_01").owner_id = "owner_creator"
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, base, 403
        )
    )["error"]["code"] == "OWNER_CONFLICT"

    with transaction(engine, write=True) as db:
        db.get_one(Agent, "verifier_01").owner_id = "owner_verifier_01"
        revoke(db, "verifier_01", "emit:verdicts")
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, base, 403
        )
    )["error"]["code"] == "revoked_lease"

    with transaction(engine, write=True) as db:
        lease = db.scalars(
            select(Lease).filter_by(agent_id="verifier_01", allowed_scope="emit:verdicts")
        ).one()
        lease.revoked_at = None
        lease.expires_at = audit_lab.now
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, base, 403
        )
    )["error"]["code"] == "expired_lease"

    with transaction(engine, write=True) as db:
        lease = db.scalars(
            select(Lease).filter_by(agent_id="verifier_01", allowed_scope="emit:verdicts")
        ).one()
        lease.expires_at = audit_lab.now + 100000

    bad_backup = {**base, "backup_agent_id": "scout_01"}
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, bad_backup, 403
        )
    )["error"]["code"] == "invalid_participants"

    handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="clean",
    )
    wrong_stage = {
        **base,
        "signed_handoffs": {
            **handoffs,
            "claim_attempt_1": sign_action_envelope(
                audit_lab,
                "verifier_01",
                "submit_claims",
                "emit:claims",
                task_id,
                handoffs["claim_attempt_1"]["payload"],
            ),
        },
    }
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, wrong_stage, 403
        )
    )["error"]["code"] == "wrong_participant"

    bad_memo_payload = {**handoffs["memo"]["payload"], "policy_flags": []}
    bad_memo_req = {
        **base,
        "signed_handoffs": {
            **handoffs,
            "memo": sign_action_envelope(
                audit_lab, "synthesizer_01", "submit_memo", "emit:memo", task_id, bad_memo_payload
            ),
        },
    }
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, bad_memo_req, 409
        )
    )["error"]["code"] == "unverified_claim_in_memo"

    retry_h = build_signed_handoffs(
        audit_lab,
        task_id,
        RETRY_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="backup_failover",
    )
    missing_retry = {
        **base,
        "contract_text": RETRY_CONTRACT,
        "signed_handoffs": {
            "claim_attempt_1": retry_h["claim_attempt_1"],
            "verdict_attempt_1": retry_h["verdict_attempt_1"],
            "memo": retry_h["memo"],
        },
    }
    assert (
        await audit_lab.send(
            f"tasks/{task_id}/execute", "creator", "execute_task", task_id, missing_retry, 409
        )
    )["error"]["code"] == "missing_retry_handoff"

    with transaction(engine, write=True) as db:
        with pytest.raises(Problem) as exc:
            exec_start(
                db,
                db.get_one(Task, task_id),
                db.get_one(Assignment, task_id),
                db.get_one(Agent, "creator"),
                adapter_name="deterministic",
                primary_scout_id="scout_01",
                verifier_id="verifier_01",
                synthesizer_id="synthesizer_01",
                source_sha256="a" * 64,
                now=spec["task_deadline"],
            )
        assert exc.value.code == "task_expired"

    fresh_handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="clean",
    )
    done = await audit_lab.send(
        f"tasks/{task_id}/execute",
        "creator",
        "execute_task",
        task_id,
        {**base, "signed_handoffs": fresh_handoffs},
        201,
    )
    rcpt_id = done["receipts"][0]["receipt_id"]
    with transaction(engine, write=True) as db:
        with pytest.raises(Problem) as exc:
            mint_receipt(
                db,
                task_id=task_id,
                execution_id=done["execution_id"],
                from_agent="scout_01",
                to_agent="scout_01",
                artifact_hash="a" * 64,
                verifier_verdict_hash="b" * 64,
                now=audit_lab.now,
            )
        assert exc.value.code == "invalid_receipt"
        db.get_one(ReceiptProof, rcpt_id).from_signature_reference = "0" * 64
    assert (await client.get(f"receipts/{rcpt_id}")).status_code == 409

    with transaction(engine, write=True) as db:
        db.get_one(ReceiptProof, rcpt_id).payload_json = "{"
    assert (await client.get(f"receipts/{rcpt_id}")).status_code == 409

    with transaction(engine, write=True) as db:
        db.delete(db.get_one(ReceiptProof, rcpt_id))
    assert (await client.get(f"receipts/{rcpt_id}")).status_code == 409

    with transaction(engine, write=True) as db:
        db.get_one(AuditExecution, done["execution_id"]).memo_json = "{"
    assert (await client.get(f"executions/{done['execution_id']}")).status_code == 409


@pytest.mark.parametrize(
    "mutation",
    [
        "quote",
        "offset",
        "summary",
        "claim_summary",
        "receipt",
        "omitted",
        "missing_claim",
        "duplicate_claim",
        "agent_id",
    ],
)
async def test_signed_memo_requires_exact_verified_result(
    audit_lab, assigned_task, client, mutation
):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="clean",
    )
    memo = handoffs["memo"]["payload"]
    if mutation == "quote":
        memo["verified_claims"][0]["quote"] = "SYNTHETIC QUOTE NOT IN THE CONTRACT"
    elif mutation == "offset":
        memo["verified_claims"][0]["start_offset"] += 1
    elif mutation == "summary":
        memo["summary"] = "Invented risk summary"
    elif mutation == "claim_summary":
        memo["verified_claims"][0]["summary"] = "Invented claim summary"
    elif mutation == "receipt":
        memo["receipt_references"].append("fabricated_receipt")
    elif mutation == "omitted":
        memo["omitted_claim_ids"].append("fabricated_claim")
    elif mutation == "missing_claim":
        memo["verified_claims"].pop()
    elif mutation == "duplicate_claim":
        memo["verified_claims"].append(memo["verified_claims"][0])
    elif mutation == "agent_id":
        memo["agent_id"] = "scout_01"
    handoffs["memo"] = sign_action_envelope(
        audit_lab, "synthesizer_01", "submit_memo", "emit:memo", task_id, memo
    )
    base = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
    }
    bad = await audit_lab.send(
        f"tasks/{task_id}/execute",
        "creator",
        "execute_task",
        task_id,
        {**base, "signed_handoffs": handoffs},
        409,
    )
    assert bad["error"]["code"] == "unverified_claim_in_memo"
    assert (await client.get(f"tasks/{task_id}")).json()["status"] == "ASSIGNED"
    assert (await client.get(f"tasks/{task_id}/executions")).json()["items"] == []
    assert (await client.get("ledger/verify")).json()["valid"]
    fresh = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="clean",
    )
    done = await audit_lab.send(
        f"tasks/{task_id}/execute",
        "creator",
        "execute_task",
        task_id,
        {**base, "signed_handoffs": fresh},
        201,
    )
    assert done["status"] == "COMPLETED"


async def test_offline_verifier_denied(audit_lab, assigned_task, client):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    audit_lab.now += 46000
    for role in ("scout_01", "backup_scout", "synthesizer_01"):
        await audit_lab.pulse(role)
    assert (await client.get("agents/verifier_01/availability")).json()["availability"] == "OFFLINE"
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
    }
    denied = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 409
    )
    assert denied["error"]["code"] == "AGENT_OFFLINE"
    assert (await client.get(f"tasks/{task_id}")).json()["status"] == "ASSIGNED"
    await audit_lab.pulse("verifier_01")
    result = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 201
    )
    assert result["status"] == "COMPLETED"


async def test_audit_owner_diversity(audit_lab, assigned_task, engine):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    with transaction(engine, write=True) as db:
        db.get_one(Agent, "verifier_01").owner_id = db.get_one(Agent, "scout_01").owner_id
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
    }
    denied = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 403
    )
    assert denied["error"]["code"] == "OWNER_CONFLICT"


async def test_signed_bad_work_penalizes_attributable_worker(audit_lab, assigned_task, client):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    before = (await client.get("agents/scout_01")).json()
    handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        scenario="shifted_offset",
    )
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "backup_agent_id": "backup_scout",
        "scenario": "shifted_offset",
        "signed_handoffs": handoffs,
    }
    result = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 201
    )
    after = (await client.get("agents/scout_01")).json()
    assert result["status"] == "COMPLETED" and result["retry_count"] == 1
    assert after["reputation"] < before["reputation"]
    assert after["stake_total"] < before["stake_total"] and after["stake_locked"] == 0
    assert (await client.get("ledger/verify")).json()["valid"]
    trace = (await client.get(f"trace/{task_id}?limit=100")).json()["items"]
    assert (
        sum(
            e["event_type"] == "VERIFIED_WORK_DEFECT" and e["actor_id"] == "scout_01" for e in trace
        )
        == 1
    )


@pytest.mark.parametrize(
    "role,mode,reason",
    [
        ("verifier_01", "zero_capacity", "CONCURRENCY_LIMIT"),
        ("synthesizer_01", "draining", "AGENT_DRAINING"),
        ("backup_scout", "same_owner", "OWNER_CONFLICT"),
    ],
)
async def test_role_resource_and_owner_edges(audit_lab, assigned_task, engine, role, mode, reason):
    from backend.services.registry import configure

    spec, _ = assigned_task
    task_id = spec["task_id"]
    with transaction(engine, write=True) as db:
        if mode == "same_owner":
            db.get_one(Agent, role).owner_id = db.get_one(Agent, "scout_01").owner_id
        else:
            configure(db, role, 0 if mode == "zero_capacity" else 2, mode == "draining")
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "backup_agent_id": "backup_scout",
    }
    response = await audit_lab.send(
        f"tasks/{task_id}/execute",
        "creator",
        "execute_task",
        task_id,
        payload,
        403 if mode == "same_owner" else 409,
    )
    assert response["error"]["code"] == reason


async def test_autonomous_team_chooses_available_independent_partners(
    audit_lab, assigned_task, client
):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    # Higher reputation but no heartbeat must not win discovery.
    await audit_lab.register(
        "offline_best_verifier", ["agent:heartbeat", "emit:verdicts"], 1.0, 500
    )
    team = (await client.get(f"tasks/{task_id}/team")).json()
    assert team["verifier_agent_id"] == "verifier_01"
    assert team["synthesizer_agent_id"] == "synthesizer_01"
    handoffs = build_signed_handoffs(
        audit_lab,
        task_id,
        CLEAN_CONTRACT,
        team["scout_agent_id"],
        team["backup_agent_id"],
        team["verifier_agent_id"],
        team["synthesizer_agent_id"],
        scenario="clean",
    )
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "signed_handoffs": handoffs,
    }
    executed = await audit_lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 201
    )
    assert executed["status"] == "COMPLETED"
    assert all(
        r["from_signature_reference"] and r["verdict_signature_reference"]
        for r in executed["receipts"]
    )
    trace = (await client.get(f"trace/{task_id}?limit=100")).json()["items"]
    assert "AUDIT_TEAM_DISCOVERED" in {e["event_type"] for e in trace}


async def test_team_discovery_no_independent_pair_returns_explanation(
    audit_lab, assigned_task, client, engine
):
    spec, _ = assigned_task
    task_id = spec["task_id"]
    with transaction(engine, write=True) as db:
        db.get_one(Agent, "verifier_01").owner_id = db.get_one(Agent, "synthesizer_01").owner_id
    response = await client.get(f"tasks/{task_id}/team")
    assert response.status_code == 409 and response.json()["error"]["code"] == "no_eligible_team"
