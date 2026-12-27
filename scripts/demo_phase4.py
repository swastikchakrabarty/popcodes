"""Rehearse Phase 4 EigenTrust-lite, Sybil rejection, slashing, kill switch, freeze, and replay."""

import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from backend.app import create_app
from backend.config import Settings, now_ms
from backend.core.canonical import digest
from backend.core.crypto import generate_key, public_key, sign
from backend.database.session import migrate, transaction
from backend.services.governance import enroll_operator
from scripts.demo_phase1 import intent, proof, provision
from scripts.demo_phase3 import CLEAN_CONTRACT, run_task_pipeline, sign_action_envelope
from scripts.market_client import SCOUT, Client, MarketLab
from scripts.offline import offline_client


def sign_operator_envelope(
    operator_id: str,
    key: Ed25519PrivateKey,
    nonce: int,
    action: str,
    target_id: str,
    payload: dict[str, Any],
    now: int,
) -> dict[str, Any]:
    body = {
        "protocol": "aegismesh.operator.v1",
        "operator_id": operator_id,
        "nonce": nonce,
        "timestamp_ms": now,
        "action": action,
        "target_id": target_id,
        "payload_hash": digest(payload),
    }
    return {"body": body, "payload": payload, "signature": sign(key, body)}


async def scenario(lab: MarketLab) -> dict[str, Any]:
    op_key = generate_key()
    with transaction(lab.engine, write=True) as db:
        enroll_operator(db, "operator_01", public_key(op_key), now=lab.now)
    op_nonce = 0

    async def op_post(
        path: str, action: str, target: str, payload: dict[str, Any], expected: int = 200
    ) -> dict[str, Any]:
        nonlocal op_nonce
        op_nonce += 1
        req = sign_operator_envelope(
            "operator_01", op_key, op_nonce, action, target, payload, lab.now
        )
        res = await lab.http.post(path, json=req)
        if res.status_code != expected:
            raise RuntimeError(
                f"{path} expected {expected}, got {res.status_code}: {res.text[:200]}"
            )
        return dict(res.json())

    # 1. Register independent audit team + Sybil pair + same-owner sibling + rogue scout.
    await lab.register("creator", ["manage:task"])
    await lab.register("scout_01", [*SCOUT, "submit:review"], 0.90, 500)
    await lab.register("backup_scout", [*SCOUT, "submit:review"], 0.80, 500)
    await lab.register(
        "verifier_01", ["agent:heartbeat", "emit:verdicts", "submit:review"], 0.95, 500
    )
    await lab.register(
        "synthesizer_01", ["agent:heartbeat", "emit:memo", "submit:review"], 0.92, 500
    )
    await lab.register("sybil_1", [*SCOUT, "submit:review"], 0.0, 200)
    await lab.register("sybil_2", [*SCOUT, "submit:review"], 0.0, 200)
    await lab.register("rogue_scout", SCOUT, 0.70, 500)

    # Same-owner sibling under owner_scout_01.
    sibling = Client("sibling_scout")
    lab.clients["sibling_scout"] = sibling
    sib_scopes = [*SCOUT, "submit:review"]
    sib_data = {**intent("sibling_scout", sibling.key, sib_scopes), "owner_id": "owner_scout_01"}
    provision(lab.engine, sib_data, sib_scopes)
    sib_reg = await proof(lab.http, sib_data, sibling.key)
    (await lab.http.post("agents/register", json=sib_reg)).raise_for_status()

    for name in (
        "scout_01",
        "backup_scout",
        "verifier_01",
        "synthesizer_01",
        "sybil_1",
        "sybil_2",
        "rogue_scout",
        "sibling_scout",
    ):
        await lab.pulse(name)

    # 2. Execute an audited contract to generate verified co-task receipts.
    exec_res = await run_task_pipeline(lab, "audit_p4", CLEAN_CONTRACT, "clean")
    rcpt_1_id = exec_res["receipts"][0]["receipt_id"]
    rcpt_2_id = exec_res["receipts"][1]["receipt_id"]

    # 3. Submit Sybil reviews (no receipt -> UNVERIFIED_PAIR) and verified co-task reviews.
    sybil_rev = await lab.http.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "sybil_1",
            "submit_review",
            "submit:review",
            "audit_p4",
            {"task_id": "audit_p4", "subject_id": "sybil_2", "rating_bp": 10000},
        ),
    )
    sybil_rev.raise_for_status()
    sybil_edge = sybil_rev.json()

    sib_rev = await lab.http.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "scout_01",
            "submit_review",
            "submit:review",
            "audit_p4",
            {"task_id": "audit_p4", "subject_id": "sibling_scout", "rating_bp": 9500},
        ),
    )
    sib_rev.raise_for_status()

    for reviewer, subject, rcpt_id, rating in [
        ("verifier_01", "scout_01", rcpt_1_id, 9500),
        ("scout_01", "verifier_01", rcpt_1_id, 9200),
        ("synthesizer_01", "verifier_01", rcpt_2_id, 9600),
        ("verifier_01", "synthesizer_01", rcpt_2_id, 9000),
    ]:
        r = await lab.http.post(
            "governance/reviews",
            json=sign_action_envelope(
                lab,
                reviewer,
                "submit_review",
                "submit:review",
                "audit_p4",
                {
                    "task_id": "audit_p4",
                    "subject_id": subject,
                    "receipt_id": rcpt_id,
                    "rating_bp": rating,
                },
            ),
        )
        r.raise_for_status()

    recompute = await op_post(
        "governance/recompute-trust",
        "recompute_trust",
        "trust",
        {"seed_agents": ["verifier_01"], "reason": "phase4_demo_epoch"},
    )
    if recompute["scores"]["sybil_2"] != 0 or recompute["scores"]["scout_01"] <= 0:
        raise RuntimeError("EigenTrust-lite failed Sybil zeroing or verified propagation")

    # 4. Minor slash on scout_01 -> PROBATION, Major slash on sibling_scout -> QUARANTINED.
    minor_slash = await op_post(
        "governance/slash/scout_01",
        "slash_agent",
        "scout_01",
        {"severity": "MINOR", "reason": "late_evidence_minor"},
    )
    major_slash = await op_post(
        "governance/slash/sibling_scout",
        "slash_agent",
        "sibling_scout",
        {"severity": "MAJOR", "reason": "collusion_defect_major"},
    )

    # 5. Kill switch on rogue_scout with live bid.
    rogue_task = await lab.publish("rogue_task")
    await lab.bid("rogue_scout", rogue_task)
    kill_res = await op_post(
        "governance/kill/rogue_scout",
        "kill_agent",
        "rogue_scout",
        {"reason": "compromised_key_emergency"},
    )

    # 6. Network freeze / read-only availability / unfreeze / trace replay.
    frozen = await op_post(
        "governance/freeze-network",
        "freeze_network",
        "network",
        {"reason": "post_incident_audit"},
    )
    blocked = await lab.send(
        "tasks", "creator", "create_task", "blocked_task", lab.terms(), expected=423
    )
    health_while_frozen = (await lab.http.get("health")).raise_for_status().json()
    replay_while_frozen = (await lab.http.get("trace/audit_p4/replay")).raise_for_status().json()
    unfrozen = await op_post(
        "governance/unfreeze-network",
        "unfreeze_network",
        "network",
        {"reason": "containment_verified"},
    )
    ledger = (await lab.http.get("ledger/verify")).raise_for_status().json()
    if not ledger["valid"] or not replay_while_frozen["chain_valid"]:
        raise RuntimeError("Ledger or replay verification failed")

    return {
        "sybil_edge": sybil_edge,
        "recompute": recompute,
        "minor_slash": minor_slash,
        "major_slash": major_slash,
        "kill": kill_res,
        "frozen_status": frozen,
        "blocked_during_freeze": blocked,
        "health_while_frozen": health_while_frozen,
        "unfrozen_status": unfrozen,
        "replay": replay_while_frozen,
        "ledger": ledger,
    }


