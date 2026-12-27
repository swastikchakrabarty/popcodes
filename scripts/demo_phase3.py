"""Rehearse Phase 3 multi-agent contract auditing with signed handoffs on an isolated DB."""

import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from backend.adapters.deterministic import DeterministicAdapter
from backend.app import create_app
from backend.config import Settings, now_ms
from backend.core.canonical import digest
from backend.core.crypto import sign
from backend.core.dag import select_attempt_worker, should_retry, synthesize_memo
from backend.core.offsets import source_digest
from backend.database.session import migrate
from backend.schemas.audit import ScenarioMode
from backend.services.receipts import expected_receipt_id
from scripts.market_client import SCOUT, MarketLab
from scripts.offline import offline_client

CLEAN_CONTRACT = (
    "Section 1 \u00a7 Provider shall deliver monthly compliance reports within 5 business days.\r\n"
    "Section 2 \u2014 Supplier assumes unlimited liability for gross negligence and irrevocably "
    "assigns all intellectual property created hereunder.\r\n"
    "Section 3 \u2014 Customer may terminate immediately without notice or cure period upon breach."
)
RETRY_CONTRACT = (
    "Clause A: Vendor shall encrypt all escrow artifacts using AES-256.\n"
    "Clause B: Vendor liability shall not be limited for willful misconduct."
)
REFUSAL_CONTRACT = "Preliminary header text with no binding obligations."


