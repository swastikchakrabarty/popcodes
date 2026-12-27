import asyncio
from contextlib import AsyncExitStack

import pytest
from sqlalchemy import text

from backend.app import create_app
from backend.core.crypto import digest, generate_key, public_key
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.services.governance import enroll_operator, is_frozen
from scripts.demo_phase1 import action, intent, provision
from scripts.demo_phase3 import CLEAN_CONTRACT, run_task_pipeline
from scripts.demo_phase4 import sign_operator_envelope
from scripts.offline import offline_client


async def test_operator_auth_kill_switch_freeze_and_trace_replay(gov_lab, client, engine):
    lab, op_key = gov_lab

    # Initial governance status before any freeze row is created.
    init_status = (await client.get("governance/status")).raise_for_status().json()
    assert init_status["frozen"] is False and init_status["updated_by"] is None

    # Enroll validation guards (bad pubkey, duplicate operator) + unfreeze when not frozen.
    with transaction(engine, write=True) as db:
        with pytest.raises(Problem) as bad_key:
            enroll_operator(db, "bad_op", "not-a-valid-key", now=lab.now)
        assert bad_key.value.status == 422
        with pytest.raises(Problem) as dup_op:
            enroll_operator(db, "operator_01", public_key(op_key), now=lab.now)
        assert dup_op.value.status == 409
    assert (
        await client.post(
            "governance/unfreeze-network",
            json=sign_operator_envelope(
                "operator_01", op_key, 1, "unfreeze_network", "network", {"reason": "x"}, lab.now
            ),
        )
    ).status_code == 409

    # Unauthenticated / tampered / stale / wrong-target operator requests are rejected.
    wrong_key = generate_key()
    bad_sig = sign_operator_envelope(
        "operator_01", wrong_key, 1, "freeze_network", "network", {"reason": "x"}, lab.now
    )
    assert (await client.post("governance/freeze-network", json=bad_sig)).status_code == 401
    unknown_op = sign_operator_envelope(
        "fake_op", op_key, 1, "freeze_network", "network", {"reason": "x"}, lab.now
    )
    assert (await client.post("governance/freeze-network", json=unknown_op)).status_code == 401
    bad_digest = sign_operator_envelope(
        "operator_01", op_key, 1, "freeze_network", "network", {"reason": "x"}, lab.now
    )
    bad_digest["body"]["payload_hash"] = digest({"reason": "tampered"})
    assert (await client.post("governance/freeze-network", json=bad_digest)).status_code == 401
    stale_op = sign_operator_envelope(
        "operator_01", op_key, 1, "freeze_network", "network", {"reason": "x"}, lab.now - 120_000
    )
    assert (await client.post("governance/freeze-network", json=stale_op)).status_code == 401
    wrong_target = sign_operator_envelope(
        "operator_01", op_key, 1, "kill_agent", "other_agent", {"reason": "x"}, lab.now
    )
    assert (await client.post("governance/kill/backup_scout", json=wrong_target)).status_code == 403

    # Run full Phase 3 audit to test replay later.
    await run_task_pipeline(lab, "replay_job", CLEAN_CONTRACT, "clean")

    # Kill switch on backup_scout with open bid cancels bid, bumps epoch, revokes leases.
    spec = await lab.publish("kill_job")
    bid = await lab.bid("backup_scout", spec)
    kill_res = await client.post(
        "governance/kill/backup_scout",
        json=sign_operator_envelope(
            "operator_01", op_key, 1, "kill_agent", "backup_scout", {"reason": "kill"}, lab.now
        ),
    )
    assert kill_res.status_code == 200
    k = kill_res.json()
    assert k["status"] == "REVOKED" and k["key_epoch"] == 2 and k["cancelled_bids"] == 1
    assert (await client.get(f"bids/{bid['bid_id']}")).json()["status"] == "CANCELLED"
    # Replay of operator nonce 1 rejected.
    assert (
        await client.post(
            "governance/freeze-network",
            json=sign_operator_envelope(
                "operator_01", op_key, 1, "freeze_network", "network", {"reason": "replay"}, lab.now
            ),
        )
    ).status_code == 409

    # Freeze network -> all mutations return 423 while health, ledger/verify, trace, and replay work.
    frozen = await client.post(
        "governance/freeze-network",
        json=sign_operator_envelope(
            "operator_01", op_key, 2, "freeze_network", "network", {"reason": "incident"}, lab.now
        ),
    )
    assert frozen.status_code == 200 and frozen.json()["frozen"] is True
    assert (await client.get("governance/status")).json()["frozen"] is True

    # Phase 1 & Phase 2 mutations blocked with 423.
    new_key = generate_key()
    new_intent = intent("blocked_agent", new_key, ["emit:claims"])
    provision(engine, new_intent, ["emit:claims"])
    assert (await client.post("agents/challenge", json=new_intent)).status_code == 423
    assert (
        await client.post("actions", json=action(lab.clients["scout_01"].key))
    ).status_code == 423
    assert (
        await client.post("tasks", json=lab.envelope("creator", "create_task", "t_f", lab.terms()))
    ).status_code == 423

    # Read endpoints remain 200 OK while frozen.
    assert (await client.get("health")).status_code == 200
    assert (await client.get("ledger/verify")).json()["valid"] is True
    assert (await client.get("trace/replay_job")).status_code == 200
    replay = (await client.get("trace/replay_job/replay")).raise_for_status().json()
    assert replay["chain_valid"] is True
    assert replay["network_frozen"] is True
    assert replay["discovery_replays_valid"] is True
    assert replay["receipt_verifications_valid"] is True
    assert replay["status_timeline"] == [
        "DRAFT",
        "OPEN",
        "BIDDING",
        "ASSIGNED",
        "IN_PROGRESS",
        "COMPLETED",
    ]

    # Unfreeze resumes mutations cleanly.
    unfrozen = await client.post(
        "governance/unfreeze-network",
        json=sign_operator_envelope(
            "operator_01", op_key, 3, "unfreeze_network", "network", {"reason": "clear"}, lab.now
        ),
    )
    assert unfrozen.status_code == 200 and unfrozen.json()["frozen"] is False
    assert (await client.post("agents/challenge", json=new_intent)).status_code == 201

    # Double kill, double freeze, and re-freeze existing singleton row.
    assert (
        await client.post(
            "governance/kill/backup_scout",
            json=sign_operator_envelope(
                "operator_01", op_key, 4, "kill_agent", "backup_scout", {"reason": "again"}, lab.now
            ),
        )
    ).status_code == 409
    assert (
        await client.post(
            "governance/freeze-network",
            json=sign_operator_envelope(
                "operator_01", op_key, 5, "freeze_network", "network", {"reason": "second"}, lab.now
            ),
        )
    ).status_code == 200
    assert (
        await client.post(
            "governance/freeze-network",
            json=sign_operator_envelope(
                "operator_01", op_key, 6, "freeze_network", "network", {"reason": "dup"}, lab.now
            ),
        )
    ).status_code == 409

    # is_frozen tolerates SQLAlchemyError gracefully when table is missing.
    class _BrokenSession:
        def get(self, *_args):
            from sqlalchemy.exc import SQLAlchemyError

            raise SQLAlchemyError("no table")

    assert is_frozen(_BrokenSession()) is False  # type: ignore[arg-type]
    with transaction(engine) as db:
        ev_types = set(db.scalars(text("SELECT DISTINCT event_type FROM events")).all())
        assert {"AGENT_KILLED", "NETWORK_FROZEN", "NETWORK_UNFROZEN"} <= ev_types


