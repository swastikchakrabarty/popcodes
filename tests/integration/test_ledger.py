from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from backend.core.canonical import digest
from backend.core.ledger import GENESIS, append, head, verify_chain
from backend.database.session import transaction
from scripts.demo_phase1 import action


def populate(engine):
    with transaction(engine, write=True) as session:
        for i in range(4):
            append(session, "TEST", digest(i), metadata={"index": i})


async def test_empty_chain(client):
    assert (await client.get("ledger/head")).json() == {"sequence_number": 0, "event_hash": GENESIS}
    assert (await client.get("ledger/verify")).json() == {
        "valid": True,
        "verified_count": 0,
        "first_invalid": None,
    }


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE events SET event_type='changed' WHERE sequence_number=1",
        "DELETE FROM events WHERE sequence_number=2",
        "INSERT OR REPLACE INTO events SELECT * FROM events WHERE sequence_number=1",
        "INSERT INTO events SELECT 8,event_type,NULL,NULL,previous_hash,payload_hash,"
        "'unique',metadata,timestamp FROM events WHERE sequence_number=1",
    ],
)
def test_append_only(engine, statement):
    populate(engine)
    with pytest.raises(IntegrityError), transaction(engine, write=True) as session:
        session.execute(text(statement))
    with transaction(engine) as session:
        assert verify_chain(session).valid and head(session).sequence_number == 4


@pytest.mark.parametrize(
    "change",
    [
        "UPDATE events SET event_type='changed'",
        "UPDATE events SET previous_hash='" + "a" * 64 + "'",
        "UPDATE events SET metadata='invalid'",
        "UPDATE events SET metadata='[1,2]'",
        "UPDATE events SET timestamp=timestamp+1",
        "UPDATE events SET actor_id='other'",
        "UPDATE events SET task_id='other'",
        "UPDATE events SET payload_hash='" + "0" * 64 + "'",
        "UPDATE events SET event_hash='" + "f" * 64 + "'",
        "DELETE FROM events",
    ],
)
async def test_first_invalid_link(engine, client, change):
    populate(engine)
    # Simulate damage by a privileged file owner in this disposable DB only.
    with transaction(engine, write=True) as session:
        session.execute(text("DROP TRIGGER events_no_update"))
        session.execute(text("DROP TRIGGER events_no_delete"))
        session.execute(text(change + " WHERE sequence_number=2"))
    assert (await client.get("ledger/verify")).json() == {
        "valid": False,
        "verified_count": 1,
        "first_invalid": 2,
    }


async def test_genesis_mismatch_detected_at_sequence_1(engine, client):
    populate(engine)
    with transaction(engine, write=True) as session:
        session.execute(text("DROP TRIGGER events_no_update"))
        session.execute(
            text("UPDATE events SET previous_hash='" + "0" * 64 + "' WHERE sequence_number=1")
        )
    assert (await client.get("ledger/verify")).json() == {
        "valid": False,
        "verified_count": 0,
        "first_invalid": 1,
    }


def test_concurrent_append(engine):
    def record(index):
        with transaction(engine, write=True) as session:
            return append(session, "TEST", digest(index)).sequence_number

    with ThreadPoolExecutor(max_workers=8) as pool:
        numbers = list(pool.map(record, range(32)))
    assert sorted(numbers) == list(range(1, 33))
    with transaction(engine) as session:
        result = verify_chain(session)
        assert result.valid and result.verified_count == 32


async def test_trace_paging_and_data_minimization(client, registered):
    for nonce, task in enumerate(["a", "b", "a"], 1):
        data = action(registered, nonce, task_id=task)
        response = await client.post("actions", json=data)
        assert response.status_code == 200
        head_result = (await client.get("ledger/head")).json()
        assert head_result["event_hash"] == response.json()["event_hash"]
    page = (await client.get("trace/a?limit=2")).json()
    assert page["has_more"] and [e["sequence_number"] for e in page["items"]] == [5, 6]
    end = (await client.get("trace/a?limit=2&offset=2")).json()
    assert not end["has_more"] and [e["sequence_number"] for e in end["items"]] == [9, 10]
    event = end["items"][-1]
    assert event["payload_hash"] == data["body"]["payload_hash"]
    assert event["metadata"]["body_hash"] == digest(data["body"])
    assert "synthetic-001" not in (await client.get("ledger/events")).text
    assert (await client.get("trace/unknown")).json()["items"] == []
