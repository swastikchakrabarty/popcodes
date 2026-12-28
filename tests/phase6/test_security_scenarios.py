import asyncio
import stat
from pathlib import Path

import httpx
import pytest

from backend.app import create_app
from backend.config import Settings
from scripts.bench_phase6 import run_benchmarks
from scripts.live_demo_audit import run_live_demo_audit
from scripts.reset_demo import assert_safe_demo_path, keyring_path_for, reset_demo_database
from scripts.run_attacks import render_security_markdown, run_security_suite


async def test_adversarial_security_suite_and_honest_bypass(tmp_path):
    report = await run_security_suite(tmp_path)
    assert report["chain_valid"] is True
    assert report["verified_event_count"] > 100
    by_id = {item["id"]: item for item in report["scenarios"]}
    assert set(by_id) == {
        "invalid_identity",
        "replay_protection",
        "unauthorized_permissions",
        "unverified_reviews_and_fabricated_evidence",
        "canary_validation",
        "documented_honest_bypass",
    }
    for scenario in report["scenarios"]:
        assert scenario["passed"] is True, scenario
    md = render_security_markdown(report)
    assert "Documented Honest Bypass & v2 Mitigation" in md
    assert "UNVERIFIED_PAIR" in md


def test_demo_reset_guard_blocks_non_demo_paths_and_resets_demo_cleanly(tmp_path):
    with pytest.raises(ValueError, match="Refusing to reset non-demo database"):
        assert_safe_demo_path(Path("data/aegismesh.sqlite3"))

    demo_db = tmp_path / "demo_isolated.sqlite3"
    kr_path = keyring_path_for(demo_db)
    empty_res = reset_demo_database(demo_db, seed=False)
    assert empty_res["seeded"] is False and demo_db.exists()
    assert not kr_path.exists()

    seeded_res = reset_demo_database(demo_db, seed=True)
    assert seeded_res["seeded"] is True and seeded_res["verified_events"] >= 170
    assert kr_path.exists()
    assert stat.S_IMODE(kr_path.stat().st_mode) == 0o600

    cleared_res = reset_demo_database(demo_db, seed=False)
    assert cleared_res["seeded"] is False and not kr_path.exists()


async def test_live_demo_audit_driver_executes_signed_e2e_and_security_rejections(tmp_path):
    demo_db = tmp_path / "demo_live.sqlite3"
    await asyncio.to_thread(reset_demo_database, demo_db, seed=True)
    app = create_app(Settings.model_construct(db_path=demo_db))
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client,
    ):
        result = await run_live_demo_audit(
            client,
            keyring_path=keyring_path_for(demo_db),
            task_id="live_test_audit_01",
            run_security_checks=True,
        )
    assert result["task_id"] == "live_test_audit_01"
    assert result["task_status"] == "COMPLETED"
    assert result["memo_status"] == "COMPLETE"
    assert result["ledger_after"] > result["ledger_before"]
    assert result["verified_claims_count"] == 3
    assert set(result["policy_flags"]) == {
        "MISSING_CURE_PERIOD",
        "UNCAPPED_LIABILITY",
        "UNILATERAL_IP_ASSIGNMENT",
    }
    assert result["security_checks"] == {
        "forged_signature": {"status": 401, "code": "invalid_signature"},
        "tampered_evidence": {"status": 409, "code": "verdict_mismatch"},
    }
    assert result["replay"]["chain_valid"] is True
    assert result["replay"]["status_timeline"] == [
        "DRAFT",
        "OPEN",
        "BIDDING",
        "ASSIGNED",
        "IN_PROGRESS",
        "COMPLETED",
    ]
    assert all(r["signed_handoff"] is True for r in result["receipts"])


def test_phase6_benchmarks_execute_deterministically():
    data = run_benchmarks()
    names = {row["benchmark"] for row in data["benchmarks"]}
    assert {
        "ed25519_sign_and_verify",
        "discovery_rank_20_candidates",
        "authenticated_action_sqlite_wal",
        "audit_dag_3agent_e2e",
        "ledger_verify_full_chain",
        "concurrent_wal_begin_immediate_append",
    } <= names
    for row in data["benchmarks"]:
        assert row["p50_ms"] > 0 and row["p95_ms"] >= row["p50_ms"]


def test_docker_packaging_defines_non_root_and_healthchecks():
    backend_df = Path("Dockerfile").read_text()
    frontend_df = Path("Dockerfile.frontend").read_text()
    compose = Path("docker-compose.yml").read_text()
    assert "USER aegismesh" in backend_df and "HEALTHCHECK" in backend_df
    assert "USER nextjs" in frontend_df and "HEALTHCHECK" in frontend_df
    assert "service_healthy" in compose and "aegismesh_data:" in compose
    assert "AEGIS_API_ORIGIN: http://backend:8000" in compose
