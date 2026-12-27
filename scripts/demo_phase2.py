"""Rehearse eligibility, selection and double-assignment defenses on a temporary database."""

import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from sqlalchemy import select

from backend.app import create_app
from backend.config import Settings, now_ms
from backend.database.models import Agent, Availability, Lease
from backend.database.session import migrate, transaction
from backend.services.revocation import revoke
from scripts.market_client import SCOUT, MarketLab
from scripts.offline import offline_client


async def scenario(lab: MarketLab) -> dict[str, Any]:
    await lab.register("creator", ["manage:task"])
    scores = {
        "experienced_scout": 0.82,
        "twin_scout": 0.82,
        "new_scout": 0.0,
        "high_rep_scout": 0.96,
        "low_rep_scout": 0.20,
        "offline_scout": 0.91,
        "busy_scout": 0.99,
        "low_stake_scout": 0.70,
        "expired_scout": 0.90,
        "quarantined": 0.99,
        "revoked": 1.0,
        "verifier": 0.90,
        "synthesizer": 0.88,
    }
    for name, rep in scores.items():
        role = {"verifier": "emit:verdicts", "synthesizer": "emit:memo"}.get(name, "emit:claims")
        await lab.register(name, [*SCOUT[:-1], role], rep, 50 if name == "low_stake_scout" else 500)
    lab.now = now_ms() + 1000
    await lab.pulse("offline_scout")
    lab.now += 45000
    for name in scores:
        if name != "offline_scout":
            await lab.pulse(name)
    with transaction(lab.engine, write=True) as db:
        db.get_one(Availability, "busy_scout").maximum_concurrency = 1
        db.get_one(Agent, "quarantined").status = "QUARANTINED"
        revoke(db, "revoked")
        lease = db.scalars(
            select(Lease).filter_by(agent_id="expired_scout", allowed_scope="emit:claims")
        ).one()
        lease.expires_at = lab.now
    prior = await lab.publish("existing_job")
    await lab.bid("busy_scout", prior)
    await lab.assign(await lab.discover(prior))
    spec = await lab.publish()
    for name in ["twin_scout", "experienced_scout", "new_scout", "high_rep_scout", "low_rep_scout"]:
        await lab.bid(name, spec)
    denied = await lab.bid("low_stake_scout", spec, 403)
    decision = await lab.discover(spec)
    assignment = await lab.assign(decision)
    agent_id = assignment["agent_id"]
    profile = (await lab.http.get(f"agents/{agent_id}")).raise_for_status().json()
    load = (await lab.http.get(f"agents/{agent_id}/workload")).raise_for_status().json()
    if profile["stake_locked"] != 200 or load["active_tasks"] != [spec["task_id"]]:
        raise RuntimeError("Missing stake or capacity reservation")
    duplicate = await lab.assign(decision, 409)
    none = await lab.discover(await lab.publish("no_match", minimum_stake=9999))
    ranking = decision["ranked_candidates"]
    if (
        [r["agent_id"] for r in ranking[:3]]
        != ["high_rep_scout", "experienced_scout", "twin_scout"]
        or ranking[1]["score"] != ranking[2]["score"]
        or none["selected_agent"] is not None
        or duplicate["error"]["code"] != "not_assignable"
        or denied["error"]["code"] != "INSUFFICIENT_STAKE"
    ):
        raise RuntimeError("Unexpected selection, tie or rejection")
    ledger = (await lab.http.get("ledger/verify")).raise_for_status().json()
    if not ledger["valid"]:
        raise RuntimeError("Broken ledger")
    return {
        "registered_agents": len(lab.clients),
        "discovery": decision,
        "assignment_hash": assignment["contract_hash"],
        "reserved_stake": profile["stake_locked"],
        "active_tasks": load["active_tasks"],
        "duplicate": duplicate["error"]["code"],
        "no_match": none,
        "ledger": ledger,
    }


def report(data: dict[str, Any]) -> str:
    result = data["discovery"]
    rows = [
        [
            "Agent ID",
            "Capability Fit",
            "Trust",
            "Capacity",
            "Stake",
            "Reliability",
            "Final Score",
            "Decision",
            "Rejection Reason",
        ]
    ]
    for item in result["ranked_candidates"] + result["rejected_candidates"]:
        comp = item["components"]
        name = item["agent_id"]
        outcome = (
            "REJECT"
            if item["rejection_reasons"]
            else "SELECT"
            if name == result["selected_agent"]
            else "ALTERNATE"
        )
        rows.append(
            [
                name,
                *[
                    str(comp[k])
                    for k in (
                        "capability_fit",
                        "effective_trust",
                        "available_capacity",
                        "stake_sufficiency",
                        "historical_reliability",
                    )
                ],
                str(item["score"]) if item["score"] is not None else "—",
                outcome,
                ", ".join(item["rejection_reasons"]) or "—",
            ]
        )
    widths = [max(len(value) for value in column) for column in zip(*rows, strict=True)]
    rows.insert(1, ["-" * width for width in widths])
    table = "\n".join(
        "| " + " | ".join(v.ljust(w) for v, w in zip(row, widths, strict=True)) + " |"
        for row in rows
    )
    return (
        f"# AegisMesh Phase 2 auction\n\n{data['registered_agents']} registered agents. Scores use basis points.\n\n"
        f"{table}\n\n{result['selected_agent']} wins with {result['selected_score']} bp and the highest eligible trust. "
        "The experienced and twin scouts tie on all numerical criteria. Agent ID breaks the tie.\n\n"
        f"Reserved {data['reserved_stake']} stake units and one slot. Contract digest `{data['assignment_hash']}`.\n\n"
        f"Duplicate assignment returned 409 ({data['duplicate']}). The second auction has "
        f"{data['no_match']['eligible_candidate_count']} eligible agents. Verified {data['ledger']['verified_count']} events.\n"
    )


async def main() -> None:
    with TemporaryDirectory(prefix="aegis-market-") as folder:
        app = create_app(Settings.model_construct(db_path=Path(folder) / "demo.sqlite3"))
        migrate(app.state.engine)
        async with offline_client(app) as http:
            lab = MarketLab(http, app.state.engine, now_ms())
            app.state.clock = lambda: lab.now
            data = await scenario(lab)
    output = Path("artifacts")
    output.mkdir(exist_ok=True)
    text = report(data)
    (output / "phase2_demo.json").write_text(json.dumps(data, indent=2) + "\n")
    (output / "phase2_demo.md").write_text(text)
    print(text)


if __name__ == "__main__":
    asyncio.run(main())
