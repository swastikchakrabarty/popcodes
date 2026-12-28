"""Isolated signed HTTP live-demo driver for AegisMesh judge walkthroughs.

Runs strictly against a live demo server (default http://127.0.0.1:8000 serving
data/demo_aegismesh.sqlite3) using the established Ed25519 envelope workflow.
Never bypasses auth, nonces, scopes, leases, discovery, or verification checks,
and never prints or persists private keys or raw signatures.
"""

from __future__ import annotations

import argparse
import asyncio
import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from backend.adapters.deterministic import DeterministicAdapter
from backend.config import now_ms
from backend.core.canonical import digest
from backend.core.crypto import decode, generate_key, public_key, sign
from backend.core.dag import synthesize_memo
from backend.core.offsets import source_digest
from backend.core.permissions import MARKET_ACTIONS
from backend.schemas.audit import Claim, ClaimSet
from backend.services.receipts import expected_receipt_id
from scripts.reset_demo import DEFAULT_DEMO_DB, keyring_path_for

DEFAULT_BASE_URL = "http://127.0.0.1:8000"
DEFAULT_KEYRING = keyring_path_for(DEFAULT_DEMO_DB)

DEFAULT_SYNTHETIC_CONTRACT = (
    "Clause A \u2014 Supplier shall maintain encrypted escrow audit logs within 5 business days "
    "and assumes unlimited liability for gross negligence and indemnifies Customer without limit.\n"
    "Clause B \u2014 Contractor irrevocably assigns all intellectual property rights created "
    "hereunder, including all background IP, as Customer sole and exclusive property.\n"
    "Clause C \u2014 Customer may terminate immediately without notice and without any cure period "
    "upon material breach."
)

EMIT_CLAIMS_INPUT = digest({"type": "object", "title": "emit:claims input"})
EMIT_CLAIMS_OUTPUT = digest({"type": "object", "title": "emit:claims output"})
HEARTBEAT_AGENTS = (
    "scout_01",
    "backup_scout",
    "verifier_01",
    "synthesizer_01",
    "sybil_1",
    "sybil_2",
)
LIVE_AGENTS = ("creator", *HEARTBEAT_AGENTS)


@dataclass
class LiveSigner:
    """In-memory Ed25519 client identity loaded from the untracked local demo keyring."""

    agent_id: str
    key: Ed25519PrivateKey = field(repr=False)
    key_epoch: int
    nonce: int

    def sign_envelope(
        self, action: str, task_id: str, payload: dict[str, Any], *, scope: str | None = None
    ) -> dict[str, Any]:
        self.nonce += 1
        body = {
            "protocol": "aegismesh.action.v1",
            "agent_id": self.agent_id,
            "key_epoch": self.key_epoch,
            "scope": scope or MARKET_ACTIONS[action],
            "nonce": self.nonce,
            "timestamp_ms": now_ms(),
            "task_id": task_id,
            "payload_hash": digest(payload),
            "action": action,
        }
        return {"body": body, "payload": payload, "signature": sign(self.key, body)}


def _load_keyring(keyring_path: Path) -> dict[str, Ed25519PrivateKey]:
    if not keyring_path.exists():
        raise RuntimeError(
            "Demo client keyring not initialized. Run 'make reset-demo' once to seed "
            "data/demo_aegismesh.sqlite3 and initialize its local isolated demo keyring."
        )
    decoded = json.loads(keyring_path.read_text())
    raw_agents = decoded.get("agents", {})
    out: dict[str, Ed25519PrivateKey] = {}
    for agent_id in LIVE_AGENTS:
        seed_b64 = raw_agents.get(agent_id)
        if not isinstance(seed_b64, str):
            raise RuntimeError(
                f"Demo keyring is missing '{agent_id}'. Re-run 'make reset-demo' cleanly."
            )
        out[agent_id] = Ed25519PrivateKey.from_private_bytes(decode(seed_b64, 32))
    return out


