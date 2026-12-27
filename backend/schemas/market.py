from typing import Annotated, Literal, Self

from pydantic import Field, model_validator

from backend.core.canonical import MAX_NUMBER, digest
from backend.core.permissions import GRANTABLE
from backend.schemas.agents import Hash, Identifier, Positive, Scope, Signature, Strict
from backend.schemas.envelopes import Body, Envelope

BasisPoints = Annotated[int, Field(ge=0, le=10000)]
Stake = Annotated[int, Field(ge=0, le=MAX_NUMBER)]
TaskType = Literal[
    "AUDIT_CONTRACT_CLAUSES",
    "EXTRACT_CLAIMS",
    "VERIFY_CLAIMS",
    "SYNTHESIZE_MEMO",
    "GENERIC_STRUCTURED_TASK",
]
TaskState = Literal[
    "DRAFT",
    "OPEN",
    "BIDDING",
    "ASSIGNED",
    "IN_PROGRESS",
    "COMPLETED",
    "FAILED",
    "CANCELLED",
    "EXPIRED",
]
BidState = Literal[
    "SUBMITTED", "ELIGIBLE", "REJECTED", "SELECTED", "WITHDRAWN", "EXPIRED", "CANCELLED"
]
Presence = Literal["ONLINE", "BUSY", "OFFLINE", "DRAINING"]
Lifecycle = Literal["ACTIVE", "PROBATION", "QUARANTINED", "REVOKED"]


class Signed[T: Strict](Strict):
    body: Body
    payload: T
    signature: Signature

    def wire(self) -> Envelope:
        return Envelope.model_validate(self.model_dump(exclude_unset=True))


class Empty(Strict):
    """An empty, signed JSON object."""


class Terms(Strict):
    task_type: TaskType
    title: str = Field(min_length=1, max_length=160, pattern=r"\S")
    description: str = Field(max_length=2000)
    required_capabilities: list[Scope] = Field(min_length=1, max_length=16)
    required_scopes: list[Scope] = Field(min_length=1, max_length=16)
    input_schema_hash: Hash
    expected_output_schema_hash: Hash
    minimum_reputation: BasisPoints = 0
    minimum_effective_trust: BasisPoints = 0
    minimum_stake: Stake = 0
    maximum_execution_time: int = Field(ge=1, le=86400, description="Seconds")
    bid_deadline: Positive
    task_deadline: Positive
    priority: int = Field(default=0, ge=0, le=100)
    maximum_candidates: int = Field(default=10, ge=1, le=100)

    @model_validator(mode="after")
    def validate_terms(self) -> Self:
        for items in (self.required_capabilities, self.required_scopes):
            if len(set(items)) != len(items) or not set(items) <= GRANTABLE:
                raise ValueError("Unknown or duplicate requirement")
        if self.bid_deadline >= self.task_deadline:
            raise ValueError("Bidding must close before execution deadline")
        return self

    def schema_digest(self) -> str:
        return digest([self.input_schema_hash, self.expected_output_schema_hash])


class TaskSpec(Terms):
    task_id: Identifier
    creator_agent_id: Identifier
    status: TaskState
    created_at: int
    updated_at: int
    specification_hash: Hash
    capability_schema_hash: Hash


class Reference(Strict):
    specification_hash: Hash


class Offer(Strict):
    task_specification_hash: Hash
    proposed_execution_time: Positive
    stake_offered: Stake
    capability_schema_hash: Hash
    expires_at: Positive


class BidView(Offer):
    bid_id: Identifier
    task_id: Identifier
    agent_id: Identifier
    agent_key_epoch: Positive
    submitted_at: Positive
    status: BidState
    signature_reference: Hash


class Withdraw(Strict):
    bid_id: Identifier


class Acceptance(Reference):
    discovery_id: Identifier
    decision_hash: Hash
    bid_id: Identifier
    signature_reference: Hash
    selected_agent: Identifier
    stake_offered: Stake


class Contract(Strict):
    offer: Signed[Offer]
    acceptance: Signed[Acceptance]


class AssignmentView(Strict):
    assignment_id: Identifier
    task_id: Identifier
    agent_id: Identifier
    bid_id: Identifier
    discovery_id: Identifier
    contract: Contract
    contract_hash: Hash
    assigned_at: int
    released_at: int | None


class Change(Strict):
    status: TaskState
    sequence: int
    actor_id: str | None
    changed_at: int


class Workload(Strict):
    agent_id: str
    availability: Presence
    last_heartbeat: int | None
    maximum_concurrency: int
    active_tasks: list[str]
    workload: int
    available_capacity: int
    heartbeat_interval_seconds: int
    offline_seconds: int


class Listing(Workload):
    owner_id: str
    status: Lifecycle
    reputation: BasisPoints
    available_stake: int
    capabilities: list[str]
    active_scopes: list[str]
