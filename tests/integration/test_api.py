import asyncio

import pytest
from uvicorn import Config
from uvicorn.protocols.http.h11_impl import H11Protocol
from uvicorn.server import ServerState

from backend.core.crypto import generate_key
from scripts.demo_phase1 import action, intent, proof, provision


async def test_health_docs_and_request_ids(client):
    root = await client.get("http://offline/")
    assert root.status_code == 200
    assert root.json()["service"] == "AegisMesh"
    assert root.json()["control_room"] == "http://127.0.0.1:3000"
    first = await client.get("health")
    second = await client.get("http://offline/health")
    assert first.json() == second.json() == {"status": "ok", "service": "AegisMesh"}
    assert first.headers["x-request-id"] != second.headers["x-request-id"]
    docs = await client.get("http://offline/docs")
    assert docs.status_code == 200 and "/openapi.json" in docs.text
    schema = (await client.get("http://offline/openapi.json")).json()
    assert len(schema["paths"]) == 50
    assert "/api/v1/tasks/{task_id}/team" in schema["paths"]
    assert "/api/v1/actions" in schema["paths"]
    assert "/api/v1/tasks/{task_id}/execute" in schema["paths"]
    assert "/api/v1/executions/{execution_id}/artifacts" in schema["paths"]
    assert "/api/v1/governance/freeze-network" in schema["paths"]
    assert "/api/v1/governance/reviews" in schema["paths"]
    assert "/api/v1/governance/slashes" in schema["paths"]
    assert "/api/v1/ledger/stream" in schema["paths"]
    assert "/api/v1/trace/{task_id}/replay" in schema["paths"]


@pytest.mark.parametrize(
    "url", ["agents/ghost", "agents/ghost/leases", "agents/ghost/capabilities", "missing"]
)
async def test_errors(client, url):
    response = await client.get(url)
    assert response.status_code == 404
    assert response.json()["request_id"] == response.headers["x-request-id"]
    assert set(response.json()["error"]) == {"code", "message"}


@pytest.mark.parametrize(
    ("change", "value"),
    [
        ("nonce", True),
        ("nonce", "1"),
        ("nonce", 0),
        ("protocol", "v2"),
        ("admin", True),
        ("scope", None),
    ],
)
async def test_strict_schema(client, key, change, value):
    data = action(key)
    if value is None:
        del data["body"][change]
    else:
        data["body"][change] = value
    response = await client.post("actions", json=data)
    assert response.status_code == 422 and response.json()["error"]["code"] == "invalid_schema"
    assert data["signature"] not in response.text


@pytest.mark.parametrize(
    "raw",
    [
        '{"a":1,"a":2}',
        '{"x":1.2}',
        '{"x":1.0}',
        '{"x":Infinity}',
        '{"x":NaN}',
        "not-json",
        '"\\ud800"',
    ],
)
async def test_json_boundaries(client, raw):
    response = await client.post(
        "actions", content=raw, headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 400 and response.json()["error"]["code"] == "invalid_json"


async def test_invalid_utf8_and_method_not_allowed(client):
    bad_utf8 = await client.post(
        "actions", content=b"\xff\xfe", headers={"Content-Type": "application/json"}
    )
    assert bad_utf8.status_code == 400 and bad_utf8.json()["error"]["code"] == "invalid_json"
    bad_method = await client.put("actions", json={})
    assert bad_method.status_code == 405 and bad_method.json()["error"]["code"] == "http_error"


async def test_content_limits(client):
    assert (await client.post("actions", content="{}")).status_code == 400
    assert (await client.post("actions", json={"a": "a" * 131072})).status_code == 413
    assert (await client.get("agents?limit=101")).status_code == 422
    assert (await client.get("ledger/events?offset=-1")).status_code == 422


async def test_registry_pagination(client, registered, engine):
    key = generate_key()
    data = intent("audit", key, ["read:brief"])
    provision(engine, data, ["read:brief"])
    signed = await proof(client, data, key)
    assert (await client.post("agents/register", json=signed)).status_code == 201
    first = (await client.get("agents?limit=1")).json()
    assert first["has_more"] and first["items"][0]["agent_id"] == "audit"
    second = (await client.get("agents?limit=1&offset=1")).json()
    assert not second["has_more"] and second["items"][0]["agent_id"] == "scout_01"


class MemoryTransport(asyncio.Transport):
    """Capture bytes produced by Uvicorn without requiring permission to listen on a port."""

    def __init__(self):
        super().__init__()
        self.output = bytearray()
        self.closed = asyncio.Event()

    def write(self, data):
        self.output.extend(data)

    def close(self):
        self.closed.set()

    def is_closing(self):
        return self.closed.is_set()

    def resume_reading(self):
        pass


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("/health", b"AegisMesh"),
        ("/docs", b"Swagger UI"),
        ("/openapi.json", b"/api/v1/actions"),
        ("/api/v1/agents/search", b'"items":[]'),
        ("/api/v1/tasks", b'"items":[]'),
    ],
)
async def test_uvicorn_http11(client, app, path, expected):
    transport = MemoryTransport()
    protocol = H11Protocol(Config(app, log_config=None, access_log=False), ServerState(), {})
    protocol.connection_made(transport)
    protocol.data_received(
        f"GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n".encode()
    )
    await asyncio.wait_for(transport.closed.wait(), timeout=5)
    await asyncio.gather(*protocol.tasks)
    protocol.connection_lost(None)
    assert transport.output.startswith(b"HTTP/1.1 200 OK")
    assert expected in transport.output
