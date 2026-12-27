import pytest

from backend.config import now_ms
from backend.core.crypto import generate_key, public_key
from backend.database.session import transaction
from backend.services.governance import enroll_operator
from scripts.market_client import SCOUT, MarketLab


@pytest.fixture
async def gov_lab(app, client, engine):
    market = MarketLab(client, engine, now_ms() + 5000)
    app.state.clock = lambda: market.now
    op_key = generate_key()
    with transaction(engine, write=True) as db:
        enroll_operator(db, "operator_01", public_key(op_key), now=market.now)
    await market.register("creator", ["manage:task"])
    await market.register("scout_01", [*SCOUT, "submit:review"], 0.80, 500)
    await market.register("backup_scout", [*SCOUT, "submit:review"], 0.70, 500)
    await market.register(
        "verifier_01", ["agent:heartbeat", "emit:verdicts", "submit:review"], 0.90, 500
    )
    await market.register(
        "synthesizer_01", ["agent:heartbeat", "emit:memo", "submit:review"], 0.90, 500
    )
    for name in ("scout_01", "backup_scout", "verifier_01", "synthesizer_01"):
        await market.pulse(name)
    return market, op_key
