import pytest
from sqlalchemy import text

from backend.database.models import Agent
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.services.slashing import lock_stake, release_stake
from scripts.demo_phase4 import sign_operator_envelope


async def test_stake_lock_release_and_slashing_transitions(gov_lab, client, engine):
    lab, op_key = gov_lab

    # Reserve 200 stake on scout_01 via Phase 2 assignment.
    spec = await lab.publish("slash_job")
    await lab.bid("scout_01", spec, stake_offered=200)
    await lab.assign(await lab.discover(spec))
    assert (await client.get("agents/scout_01")).json()["stake_locked"] == 200

    # Minor slash #1 (task collateral 50) -> PROBATION, concurrency cap = 1, 0 <= locked <= total.
    r1 = await client.post(
        "governance/slash/scout_01",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            1,
            "slash_agent",
            "scout_01",
            {"severity": "MINOR", "task_id": "slash_job", "reason": "minor_delay"},
            lab.now,
        ),
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["new_status"] == "PROBATION"
    assert d1["defect_count"] == 1
    assert 0 <= d1["stake_locked"] <= d1["stake_total"]
    load = (await client.get("agents/scout_01/workload")).json()
    assert load["maximum_concurrency"] == 1

    # Minor slash #2 -> defect_count = 2 -> QUARANTINED and revokes active leases.
    r2 = await client.post(
        "governance/slash/scout_01",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            2,
            "slash_agent",
            "scout_01",
            {"severity": "MINOR", "reason": "repeat_minor"},
            lab.now,
        ),
    )
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["new_status"] == "QUARANTINED"
    assert d2["defect_count"] == 2
    assert 0 <= d2["stake_locked"] <= d2["stake_total"]
    scout_leases = (await client.get("agents/scout_01/leases")).json()["items"]
    assert all(lease["revoked_at"] is not None for lease in scout_leases)

    # Major slash on clean 0-defect synthesizer_01 -> QUARANTINED immediately (defect_count = 2).
    r_major = await client.post(
        "governance/slash/synthesizer_01",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            3,
            "slash_agent",
            "synthesizer_01",
            {"severity": "MAJOR", "amount": 400, "reason": "major_defect"},
            lab.now,
        ),
    )
    assert r_major.status_code == 200
    dm = r_major.json()
    assert dm["new_status"] == "QUARANTINED"
    assert dm["defect_count"] == 2
    assert 0 <= dm["stake_locked"] <= dm["stake_total"]
    synth_leases = (await client.get("agents/synthesizer_01/leases")).json()["items"]
    assert all(lease["revoked_at"] is not None for lease in synth_leases)

    # Critical slash on backup_scout with BOTH an active assignment AND an open bid -> REVOKED.
    spec_assigned = await lab.publish("assigned_job")
    await lab.bid("backup_scout", spec_assigned, stake_offered=150)
    await lab.assign(await lab.discover(spec_assigned))
    spec2 = await lab.publish("crit_job")
    bid2 = await lab.bid("backup_scout", spec2, stake_offered=100)
    r3 = await client.post(
        "governance/slash/backup_scout",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            4,
            "slash_agent",
            "backup_scout",
            {"severity": "CRITICAL", "reason": "fabricated_evidence"},
            lab.now,
        ),
    )
    assert r3.status_code == 200
    d3 = r3.json()
    assert d3["new_status"] == "REVOKED" and d3["key_epoch"] == 2
    assert 0 <= d3["stake_locked"] <= d3["stake_total"]
    assert (await client.get(f"bids/{bid2['bid_id']}")).json()["status"] == "CANCELLED"
    assert (await client.get("agents/backup_scout")).json()["stake_locked"] == 0

    # Lock verifier_01 stake and slash more than available so locked stake auto-releases safely.
    with transaction(engine, write=True) as db:
        ag = db.get_one(Agent, "verifier_01")
        lock_stake(db, ag, 100, lab.now)
        assert ag.stake_locked == 100
        assert 0 <= ag.stake_locked <= ag.stake_total
        assert release_stake(db, ag, 50, lab.now) == 50
        assert 0 <= ag.stake_locked <= ag.stake_total
    r_excess = await client.post(
        "governance/slash/verifier_01",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            5,
            "slash_agent",
            "verifier_01",
            {"severity": "MAJOR", "amount": 480, "reason": "excess_slash"},
            lab.now,
        ),
    )
    assert r_excess.status_code == 200
    de = r_excess.json()
    assert de["stake_total"] == 20 and de["stake_locked"] == 20
    assert 0 <= de["stake_locked"] <= de["stake_total"]

    # Cannot slash an already REVOKED agent.
    r4 = await client.post(
        "governance/slash/backup_scout",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            6,
            "slash_agent",
            "backup_scout",
            {"severity": "MINOR", "reason": "repeat"},
            lab.now,
        ),
    )
    assert r4.status_code == 409

    # Direct service-layer lock/release error guards.
    with transaction(engine, write=True) as db:
        ag = db.get_one(Agent, "verifier_01")
        event_types = set(db.scalars(text("SELECT DISTINCT event_type FROM events")).all())
        assert {
            "STAKE_RELEASED",
            "STAKE_SLASHED",
            "AGENT_PROBATED",
            "AGENT_QUARANTINED",
            "KEY_REVOKED",
        } <= event_types
        with pytest.raises(Problem):
            lock_stake(db, ag, 10000, lab.now)
        with pytest.raises(Problem):
            lock_stake(db, ag, -1, lab.now)
        with pytest.raises(Problem):
            release_stake(db, ag, -1, lab.now)
