import math

import pytest
from sqlalchemy import text

from backend.core.trust_graph import TrustEdgeInput, _clamp_round_reputation, compute_eigentrust
from backend.database.session import transaction
from scripts.demo_phase1 import intent, proof, provision
from scripts.demo_phase3 import CLEAN_CONTRACT, run_task_pipeline, sign_action_envelope
from scripts.demo_phase4 import sign_operator_envelope
from scripts.market_client import SCOUT, Client


def test_eigentrust_zero_receipt_sybil_and_self_cluster_penalty():
    agents = ["scout_01", "verifier_01", "sybil_1", "sybil_2", "sib_a", "sib_b", "quar_x"]
    owners = {
        "scout_01": "owner_1",
        "verifier_01": "owner_2",
        "sybil_1": "owner_syb_1",
        "sybil_2": "owner_syb_2",
        "sib_a": "owner_cluster",
        "sib_b": "owner_cluster",
        "quar_x": "owner_q",
    }
    statuses = {**dict.fromkeys(agents, "ACTIVE"), "quar_x": "QUARANTINED"}
    edges = [
        # Unverified Sybil spam ring -> weight 0.0 (UNVERIFIED_PAIR)
        TrustEdgeInput("e1", "sybil_1", "sybil_2", 10000, receipt_verified=False),
        TrustEdgeInput("e2", "sybil_2", "sybil_1", 10000, receipt_verified=False),
        # Same-owner collusion pair even with receipt -> SELF_CLUSTER_PENALTY
        TrustEdgeInput("e3", "sib_a", "sib_b", 10000, receipt_verified=True),
        # Self-review -> SELF_REVIEW
        TrustEdgeInput("e4", "scout_01", "scout_01", 10000, receipt_verified=True),
        # Inactive participant / unknown node
        TrustEdgeInput("e_q", "quar_x", "scout_01", 9000, receipt_verified=True),
        TrustEdgeInput("e_ghost", "unknown_node", "scout_01", 9000, receipt_verified=True),
        # Verified co-task independent reviews
        TrustEdgeInput("e5", "verifier_01", "scout_01", 9500, receipt_verified=True),
        TrustEdgeInput("e6", "scout_01", "verifier_01", 9000, receipt_verified=True),
    ]
    res = compute_eigentrust(
        agents, owners, statuses, edges, seed_agents=["verifier_01"], alpha=0.85
    )
    assert res.converged is True
    assert res.unverified_pair_count == 2
    assert res.self_cluster_penalty_count == 1
    assert res.scores["sybil_1"] == 0.0 and res.scores["sybil_2"] == 0.0
    assert res.scores["sib_a"] == 0.0 and res.scores["sib_b"] == 0.0
    assert res.scores["quar_x"] == 0.0
    assert res.scores["scout_01"] > 0.0 and res.scores["verifier_01"] > 0.0
    for val in res.scores.values():
        assert math.isfinite(val) and 0.0 <= val <= 1.0

    # Partial same-owner penalty > 0, dangling verified node, and tight iteration cap.
    partial = compute_eigentrust(
        ["a1", "a2"],
        {"a1": "same_o", "a2": "same_o"},
        {"a1": "ACTIVE", "a2": "ACTIVE"},
        [TrustEdgeInput("p1", "a1", "a2", 8000, receipt_verified=True)],
        same_owner_penalty_bp=5000,
        max_iterations=1,
    )
    assert partial.evaluated_edges[0].self_cluster_penalized is True
    assert partial.evaluated_edges[0].verified is True
    assert partial.converged is False

    # Zero verified edges yields all-zero scores cleanly.
    zero_res = compute_eigentrust(
        ["sybil_1", "sybil_2"],
        {"sybil_1": "o1", "sybil_2": "o2"},
        {"sybil_1": "ACTIVE", "sybil_2": "ACTIVE"},
        [TrustEdgeInput("z1", "sybil_1", "sybil_2", 10000, receipt_verified=False)],
    )
    assert zero_res.scores == {"sybil_1": 0.0, "sybil_2": 0.0}

    with pytest.raises(ValueError):
        compute_eigentrust(["a"], {"a": "o"}, {"a": "ACTIVE"}, [], alpha=1.0)
    with pytest.raises(ValueError):
        _clamp_round_reputation(math.nan)


