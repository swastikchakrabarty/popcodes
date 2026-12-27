import pytest

from backend.config import now_ms
from scripts.market_client import SCOUT, MarketLab


@pytest.fixture
async def lab(app, client, engine):
    market = MarketLab(client, engine, now_ms() + 5000)
    app.state.clock = lambda: market.now
    await market.register("creator", ["manage:task"])
    await market.register("scout", SCOUT, 0.75, 300)
    return market


@pytest.fixture
async def auction(lab):
    await lab.pulse("scout")
    return await lab.publish()


@pytest.fixture
async def decision(lab, auction):
    await lab.bid("scout", auction)
    return await lab.discover(auction)
