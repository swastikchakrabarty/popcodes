"""Adversarial timing tests with deliberately delayed, pure fake inference."""

import asyncio
from threading import Event
from time import monotonic

import pytest

from backend.adapters.deterministic import DeterministicAdapter
from backend.core.crypto import generate_key, public_key
from backend.database.session import transaction
from backend.services import audit_pipeline
from backend.services.governance import enroll_operator
from scripts.demo_phase3 import CLEAN_CONTRACT
from scripts.demo_phase4 import sign_operator_envelope


@pytest.mark.parametrize("freeze_kind", ["none", "valid", "invalid"])
async def test_slow_inference_cannot_complete_after_deadline_or_authenticated_freeze(
    audit_lab, client, engine, monkeypatch, freeze_kind
):
    entered = Event()
    released = Event()

    class SlowAdapter(DeterministicAdapter):
        def extract_claims(self, *args, **kwargs):
            entered.set()
            # Ensure this worker returns only when the test permits it, even
            # after the server has discarded its result.
            released.wait(timeout=3)
            return super().extract_claims(*args, **kwargs)

    monkeypatch.setattr(audit_pipeline, "DeterministicAdapter", SlowAdapter)
    spec = await audit_lab.publish(
        "slow_audit", task_type="AUDIT_CONTRACT_CLAUSES", maximum_execution_time=1
    )
    await audit_lab.bid("scout_01", spec, proposed_execution_time=1)
    await audit_lab.assign(await audit_lab.discover(spec))
    args = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "adapter": "deterministic",
        "scenario": "clean",
    }
    key = generate_key()
    with transaction(engine, write=True) as db:
        enroll_operator(db, "operator_01", public_key(key), now=audit_lab.now)
    start = monotonic()
    job = asyncio.create_task(
        client.post(
            "tasks/slow_audit/execute",
            json=audit_lab.envelope("creator", "execute_task", "slow_audit", args),
        )
    )
    try:
        for _ in range(200):
            if entered.is_set():
                break
            await asyncio.sleep(0.005)
        assert entered.is_set()
        if freeze_kind != "none":
            freeze = await client.post(
                "governance/freeze-network",
                json=sign_operator_envelope(
                    "operator_01",
                    key if freeze_kind == "valid" else generate_key(),
                    1,
                    "freeze_network",
                    "network",
                    {"reason": "race test"},
                    audit_lab.now,
                ),
            )
            assert freeze.status_code == (200 if freeze_kind == "valid" else 401)
            if freeze_kind == "valid":
                assert monotonic() - start < 0.8
        response = await asyncio.wait_for(job, timeout=2.5)
        assert response.status_code == 201
        assert response.json()["status"] == "FAILED"
        assert response.json()["failure_reason"] == (
            "execution_frozen" if freeze_kind == "valid" else "execution_timeout"
        )
        assert response.json()["receipts"] == []
        assert (await client.get("agents/scout_01")).json()["stake_locked"] == 0
        assert (await client.get("ledger/verify")).json()["valid"]
    finally:
        released.set()
        if not job.done():
            await job


async def test_timeout_at_synthesis_rolls_back_partial_receipts(audit_lab, client, monkeypatch):
    released = Event()

    class SlowSynthesis(DeterministicAdapter):
        def synthesize_memo(self, *args, **kwargs):
            released.wait(timeout=3)
            return super().synthesize_memo(*args, **kwargs)

    monkeypatch.setattr(audit_pipeline, "DeterministicAdapter", SlowSynthesis)
    spec = await audit_lab.publish(
        "late_memo", task_type="AUDIT_CONTRACT_CLAUSES", maximum_execution_time=1
    )
    await audit_lab.bid("scout_01", spec, proposed_execution_time=1)
    await audit_lab.assign(await audit_lab.discover(spec))
    args = {
        "specification_hash": spec["specification_hash"],
        "contract_text": CLEAN_CONTRACT,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
    }
    try:
        result = await audit_lab.send(
            "tasks/late_memo/execute", "creator", "execute_task", "late_memo", args, 201
        )
        assert result["status"] == "FAILED" and result["failure_reason"] == "execution_timeout"
        assert result["receipts"] == [] and result["steps"] == [] and result["artifacts"] == []
        assert (await client.get("agents/scout_01")).json()["stake_locked"] == 0
        before = (await client.get("ledger/head")).json()
        released.set()
        await asyncio.sleep(0.1)
        assert (await client.get("ledger/head")).json() == before
        assert (await client.get("ledger/verify")).json()["valid"]
    finally:
        released.set()