async def _sync_signers(
    client: httpx.AsyncClient, keys: dict[str, Ed25519PrivateKey]
) -> dict[str, LiveSigner]:
    signers: dict[str, LiveSigner] = {}
    for agent_id, key in keys.items():
        res = await client.get(f"/api/v1/agents/{agent_id}")
        if res.status_code != 200:
            raise RuntimeError(
                f"Demo agent '{agent_id}' unavailable (HTTP {res.status_code}). "
                "Verify 'make dev-demo' is running against data/demo_aegismesh.sqlite3."
            )
        info = res.json()
        if info["public_key_ed25519"] != public_key(key):
            raise RuntimeError(
                f"Public key mismatch for '{agent_id}'. Re-run 'make reset-demo' cleanly before "
                "starting 'make dev-demo'."
            )
        signers[agent_id] = LiveSigner(
            agent_id=agent_id,
            key=key,
            key_epoch=int(info["key_epoch"]),
            nonce=int(info["last_accepted_nonce"]),
        )
    return signers


async def run_live_demo_audit(
    client: httpx.AsyncClient,
    *,
    keyring_path: Path = DEFAULT_KEYRING,
    task_id: str | None = None,
    contract_text: str = DEFAULT_SYNTHETIC_CONTRACT,
    run_security_checks: bool = True,
) -> dict[str, Any]:
    """Execute a real, signed end-to-end contract audit against the running API server."""
    health = (await client.get("/health")).raise_for_status().json()
    net = (await client.get("/api/v1/governance/status")).raise_for_status().json()
    if net.get("frozen"):
        raise RuntimeError(
            "Network is currently PAUSED/FROZEN by governance controls. Unfreeze before live audit."
        )
    ledger_before = (await client.get("/api/v1/ledger/verify")).raise_for_status().json()
    if not ledger_before.get("valid"):
        raise RuntimeError("Baseline ledger verification failed before live audit run.")

    keys = _load_keyring(keyring_path)
    signers = await _sync_signers(client, keys)

    # 1. Authenticated heartbeats so all eligible worker agents transition ONLINE genuinely.
    heartbeats: list[dict[str, Any]] = []
    for agent_id in HEARTBEAT_AGENTS:
        env = signers[agent_id].sign_envelope("heartbeat", "presence", {})
        hb = (await client.post("/api/v1/agents/heartbeat", json=env)).raise_for_status().json()
        heartbeats.append(
            {
                "agent_id": agent_id,
                "availability": hb["availability"],
                "available_capacity": hb["available_capacity"],
                "maximum_concurrency": hb["maximum_concurrency"],
            }
        )

    # 2. Create & publish unique synthetic contract task via signed API requests.
    chosen_task_id = task_id or f"live_audit_{datetime.now(UTC).strftime('%Y%m%d_%H%M%S')}"
    now = now_ms()
    terms_payload = {
        "task_type": "AUDIT_CONTRACT_CLAUSES",
        "title": f"Live Contract Risk Audit ({chosen_task_id})",
        "description": contract_text.strip(),
        "required_capabilities": ["emit:claims"],
        "required_scopes": ["read:contract"],
        "input_schema_hash": EMIT_CLAIMS_INPUT,
        "expected_output_schema_hash": EMIT_CLAIMS_OUTPUT,
        "minimum_reputation": 0,
        "minimum_effective_trust": 0,
        "minimum_stake": 100,
        "maximum_execution_time": 60,
        "bid_deadline": now + 120_000,
        "task_deadline": now + 600_000,
        "priority": 60,
        "maximum_candidates": 10,
    }
    create_env = signers["creator"].sign_envelope("create_task", chosen_task_id, terms_payload)
    draft = (await client.post("/api/v1/tasks", json=create_env)).raise_for_status().json()

    ref_payload = {"specification_hash": draft["specification_hash"]}
    pub_env = signers["creator"].sign_envelope("publish_task", chosen_task_id, ref_payload)
    published = (
        (await client.post(f"/api/v1/tasks/{chosen_task_id}/publish", json=pub_env))
        .raise_for_status()
        .json()
    )

    # 3. Signed competitive bidding from eligible Scout identities.
    bid_results: list[dict[str, Any]] = []
    for bidder in ("scout_01", "backup_scout"):
        bid_payload = {
            "task_specification_hash": published["specification_hash"],
            "proposed_execution_time": 20,
            "stake_offered": 200,
            "capability_schema_hash": published["capability_schema_hash"],
            "expires_at": published["task_deadline"],
        }
        bid_env = signers[bidder].sign_envelope("submit_bid", chosen_task_id, bid_payload)
        bid_res = (
            (await client.post(f"/api/v1/tasks/{chosen_task_id}/bids", json=bid_env))
            .raise_for_status()
            .json()
        )
        bid_results.append({"agent_id": bidder, "bid_id": bid_res["bid_id"]})

    # 4. Deterministic autonomous discovery, assignment, and multi-agent team selection.
    disc_env = signers["creator"].sign_envelope("discover", chosen_task_id, ref_payload)
    discovery = (
        (await client.post(f"/api/v1/tasks/{chosen_task_id}/discover", json=disc_env))
        .raise_for_status()
        .json()
    )
    assign_env = signers["creator"].sign_envelope(
        "assign_task", chosen_task_id, discovery["contract_terms"]
    )
    assignment = (
        (await client.post(f"/api/v1/tasks/{chosen_task_id}/assign", json=assign_env))
        .raise_for_status()
        .json()
    )
    team = (await client.get(f"/api/v1/tasks/{chosen_task_id}/team")).raise_for_status().json()

    primary_scout = team["scout_agent_id"]
    verifier = team["verifier_agent_id"]
    synthesizer = team["synthesizer_agent_id"]
    backup_scout = team["backup_agent_id"]

    # 5. Live negative/security checks before valid completion (never mutates/breaks state).
    security_checks: dict[str, Any] = {}
    if run_security_checks:
        bogus_key = generate_key()
        forged_body = {
            "protocol": "aegismesh.action.v1",
            "agent_id": primary_scout,
            "key_epoch": signers[primary_scout].key_epoch,
            "scope": "emit:claims",
            "nonce": signers[primary_scout].nonce + 1,
            "timestamp_ms": now_ms(),
            "task_id": chosen_task_id,
            "payload_hash": digest({"probe": "forged_signature"}),
            "action": "submit_claims",
        }
        forged_res = await client.post(
            "/api/v1/actions",
            json={
                "body": forged_body,
                "payload": {"probe": "forged_signature"},
                "signature": sign(bogus_key, forged_body),
            },
        )
        forged_err = forged_res.json().get("error", {})

        # Tampered evidence / false verdict mismatch -> HTTP 409 verdict_mismatch + ledger audit.
        adapter = DeterministicAdapter()
        sha = source_digest(contract_text)
        fake_claims = ClaimSet(
            task_id=chosen_task_id,
            agent_id=primary_scout,
            attempt=1,
            source_sha256=sha,
            claims=[
                Claim(
                    claim_id="claim_01",
                    category="OBLIGATION",
                    summary="Tampered span",
                    start_offset=0,
                    end_offset=12,
                    quote="UNVERIFIABLE_FABRICATED_QUOTE",
                    source_sha256=sha,
                )
            ],
        )
        real_verdicts_for_fake = adapter.verify_claims(
            chosen_task_id, verifier, 1, contract_text, fake_claims
        )
        forged_pass_verdicts = real_verdicts_for_fake.model_copy(
            update={
                "verdicts": [
                    v.model_copy(update={"status": "PASS", "offset_verified": True, "reasons": []})
                    for v in real_verdicts_for_fake.verdicts
                ],
                "has_contradiction": False,
                "missing_policy_flags": [],
            }
        )
        bad_memo = synthesize_memo(
            chosen_task_id, synthesizer, sha, fake_claims, forged_pass_verdicts, ["rcpt_tamper"]
        )
        tamper_handoffs = {
            "claim_attempt_1": signers[primary_scout].sign_envelope(
                "submit_claims", chosen_task_id, fake_claims.model_dump(), scope="emit:claims"
            ),
            "verdict_attempt_1": signers[verifier].sign_envelope(
                "submit_verdicts",
                chosen_task_id,
                forged_pass_verdicts.model_dump(),
                scope="emit:verdicts",
            ),
            "memo": signers[synthesizer].sign_envelope(
                "submit_memo", chosen_task_id, bad_memo.model_dump(), scope="emit:memo"
            ),
        }
        tamper_exec = signers["creator"].sign_envelope(
            "execute_task",
            chosen_task_id,
            {
                "specification_hash": published["specification_hash"],
                "contract_text": contract_text,
                "backup_agent_id": backup_scout,
                "adapter": "deterministic",
                "scenario": "clean",
                "signed_handoffs": tamper_handoffs,
            },
        )
        tamper_res = await client.post(f"/api/v1/tasks/{chosen_task_id}/execute", json=tamper_exec)
        tamper_err = tamper_res.json().get("error", {})
        if forged_res.status_code != 401 or tamper_res.status_code != 409:
            raise RuntimeError(
                f"Expected security rejections (401/409), got {forged_res.status_code}/{tamper_res.status_code}"
            )
        security_checks = {
            "forged_signature": {"status": forged_res.status_code, "code": forged_err.get("code")},
            "tampered_evidence": {"status": tamper_res.status_code, "code": tamper_err.get("code")},
        }
        # Re-sync exact committed nonces (rejected executions roll back cleanly).
        signers = await _sync_signers(client, keys)

    # 6. Genuine signed multi-agent audit execution (Scout -> Verifier -> Synthesizer).
    adapter = DeterministicAdapter()
    sha = source_digest(contract_text)
    claims = adapter.extract_claims(
        chosen_task_id, primary_scout, 1, contract_text, scenario="clean"
    )
    verdicts = adapter.verify_claims(chosen_task_id, verifier, 1, contract_text, claims)
    rcpt_1 = expected_receipt_id(
        chosen_task_id,
        primary_scout,
        verifier,
        digest(claims.model_dump()),
        digest(verdicts.model_dump()),
    )
    memo = synthesize_memo(chosen_task_id, synthesizer, sha, claims, verdicts, [rcpt_1])
    signed_handoffs = {
        "claim_attempt_1": signers[primary_scout].sign_envelope(
            "submit_claims", chosen_task_id, claims.model_dump(), scope="emit:claims"
        ),
        "verdict_attempt_1": signers[verifier].sign_envelope(
            "submit_verdicts", chosen_task_id, verdicts.model_dump(), scope="emit:verdicts"
        ),
        "memo": signers[synthesizer].sign_envelope(
            "submit_memo", chosen_task_id, memo.model_dump(), scope="emit:memo"
        ),
    }
    exec_payload = {
        "specification_hash": published["specification_hash"],
        "contract_text": contract_text,
        "backup_agent_id": backup_scout,
        "adapter": "deterministic",
        "scenario": "clean",
        "signed_handoffs": signed_handoffs,
    }
    exec_env = signers["creator"].sign_envelope("execute_task", chosen_task_id, exec_payload)
    execution = (
        (await client.post(f"/api/v1/tasks/{chosen_task_id}/execute", json=exec_env))
        .raise_for_status()
        .json()
    )

    # 7. Verify receipts, ledger advancement, and deterministic replay from genesis.
    verified_receipts: list[dict[str, Any]] = []
    for rcpt in execution["receipts"]:
        verified = (
            (await client.get(f"/api/v1/receipts/{rcpt['receipt_id']}")).raise_for_status().json()
        )
        if verified["receipt_hash"] != rcpt["receipt_hash"]:
            raise RuntimeError("Co-task receipt verification mismatch")
        verified_receipts.append(
            {
                "receipt_id": verified["receipt_id"],
                "from_agent": verified["from_agent"],
                "to_agent": verified["to_agent"],
                "ledger_sequence": verified["ledger_sequence"],
                "receipt_hash": verified["receipt_hash"],
                "signed_handoff": bool(
                    verified.get("from_signature_reference")
                    and verified.get("verdict_signature_reference")
                ),
            }
        )

    ledger_after = (await client.get("/api/v1/ledger/verify")).raise_for_status().json()
    replay = (await client.get(f"/api/v1/trace/{chosen_task_id}/replay")).raise_for_status().json()
    if not ledger_after.get("valid") or not replay.get("chain_valid"):
        raise RuntimeError("Post-execution ledger or replay verification failed")
    if ledger_after["verified_count"] <= ledger_before["verified_count"]:
        raise RuntimeError("Ledger sequence did not advance after live execution")

    return {
        "health": health,
        "task_id": chosen_task_id,
        "task_status": execution["status"],
        "memo_status": execution["memo_status"],
        "ledger_before": ledger_before["verified_count"],
        "ledger_after": ledger_after["verified_count"],
        "events_added": ledger_after["verified_count"] - ledger_before["verified_count"],
        "heartbeats": heartbeats,
        "bids": bid_results,
        "discovery": {
            "selected_agent": discovery["selected_agent"],
            "selected_score": discovery["selected_score"],
            "ranked_candidates": [
                {"agent_id": c["agent_id"], "score": c["score"]}
                for c in discovery["ranked_candidates"]
            ],
            "rejection_reasons": discovery["rejection_reasons"],
            "assignment_id": assignment["assignment_id"],
        },
        "team_plan": team,
        "policy_flags": execution["memo"]["policy_flags"],
        "verified_claims_count": len(execution["memo"]["verified_claims"]),
        "verified_quotes": [
            {
                "claim_id": c["claim_id"],
                "start_offset": c["start_offset"],
                "end_offset": c["end_offset"],
                "quote": c["quote"],
            }
            for c in execution["memo"]["verified_claims"]
        ],
        "receipts": verified_receipts,
        "replay": {
            "chain_valid": replay["chain_valid"],
            "status_timeline": replay["status_timeline"],
            "replay_hash": replay["replay_hash"],
        },
        "security_checks": security_checks,
    }


