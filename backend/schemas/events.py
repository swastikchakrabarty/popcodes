from backend.schemas.agents import Hash, Strict


class Head(Strict):
    sequence_number: int
    event_hash: Hash


class EventView(Head):
    event_type: str
    actor_id: str | None
    task_id: str | None
    previous_hash: Hash
    payload_hash: Hash
    metadata: dict[str, str | int]
    timestamp: int


class Verification(Strict):
    valid: bool
    verified_count: int
    first_invalid: int | None = None
