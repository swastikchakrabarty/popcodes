import pytest

from backend.app import create_app
from backend.config import Settings
from backend.core.crypto import generate_key
from backend.database.session import migrate
from scripts.demo_phase1 import SCOPES, intent, proof, provision
from scripts.offline import offline_client


@pytest.fixture
def app(tmp_path):
    settings = Settings.model_construct(db_path=tmp_path / "test.sqlite3")
    application = create_app(settings)
    migrate(application.state.engine)
    yield application
    application.state.engine.dispose()


@pytest.fixture
def engine(app):
    return app.state.engine


@pytest.fixture
async def client(app):
    async with offline_client(app) as http:
        yield http


@pytest.fixture
def key():
    return generate_key()


@pytest.fixture
def approved(engine, key):
    scopes = SCOPES["scout_01"]
    data = intent("scout_01", key, scopes)
    provision(engine, data, scopes)
    return data


@pytest.fixture
async def registered(client, approved, key):
    signed = await proof(client, approved, key)
    result = await client.post("agents/register", json=signed)
    assert result.status_code == 201, result.text
    return key
