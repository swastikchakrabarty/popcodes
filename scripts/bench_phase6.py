"""Deterministic offline micro-benchmarks for AegisMesh Phase 6."""

from __future__ import annotations

import asyncio
import json
import os
import platform
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import mean
from tempfile import TemporaryDirectory
from typing import Any

from backend.app import create_app
from backend.config import Settings, Weights, now_ms
from backend.core.canonical import digest
from backend.core.crypto import generate_key, public_key, sign, verify
from backend.core.discovery import evaluate
from backend.core.ledger import append, verify_chain
from backend.database.session import make_engine, migrate, transaction
from backend.schemas.discovery import Candidate, Snapshot
from backend.schemas.market import BidView, Listing, TaskSpec
from scripts.demo_phase1 import action, intent, proof, provision
from scripts.demo_phase3 import CLEAN_CONTRACT, run_task_pipeline
from scripts.market_client import SCOUT, MarketLab
from scripts.offline import offline_client


def _percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx], 3)


def _summarize(
    name: str, samples_ms: list[float], extra: dict[str, Any] | None = None
) -> dict[str, Any]:
    avg = mean(samples_ms)
    total_s = sum(samples_ms) / 1000.0
    row: dict[str, Any] = {
        "benchmark": name,
        "iterations": len(samples_ms),
        "p50_ms": _percentile(samples_ms, 50.0),
        "p95_ms": _percentile(samples_ms, 95.0),
        "mean_ms": round(avg, 3),
        "throughput_ops_sec": round(len(samples_ms) / total_s, 1) if total_s > 0 else 0.0,
    }
    if extra:
        row.update(extra)
    return row


def _read_mem_gib() -> float | None:
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal:"):
                kb = int(line.split()[1])
                return round(kb / (1024 * 1024), 2)
    except OSError:
        pass
    return None


def _bench_crypto(iterations: int = 200) -> dict[str, Any]:
    priv = generate_key()
    pub = public_key(priv)
    payload = {"agent_id": "bench_agent", "nonce": 42, "task_id": "contract_1"}
    samples: list[float] = []
    for _ in range(iterations):
        t0 = time.perf_counter()
        sig = sign(priv, payload)
        assert verify(pub, payload, sig)
        samples.append((time.perf_counter() - t0) * 1000.0)
    return _summarize("ed25519_sign_and_verify", samples)


def _bench_discovery(iterations: int = 25, pool_size: int = 20) -> dict[str, Any]:
    now = 1_800_000_000_000
    cap_schema = digest(["1" * 64, "2" * 64])
    spec = TaskSpec(
        task_id="bench_task",
        creator_agent_id="creator",
        task_type="AUDIT_CONTRACT_CLAUSES",
        title="Bench task",
        description="Deterministic ranking bench",
        required_capabilities=["emit:claims"],
        required_scopes=["read:contract"],
        input_schema_hash="1" * 64,
        expected_output_schema_hash="2" * 64,
        minimum_reputation=0,
        minimum_effective_trust=0,
        minimum_stake=50,
        maximum_execution_time=60,
        bid_deadline=now + 100_000,
        task_deadline=now + 500_000,
        priority=50,
        maximum_candidates=10,
        status="BIDDING",
        created_at=now,
        updated_at=now,
        specification_hash="3" * 64,
        capability_schema_hash=cap_schema,
    )
    candidates: list[Candidate] = []
    for i in range(pool_size):
        aid = f"scout_{i:02d}"
        candidates.append(
            Candidate(
                profile=Listing(
                    agent_id=aid,
                    owner_id=f"owner_{i:02d}",
                    status="ACTIVE",
                    availability="ONLINE",
                    last_heartbeat=now,
                    maximum_concurrency=3,
                    active_tasks=[],
                    workload=i % 2,
                    available_capacity=3 - (i % 2),
                    heartbeat_interval_seconds=15,
                    offline_seconds=45,
                    reputation=7000 + i * 100,
                    available_stake=300,
                    capabilities=["emit:claims", "read:contract"],
                    active_scopes=["emit:claims", "read:contract", "submit:bid", "agent:heartbeat"],
                ),
                key_epoch=1,
                schemas={"emit:claims": ["1" * 64, "2" * 64]},
                expired_scopes=[],
                stale_scopes=[],
                bid=BidView(
                    bid_id=f"bid_{i:02d}",
                    task_id="bench_task",
                    agent_id=aid,
                    agent_key_epoch=1,
                    task_specification_hash="3" * 64,
                    proposed_execution_time=30,
                    stake_offered=200,
                    capability_schema_hash=cap_schema,
                    submitted_at=now,
                    expires_at=now + 100_000,
                    status="SUBMITTED",
                    signature_reference="5" * 64,
                ),
                effective_trust=7000 + i * 100,
                historical_reliability=8000,
            )
        )
    snap = Snapshot(
        task=spec,
        creator_owner="owner_creator",
        candidates=candidates,
        weights=Weights(),
        evaluation_timestamp=now,
    )
    samples: list[float] = []
    for _ in range(iterations):
        t0 = time.perf_counter()
        ranking, _evals = evaluate(snap)
        assert ranking.selected_agent is not None
        samples.append((time.perf_counter() - t0) * 1000.0)
    return _summarize("discovery_rank_20_candidates", samples, {"pool_size": pool_size})