def render_report(data: dict[str, Any]) -> str:
    scores = data["recompute"]["scores"]
    rows = [
        ["Agent / Check", "Outcome", "Details"],
        ["-------------", "-------", "-------"],
        [
            "sybil_1 -> sybil_2",
            data["sybil_edge"]["rejection_reason"] or "VERIFIED",
            f"weight={data['sybil_edge']['effective_weight_bp']} bp, score(sybil_2)={scores['sybil_2']} bp",
        ],
        [
            "scout_01 / verifier_01 / synthesizer_01",
            f"TRUST_RECOMPUTED ({data['recompute']['iterations']} iters)",
            f"scout={scores['scout_01']} bp, verifier={scores['verifier_01']} bp, synth={scores['synthesizer_01']} bp",
        ],
        [
            "scout_01 minor slash",
            data["minor_slash"]["new_status"],
            f"slashed={data['minor_slash']['amount']}, defects={data['minor_slash']['defect_count']}",
        ],
        [
            "sibling_scout major slash",
            data["major_slash"]["new_status"],
            f"slashed={data['major_slash']['amount']}, defects={data['major_slash']['defect_count']}",
        ],
        [
            "rogue_scout kill switch",
            data["kill"]["status"],
            f"key_epoch={data['kill']['key_epoch']}, cancelled_bids={data['kill']['cancelled_bids']}",
        ],
        [
            "network freeze / unfreeze",
            f"423 {data['blocked_during_freeze']['error']['code']}",
            f"frozen={data['frozen_status']['frozen']} -> unfrozen={not data['unfrozen_status']['frozen']}",
        ],
        [
            "trace/audit_p4/replay",
            f"chain_valid={data['replay']['chain_valid']}",
            f"timeline={'->'.join(data['replay']['status_timeline'])}, events={data['ledger']['verified_count']}",
        ],
    ]
    widths = [max(len(v) for v in col) for col in zip(*rows, strict=True)]
    table = "\n".join(
        "| " + " | ".join(v.ljust(w) for v, w in zip(row, widths, strict=True)) + " |"
        for row in rows
    )
    return (
        "# AegisMesh Phase 4 trust and governance demo\n\n"
        f"{table}\n\n"
        f"Verified {data['ledger']['verified_count']} ledger events from genesis.\n"
    )


async def main() -> None:
    with TemporaryDirectory(prefix="aegis-phase4-") as folder:
        app = create_app(Settings.model_construct(db_path=Path(folder) / "demo.sqlite3"))
        migrate(app.state.engine)
        async with offline_client(app) as http:
            lab = MarketLab(http, app.state.engine, now_ms() + 5000)
            app.state.clock = lambda: lab.now
            data = await scenario(lab)
    output = Path("artifacts")
    output.mkdir(exist_ok=True)
    text = render_report(data)
    (output / "phase4_demo.json").write_text(json.dumps(data, indent=2) + "\n")
    (output / "phase4_demo.md").write_text(text)
    print(text)


if __name__ == "__main__":
    asyncio.run(main())