async def test_receipt_backed_reviews_reputation_history_and_sybil_rejection(
    gov_lab, client, engine
):
    lab, op_key = gov_lab
    await lab.register("sybil_1", [*SCOUT, "submit:review"], 0.0, 200)
    await lab.register("sybil_2", [*SCOUT, "submit:review"], 0.0, 200)
    await lab.pulse("sybil_1")
    await lab.pulse("sybil_2")

    # Same-owner sibling under owner_scout_01.
    sib = Client("sib_scout")
    lab.clients["sib_scout"] = sib
    sib_scopes = [*SCOUT, "submit:review"]
    sib_data = {**intent("sib_scout", sib.key, sib_scopes), "owner_id": "owner_scout_01"}
    provision(engine, sib_data, sib_scopes)
    (
        await client.post("agents/register", json=await proof(client, sib_data, sib.key))
    ).raise_for_status()
    await lab.pulse("sib_scout")

    exec_res = await run_task_pipeline(lab, "trust_task", CLEAN_CONTRACT, "clean")
    rcpt_1_id = exec_res["receipts"][0]["receipt_id"]

    # Unbacked Sybil review fails with UNVERIFIED_PAIR and weight 0.
    syb_rev = await client.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "sybil_1",
            "submit_review",
            "submit:review",
            "trust_task",
            {"task_id": "trust_task", "subject_id": "sybil_2", "rating_bp": 10000},
        ),
    )
    assert syb_rev.status_code == 201
    assert syb_rev.json()["rejection_reason"] == "UNVERIFIED_PAIR"
    assert syb_rev.json()["effective_weight_bp"] == 0

    # Valid co-task review backed by receipt.
    ok_rev = await client.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "verifier_01",
            "submit_review",
            "submit:review",
            "trust_task",
            {
                "task_id": "trust_task",
                "subject_id": "scout_01",
                "receipt_id": rcpt_1_id,
                "rating_bp": 9400,
            },
        ),
    )
    assert ok_rev.status_code == 201 and ok_rev.json()["verified"] is True

    # Self-review and bogus explicit receipt_id both yield zero effective weight.
    self_rev = await client.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "scout_01",
            "submit_review",
            "submit:review",
            "trust_task",
            {"task_id": "trust_task", "subject_id": "scout_01", "rating_bp": 9000},
        ),
    )
    assert self_rev.status_code == 201 and self_rev.json()["rejection_reason"] == "SELF_REVIEW"

    bad_rcpt = await client.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "sybil_1",
            "submit_review",
            "submit:review",
            "trust_task",
            {
                "task_id": "trust_task",
                "subject_id": "sybil_2",
                "receipt_id": "nonexistent_receipt",
                "rating_bp": 9000,
            },
        ),
    )
    assert bad_rcpt.status_code == 201 and bad_rcpt.json()["rejection_reason"] == "UNVERIFIED_PAIR"

    # Implicit receipt lookup (receipt_id omitted) resolves verified co-task receipt.
    implicit_rev = await client.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "scout_01",
            "submit_review",
            "submit:review",
            "trust_task",
            {"task_id": "trust_task", "subject_id": "verifier_01", "rating_bp": 9200},
        ),
    )
    assert implicit_rev.status_code == 201 and implicit_rev.json()["verified"] is True

    recomp = await client.post(
        "governance/recompute-trust",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            1,
            "recompute_trust",
            "trust",
            {"seed_agents": ["verifier_01"], "reason": "epoch_1"},
            lab.now,
        ),
    )
    assert recomp.status_code == 200
    body = recomp.json()
    assert body["scores"]["sybil_2"] == 0 and body["scores"]["scout_01"] > 0

    profile = (await client.get("governance/trust/scout_01")).raise_for_status().json()
    assert profile["verified_edge_count"] == 1
    assert profile["effective_trust_bp"] == body["scores"]["scout_01"]

    hist = (
        (await client.get("governance/trust-history/scout_01")).raise_for_status().json()["items"]
    )
    assert len(hist) == 1 and hist[0]["reason"] == "epoch_1"
    with transaction(engine) as db:
        ev_types = set(db.scalars(text("SELECT DISTINCT event_type FROM events")).all())
        assert "TRUST_RECOMPUTED" in ev_types


async def test_signed_review_deduplicated_and_unsigned_receipt_has_no_credit(gov_lab, client):
    lab, _ = gov_lab
    result = await run_task_pipeline(lab, "signed_review", CLEAN_CONTRACT, "clean")
    receipt = result["receipts"][0]
    signed_payload = {
        "task_id": "signed_review",
        "subject_id": "scout_01",
        "receipt_id": receipt["receipt_id"],
        "rating_bp": 10000,
    }

    async def review(task_id, payload):
        return await client.post(
            "governance/reviews",
            json=sign_action_envelope(
                lab,
                "verifier_01",
                "submit_review",
                "submit:review",
                task_id,
                payload,
            ),
        )

    first = await review("signed_review", signed_payload)
    assert first.status_code == 201 and first.json()["verified"]
    repeated = await review("signed_review", signed_payload)
    assert repeated.status_code == 409 and repeated.json()["error"]["code"] == "duplicate_review"
    implicit = await review(
        "signed_review", {k: v for k, v in signed_payload.items() if k != "receipt_id"}
    )
    assert implicit.status_code == 409

    spec = await lab.publish("unsigned_review", task_type="AUDIT_CONTRACT_CLAUSES")
    await lab.bid("scout_01", spec)
    await lab.assign(await lab.discover(spec))
    unsigned = await lab.send(
        "tasks/unsigned_review/execute",
        "creator",
        "execute_task",
        "unsigned_review",
        {
            "specification_hash": spec["specification_hash"],
            "contract_text": CLEAN_CONTRACT,
            "verifier_agent_id": "verifier_01",
            "synthesizer_agent_id": "synthesizer_01",
        },
        201,
    )
    assert unsigned["receipts"][0]["from_signature_reference"] is None
    unsigned_payload = {
        "task_id": "unsigned_review",
        "subject_id": "scout_01",
        "receipt_id": unsigned["receipts"][0]["receipt_id"],
        "rating_bp": 10000,
    }
    for _ in range(2):
        response = await review("unsigned_review", unsigned_payload)
        assert response.status_code == 201
        assert response.json()["verified"] is False and response.json()["effective_weight_bp"] == 0


def test_missing_explicit_trust_anchor_never_bootstraps_disconnected_ring():
    result = compute_eigentrust(
        ["a", "b", "anchor"],
        {"a": "o1", "b": "o2", "anchor": "o3"},
        dict.fromkeys(["a", "b", "anchor"], "ACTIVE"),
        [TrustEdgeInput("x", "a", "b", 10000, True), TrustEdgeInput("y", "b", "a", 10000, True)],
        seed_agents=["anchor"],
    )
    assert result.scores_bp == {"a": 0, "b": 0, "anchor": 0}