async def _bench_http_and_dag(tmp_dir: Path) -> list[dict[str, Any]]:
    now = now_ms() + 10_000
    db_path = tmp_dir / "bench.sqlite3"
    cfg = Settings.model_construct(db_path=db_path)
    engine = make_engine(cfg)
    migrate(engine, "head")
    app = create_app(cfg, clock=lambda: now)
    results: list[dict[str, Any]] = []

    try:
        async with offline_client(app) as client:
            # Measure authenticated /actions admission (30 sequential SQLite WAL commits)
            k = generate_key()
            reg_intent = intent("bench_actor", k, ["read:contract"])
            provision(engine, reg_intent, ["read:contract"])
            (
                await client.post("agents/register", json=await proof(client, reg_intent, k))
            ).raise_for_status()

            action_samples: list[float] = []
            for nonce in range(1, 31):
                env = action(
                    k,
                    agent_id="bench_actor",
                    nonce=nonce,
                    action="read_contract",
                    scope="read:contract",
                    timestamp_ms=now,
                )
                t0 = time.perf_counter()
                res = await client.post("actions", json=env)
                assert res.status_code == 200
                action_samples.append((time.perf_counter() - t0) * 1000.0)
            results.append(_summarize("authenticated_action_sqlite_wal", action_samples))

            # Measure end-to-end 3-agent Contract Audit DAG (5 executions)
            lab = MarketLab(client, engine, now)
            await lab.register("creator", ["manage:task"])
            await lab.register("scout_01", SCOUT, 0.90, 1000)
            await lab.register("backup_scout", SCOUT, 0.85, 500)
            await lab.register("verifier_01", ["agent:heartbeat", "emit:verdicts"], 0.95, 500)
            await lab.register("synthesizer_01", ["agent:heartbeat", "emit:memo"], 0.92, 500)
            for aid in ("scout_01", "backup_scout", "verifier_01", "synthesizer_01"):
                await lab.pulse(aid)

            dag_samples: list[float] = []
            for i in range(1, 6):
                t0 = time.perf_counter()
                await run_task_pipeline(lab, f"bench_exec_{i}", CLEAN_CONTRACT, "clean")
                dag_samples.append((time.perf_counter() - t0) * 1000.0)
            results.append(_summarize("audit_dag_3agent_e2e", dag_samples))

        # Measure full ledger chain verification across persisted events
        ver_samples: list[float] = []
        event_count = 0
        for _ in range(10):
            t0 = time.perf_counter()
            with transaction(engine) as db:
                verification = verify_chain(db)
                assert verification.valid
                event_count = verification.verified_count
            ver_samples.append((time.perf_counter() - t0) * 1000.0)
        results.append(
            _summarize("ledger_verify_full_chain", ver_samples, {"verified_events": event_count})
        )

        # Measure SQLite WAL BEGIN IMMEDIATE concurrent append throughput (8 workers)
        def write_worker(idx: int) -> float:
            eng = make_engine(cfg)
            try:
                t0 = time.perf_counter()
                with transaction(eng, write=True) as db:
                    append(
                        db,
                        "ACTION_ACCEPTED",
                        f"{idx:064x}",
                        actor="bench_actor",
                        metadata={"worker": idx},
                    )
                return (time.perf_counter() - t0) * 1000.0
            finally:
                eng.dispose()

        with ThreadPoolExecutor(max_workers=4) as pool:
            wal_samples = list(pool.map(write_worker, range(8)))
        results.append(
            _summarize("concurrent_wal_begin_immediate_append", wal_samples, {"workers": 8})
        )
    finally:
        engine.dispose()

    return results


def run_benchmarks() -> dict[str, Any]:
    with TemporaryDirectory() as tmp:
        rows = [
            _bench_crypto(),
            _bench_discovery(),
            *asyncio.run(_bench_http_and_dag(Path(tmp))),
        ]
    return {
        "generated_at": now_ms(),
        "hardware": {
            "platform": platform.platform(),
            "architecture": platform.machine(),
            "python_version": platform.python_version(),
            "cpu_count": os.cpu_count(),
            "ram_gib": _read_mem_gib(),
        },
        "benchmarks": rows,
    }


def main() -> None:
    report = run_benchmarks()
    out = Path("artifacts/benchmarks.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n")
    print(f"Hardware: {report['hardware']}")
    for row in report["benchmarks"]:
        print(
            f"- {row['benchmark']}: p50={row['p50_ms']}ms, p95={row['p95_ms']}ms, "
            f"mean={row['mean_ms']}ms, throughput={row['throughput_ops_sec']} ops/s"
        )


if __name__ == "__main__":
    main()
