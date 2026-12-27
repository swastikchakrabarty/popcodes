from sqlalchemy import text

from backend.config import now_ms
from backend.core.crypto import generate_key, public_key
from backend.database.session import transaction
from backend.services.governance import enroll_operator
from scripts.demo_phase3 import CLEAN_CONTRACT, run_task_pipeline, sign_action_envelope
from scripts.demo_phase4 import sign_operator_envelope
from scripts.market_client import SCOUT, MarketLab


async def test_sse_stream_cors_and_telemetry_endpoints(app, client, engine):
    now = now_ms() + 5000
    app.state.clock = lambda: now
    lab = MarketLab(client, engine, now)
    op_key = generate_key()
    with transaction(engine, write=True) as db:
        enroll_operator(db, "operator_01", public_key(op_key), now=now)

    await lab.register("creator", ["manage:task"])
    await lab.register("scout_01", [*SCOUT, "submit:review"], 0.85, 500)
    await lab.register("backup_scout", [*SCOUT, "submit:review"], 0.75, 500)
    await lab.register(
        "verifier_01", ["agent:heartbeat", "emit:verdicts", "submit:review"], 0.90, 500
    )
    await lab.register(
        "synthesizer_01", ["agent:heartbeat", "emit:memo", "submit:review"], 0.90, 500
    )
    for name in ("scout_01", "backup_scout", "verifier_01", "synthesizer_01"):
        await lab.pulse(name)

    execution = await run_task_pipeline(lab, "stream_job", CLEAN_CONTRACT, "clean")
    exec_id = execution["execution_id"]
    rcpt_id = execution["receipts"][0]["receipt_id"]

    # Structured ClaimSet / VerdictSet / RiskMemo artifact payloads.
    artifacts = (await client.get(f"executions/{exec_id}/artifacts")).raise_for_status().json()
    assert [a["artifact_type"] for a in artifacts] == ["CLAIM_SET", "VERDICT_SET", "RISK_MEMO"]
    assert artifacts[0]["payload"]["claims"][0]["start_offset"] >= 0
    assert artifacts[1]["payload"]["verdicts"][0]["offset_verified"] is True

    # Review & slash list routes expose persisted Phase 4 data cleanly.
    rev = await client.post(
        "governance/reviews",
        json=sign_action_envelope(
            lab,
            "verifier_01",
            "submit_review",
            "submit:review",
            "stream_job",
            {
                "task_id": "stream_job",
                "subject_id": "scout_01",
                "receipt_id": rcpt_id,
                "rating_bp": 9500,
            },
        ),
    )
    assert rev.status_code == 201
    reviews = (
        (await client.get("governance/reviews?task_id=stream_job&agent_id=scout_01"))
        .raise_for_status()
        .json()
    )
    assert len(reviews["items"]) == 1 and reviews["items"][0]["verified"] is True

    slash_res = await client.post(
        "governance/slash/backup_scout",
        json=sign_operator_envelope(
            "operator_01",
            op_key,
            1,
            "slash_agent",
            "backup_scout",
            {"severity": "MINOR", "reason": "audit_delay"},
            now,
        ),
    )
    assert slash_res.status_code == 200
    slashes = (
        (await client.get("governance/slashes?agent_id=backup_scout")).raise_for_status().json()
    )
    assert len(slashes["items"]) == 1 and slashes["items"][0]["severity"] == "MINOR"

    # SSE stream emits ledger events and supports Last-Event-ID + heartbeat.
    head = (await client.get("ledger/head")).raise_for_status().json()["sequence_number"]
    stream_resp = await client.get(f"ledger/stream?after_sequence={head - 2}&once=true")
    assert stream_resp.status_code == 200
    assert "text/event-stream" in stream_resp.headers["content-type"]
    assert "event: ledger" in stream_resp.text
    assert f"id: {head}" in stream_resp.text

    tail_resp = await client.get("ledger/stream?once=true", headers={"Last-Event-ID": str(head)})
    assert tail_resp.status_code == 200
    assert "event: heartbeat" in tail_resp.text

    # CORS loopback allowed vs disallowed origin.
    preflight = await client.options(
        "governance/freeze-network",
        headers={
            "Origin": "http://127.0.0.1:3000",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "http://127.0.0.1:3000"

    denied_cors = await client.get(
        "governance/status", headers={"Origin": "https://untrusted.example"}
    )
    assert denied_cors.status_code == 200
    assert "access-control-allow-origin" not in denied_cors.headers

    # Corrupt artifact JSON fails cleanly with 409 corrupt_execution.
    with transaction(engine, write=True) as db:
        db.execute(
            text("UPDATE audit_artifacts SET payload_json='not-json' WHERE artifact_id=:aid"),
            {"aid": artifacts[0]["artifact_id"]},
        )
    corrupt = await client.get(f"executions/{exec_id}/artifacts")
    assert corrupt.status_code == 409 and corrupt.json()["error"]["code"] == "corrupt_execution"
