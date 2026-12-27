from typing import Literal

from pydantic import Field

from backend.schemas.agents import Hash, Identifier, Positive, Signature, Strict
from backend.schemas.market import BasisPoints, Lifecycle, Stake

OperatorProtocol = Literal["aegismesh.operator.v1"]
OperatorAction = Literal[
    "kill_agent",
    "freeze_network",
    "unfreeze_network",
    "recompute_trust",
    "slash_agent",
]
SlashSeverity = Literal["MINOR", "MAJOR", "CRITICAL"]


class OperatorBody(Strict):
    protocol: OperatorProtocol
    operator_id: Identifier
    nonce: Positive
    timestamp_ms: Positive
    action: OperatorAction
    target_id: Identifier
    payload_hash: Hash


class SignedOperator[T: Strict](Strict):
    body: OperatorBody
    payload: T
    signature: Signature


class KillAgentPayload(Strict):
    reason: str = Field(min_length=1, max_length=240, pattern=r"\S")


class FreezePayload(Strict):
    reason: str = Field(min_length=1, max_length=240, pattern=r"\S")


class RecomputeTrustPayload(Strict):
    seed_agents: list[Identifier] = Field(default_factory=list, max_length=64)
    reason: str = Field(default="scheduled_recompute", min_length=1, max_length=240, pattern=r"\S")


class SlashPayload(Strict):
    severity: SlashSeverity
    amount: Stake | None = None
    task_id: Identifier | None = None
    reason: str = Field(min_length=1, max_length=240, pattern=r"\S")


class ReviewSubmission(Strict):
    task_id: Identifier
    subject_id: Identifier
    receipt_id: Identifier | None = None
    rating_bp: BasisPoints


class ReviewEdgeView(Strict):
    edge_id: Identifier
    task_id: Identifier
    reviewer_id: Identifier
    subject_id: Identifier
    receipt_id: Identifier | None
    rating_bp: BasisPoints
    effective_weight_bp: BasisPoints
    verified: bool
    self_cluster_penalized: bool
    rejection_reason: str | None
    ledger_sequence: int
    created_at: int


class TrustAgentView(Strict):
    agent_id: Identifier
    owner_id: Identifier
    status: Lifecycle
    reputation: float
    effective_trust_bp: BasisPoints
    stake_total: int
    stake_locked: int
    available_stake: int
    defect_count: int
    key_epoch: int
    verified_edge_count: int
    rejected_edge_count: int
    self_cluster_penalized: bool


class ReputationHistoryView(Strict):
    history_id: Identifier
    run_id: Identifier
    agent_id: Identifier
    previous_reputation: float
    new_reputation: float
    score_bp: BasisPoints
    verified_edge_count: int
    rejected_edge_count: int
    self_cluster_penalized: bool
    reason: str
    ledger_sequence: int
    recorded_at: int


class TrustRecomputeView(Strict):
    run_id: Identifier
    alpha_bp: BasisPoints
    iterations: int
    converged: bool
    verified_edge_count: int
    rejected_edge_count: int
    unverified_pair_count: int
    self_cluster_penalty_count: int
    scores: dict[str, BasisPoints]
    ledger_sequence: int
    recorded_at: int


class SlashResultView(Strict):
    slash_id: Identifier
    agent_id: Identifier
    task_id: Identifier | None
    severity: SlashSeverity
    amount: int
    released_locked_amount: int
    stake_total: int
    stake_locked: int
    previous_status: Lifecycle
    new_status: Lifecycle
    defect_count: int
    key_epoch: int
    reason: str
    ledger_sequence: int
    created_at: int


class SlashEventView(Strict):
    slash_id: Identifier
    agent_id: Identifier
    task_id: Identifier | None
    severity: SlashSeverity
    amount: int
    released_locked_amount: int
    previous_status: Lifecycle
    new_status: Lifecycle
    defect_count: int
    reason: str
    operator_id: Identifier
    ledger_sequence: int
    created_at: int


class KillResultView(Strict):
    agent_id: Identifier
    status: Lifecycle
    key_epoch: int
    revoked_leases: int
    cancelled_bids: int
    released_assignments: int
    ledger_sequence: int
    killed_at: int


class NetworkStatusView(Strict):
    frozen: bool
    reason: str | None
    updated_by: str | None
    updated_at: int


class TaskReplayView(Strict):
    task_id: Identifier
    chain_valid: bool
    verified_event_count: int
    network_frozen: bool
    task_status: str | None
    status_timeline: list[str]
    event_types: list[str]
    discovery_replays_valid: bool
    receipt_verifications_valid: bool
    receipt_ids: list[str]
    agent_reputations: dict[str, BasisPoints]
    replay_hash: Hash