async def test_concurrent_kill_and_freeze_races(app, gov_lab, client):
    lab, op_key = gov_lab
    kill_req = sign_operator_envelope(
        "operator_01", op_key, 1, "kill_agent", "backup_scout", {"reason": "race"}, lab.now
    )
    async with AsyncExitStack() as stack:
        clients = [
            await stack.enter_async_context(
                offline_client(create_app(app.state.settings, clock=lambda: lab.now))
            )
            for _ in range(4)
        ]
        results = await asyncio.gather(
            *(c.post("governance/kill/backup_scout", json=kill_req) for c in clients)
        )
    assert sorted(r.status_code for r in results) == [200] + [409] * 3
    assert (await client.get("ledger/verify")).json()["valid"]


async def test_replay_detects_corrupt_ledger(gov_lab, client, engine):
    lab, _ = gov_lab
    await run_task_pipeline(lab, "corrupt_job", CLEAN_CONTRACT, "clean")

    # Tampered receipt proof fails receipt verification during replay.
    with transaction(engine, write=True) as db:
        db.execute(
            text(
                "UPDATE receipts SET verifier_verdict_hash='"
                + "f" * 64
                + "' WHERE task_id='corrupt_job'"
            )
        )
    bad_rcpt = (await client.get("trace/corrupt_job/replay")).raise_for_status().json()
    assert bad_rcpt["receipt_verifications_valid"] is False

    # Task history mismatch raises 409 corrupt_task_history.
    with transaction(engine, write=True) as db:
        db.execute(text("UPDATE tasks SET task_status='FAILED' WHERE task_id='corrupt_job'"))
    assert (await client.get("trace/corrupt_job/replay")).status_code == 409

    # Broken ledger hash raises 409 corrupt_ledger.
    with transaction(engine, write=True) as db:
        db.execute(text("DROP TRIGGER events_no_update"))
        db.execute(
            text("UPDATE events SET payload_hash='" + "0" * 64 + "' WHERE sequence_number=2")
        )
    res = await client.get("trace/corrupt_job/replay")
    assert res.status_code == 409 and res.json()["error"]["code"] == "corrupt_ledger"