def _print_summary(result: dict[str, Any]) -> None:
    print(f"\n=== AEGISMESH LIVE END-TO-END AUDIT: {result['task_id']} ===")
    print(
        f"Ledger events : #{result['ledger_before']} -> #{result['ledger_after']} "
        f"(+{result['events_added']} verified hash-chained events)"
    )
    online = [h["agent_id"] for h in result["heartbeats"] if h["availability"] == "ONLINE"]
    print(f"Heartbeats    : {len(online)} agents verified ONLINE ({', '.join(online)})")
    ranked = ", ".join(
        f"{c['agent_id']} ({c['score']} bp)" for c in result["discovery"]["ranked_candidates"]
    )
    print(f"Discovery     : winner={result['discovery']['selected_agent']} | ranked=[{ranked}]")
    print(
        f"Team Plan     : Scout={result['team_plan']['scout_agent_id']} -> "
        f"Verifier={result['team_plan']['verifier_agent_id']} -> "
        f"Synthesizer={result['team_plan']['synthesizer_agent_id']} "
        f"(backup={result['team_plan']['backup_agent_id']})"
    )
    print(
        f"Audit Result  : {result['task_status']} | memo={result['memo_status']} | "
        f"flags={result['policy_flags']} | claims={result['verified_claims_count']}"
    )
    for q in result["verified_quotes"]:
        print(f"  - {q['claim_id']} [{q['start_offset']}..{q['end_offset']}]: {q['quote']}")
    print("Handoff Receipts:")
    for r in result["receipts"]:
        print(
            f"  - {r['receipt_id']} ({r['from_agent']} -> {r['to_agent']}, "
            f"seq=#{r['ledger_sequence']}, signed_handoff={r['signed_handoff']})"
        )
    if result["security_checks"]:
        print(f"Security Refusal Checks : {result['security_checks']}")
    print(
        f"Replay Proof  : chain_valid={result['replay']['chain_valid']} | "
        f"timeline={' -> '.join(result['replay']['status_timeline'])} | "
        f"replay_hash={result['replay']['replay_hash'][:16]}..."
    )


