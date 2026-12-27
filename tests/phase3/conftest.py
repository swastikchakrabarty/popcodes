import pytest

from backend.config import now_ms
from scripts.market_client import SCOUT, MarketLab


@pytest.fixture
async def audit_lab(app, client, engine):
    market = MarketLab(client, engine, now_ms() + 5000)
    app.state.clock = lambda: market.now
    await market.register("creator", ["manage:task"])
    await market.register("scout_01", SCOUT, 0.90, 500)
    await market.register("backup_scout", SCOUT, 0.80, 500)
    await market.register("verifier_01", ["agent:heartbeat", "emit:verdicts"], 0.95, 500)
    await market.register("synthesizer_01", ["agent:heartbeat", "emit:memo"], 0.92, 500)
    for name in ("scout_01", "backup_scout", "verifier_01", "synthesizer_01"):
        await market.pulse(name)
    return market


@pytest.fixture
async def assigned_task(audit_lab):
    spec = await audit_lab.publish("contract_01", task_type="AUDIT_CONTRACT_CLAUSES")
    await audit_lab.bid("scout_01", spec)
    await audit_lab.bid("backup_scout", spec)
    decision = await audit_lab.discover(spec)
    await audit_lab.assign(decision)
    return spec, decision