def sign_action_envelope(
    lab: MarketLab,
    agent_id: str,
    action: str,
    scope: str,
    task_id: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    client = lab.clients[agent_id]
    client.nonce += 1
    body = {
        "protocol": "aegismesh.action.v1",
        "agent_id": agent_id,
        "key_epoch": 1,
        "scope": scope,
        "nonce": client.nonce,
        "timestamp_ms": lab.now,
        "task_id": task_id,
        "payload_hash": digest(payload),
        "action": action,
    }
    return {"body": body, "payload": payload, "signature": sign(client.key, body)}


def build_signed_handoffs(
    lab: MarketLab,
    task_id: str,
    contract_text: str,
    primary_scout: str,
    backup_scout: str | None,
    verifier: str,
    synthesizer: str,
    scenario: ScenarioMode = "auto",
) -> dict[str, Any]:
    adapter = DeterministicAdapter()
    sha = source_digest(contract_text)

    c1 = adapter.extract_claims(task_id, primary_scout, 1, contract_text, scenario=scenario)
    v1 = adapter.verify_claims(task_id, verifier, 1, contract_text, c1)
    env_c1 = sign_action_envelope(
        lab, primary_scout, "submit_claims", "emit:claims", task_id, c1.model_dump()
    )
    env_v1 = sign_action_envelope(
        lab, verifier, "submit_verdicts", "emit:verdicts", task_id, v1.model_dump()
    )

    handoffs: dict[str, Any] = {"claim_attempt_1": env_c1, "verdict_attempt_1": env_v1}
    final_scout = primary_scout
    final_claims = c1
    final_verdicts = v1

    if should_retry(1, v1):
        final_scout, _ = select_attempt_worker(2, primary_scout, backup_scout)
        c2 = adapter.extract_claims(task_id, final_scout, 2, contract_text, scenario=scenario)
        v2 = adapter.verify_claims(task_id, verifier, 2, contract_text, c2)
        handoffs["claim_attempt_2"] = sign_action_envelope(
            lab, final_scout, "submit_claims", "emit:claims", task_id, c2.model_dump()
        )
        handoffs["verdict_attempt_2"] = sign_action_envelope(
            lab, verifier, "submit_verdicts", "emit:verdicts", task_id, v2.model_dump()
        )
        final_claims = c2
        final_verdicts = v2

    rcpt_1 = expected_receipt_id(
        task_id,
        final_scout,
        verifier,
        digest(final_claims.model_dump()),
        digest(final_verdicts.model_dump()),
    )
    memo = synthesize_memo(task_id, synthesizer, sha, final_claims, final_verdicts, [rcpt_1])
    handoffs["memo"] = sign_action_envelope(
        lab, synthesizer, "submit_memo", "emit:memo", task_id, memo.model_dump()
    )
    return handoffs


async def run_task_pipeline(
    lab: MarketLab,
    task_id: str,
    contract_text: str,
    scenario: ScenarioMode = "auto",
) -> dict[str, Any]:
    spec = await lab.publish(task_id, task_type="AUDIT_CONTRACT_CLAUSES")
    await lab.bid("scout_01", spec)
    await lab.bid("backup_scout", spec)
    discovery = await lab.discover(spec)
    await lab.assign(discovery)
    primary = discovery["selected_agent"]
    alternates = [a["agent_id"] for a in discovery["ranked_alternates"]]
    backup = alternates[0] if alternates else None
    handoffs = build_signed_handoffs(
        lab,
        task_id,
        contract_text,
        primary,
        backup,
        "verifier_01",
        "synthesizer_01",
        scenario=scenario,
    )
    payload = {
        "specification_hash": spec["specification_hash"],
        "contract_text": contract_text,
        "verifier_agent_id": "verifier_01",
        "synthesizer_agent_id": "synthesizer_01",
        "backup_agent_id": backup,
        "adapter": "deterministic",
        "scenario": scenario,
        "signed_handoffs": handoffs,
    }
    return await lab.send(
        f"tasks/{task_id}/execute", "creator", "execute_task", task_id, payload, 201
    )


async def scenario(lab: MarketLab) -> dict[str, Any]:
    await lab.register("creator", ["manage:task"])
    await lab.register("scout_01", SCOUT, 0.92, 500)
    await lab.register("backup_scout", SCOUT, 0.85, 500)
    await lab.register("verifier_01", ["agent:heartbeat", "emit:verdicts"], 0.95, 500)
    await lab.register("synthesizer_01", ["agent:heartbeat", "emit:memo"], 0.93, 500)
    for name in ("scout_01", "backup_scout", "verifier_01", "synthesizer_01"):
        await lab.pulse(name)

    clean = await run_task_pipeline(lab, "audit_clean", CLEAN_CONTRACT, "clean")
    retried = await run_task_pipeline(lab, "audit_retry", RETRY_CONTRACT, "backup_failover")
    refused = await run_task_pipeline(
        lab, "audit_refusal", REFUSAL_CONTRACT, "insufficient_evidence"
    )

    for rcpt in clean["receipts"] + retried["receipts"] + refused["receipts"]:
        verified = (await lab.http.get(f"receipts/{rcpt['receipt_id']}")).raise_for_status().json()
        if verified["receipt_hash"] != rcpt["receipt_hash"]:
            raise RuntimeError("Receipt verification mismatch")

    scout_profile = (await lab.http.get("agents/scout_01")).raise_for_status().json()
    backup_profile = (await lab.http.get("agents/backup_scout")).raise_for_status().json()
    if scout_profile["stake_locked"] != 0 or backup_profile["stake_locked"] != 0:
        raise RuntimeError("Reservations were not released after execution")

    ledger = (await lab.http.get("ledger/verify")).raise_for_status().json()
    if not ledger["valid"]:
        raise RuntimeError("Ledger verification failed")

    return {
        "executions": [clean, retried, refused],
        "ledger": ledger,
    }


def render_report(data: dict[str, Any]) -> str:
    rows = [
        [
            "Task ID",
            "Status",
            "Memo Status",
            "Primary -> Final Scout",
            "Retries",
            "Verified Claims",
            "Omitted",
            "Policy Flags",
            "Receipts",
        ]
    ]
    for ex in data["executions"]:
        memo = ex["memo"]
        rows.append(
            [
                ex["task_id"],
                ex["status"],
                ex["memo_status"] or "—",
                f"{ex['primary_scout_id']} -> {ex['final_scout_id']}",
                str(ex["retry_count"]),
                str(len(memo["verified_claims"])) if memo else "0",
                str(len(memo["omitted_claim_ids"])) if memo else "0",
                ", ".join(memo["policy_flags"]) if memo and memo["policy_flags"] else "NONE",
                str(len(ex["receipts"])),
            ]
        )
    widths = [max(len(v) for v in col) for col in zip(*rows, strict=True)]
    rows.insert(1, ["-" * w for w in widths])
    table = "\n".join(
        "| " + " | ".join(v.ljust(w) for v, w in zip(row, widths, strict=True)) + " |"
        for row in rows
    )
    return (
        "# AegisMesh Phase 3 contract audit demo\n\n"
        f"{table}\n\n"
        f"Verified {data['ledger']['verified_count']} ledger events from genesis.\n"
    )


async def main() -> None:
    with TemporaryDirectory(prefix="aegis-phase3-") as folder:
        app = create_app(Settings.model_construct(db_path=Path(folder) / "demo.sqlite3"))
        migrate(app.state.engine)
        async with offline_client(app) as http:
            lab = MarketLab(http, app.state.engine, now_ms() + 5000)
            app.state.clock = lambda: lab.now
            data = await scenario(lab)
    output = Path("artifacts")
    output.mkdir(exist_ok=True)
    text = render_report(data)
    (output / "phase3_demo.json").write_text(json.dumps(data, indent=2) + "\n")
    (output / "phase3_demo.md").write_text(text)
    print(text)


if __name__ == "__main__":
    asyncio.run(main())