async def _amain(args: argparse.Namespace) -> None:
    contract = args.contract_file.read_text() if args.contract_file else args.contract_text
    async with httpx.AsyncClient(base_url=args.base_url.rstrip("/"), timeout=20.0) as client:
        result = await run_live_demo_audit(
            client,
            keyring_path=args.keyring,
            task_id=args.task_id,
            contract_text=contract,
            run_security_checks=not args.skip_security_checks,
        )
    output = Path("artifacts/live_demo_audit.json")
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(result, indent=2) + "\n")
    _print_summary(result)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a live signed AegisMesh contract audit")
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL, help="Running demo API URL")
    parser.add_argument(
        "--keyring",
        type=Path,
        default=DEFAULT_KEYRING,
        help="Path to the untracked local demo keyring JSON generated by reset_demo.py",
    )
    parser.add_argument("--task-id", default=None, help="Optional custom unique task identifier")
    parser.add_argument(
        "--contract-text",
        default=DEFAULT_SYNTHETIC_CONTRACT,
        help="Synthetic contract clauses to audit",
    )
    parser.add_argument(
        "--contract-file",
        type=Path,
        default=None,
        help="Optional UTF-8 text file containing synthetic contract clauses",
    )
    parser.add_argument(
        "--skip-security-checks",
        action="store_true",
        help="Skip live 401/409 security rejection verification checks",
    )
    asyncio.run(_amain(parser.parse_args()))


if __name__ == "__main__":
    main()
