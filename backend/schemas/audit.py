from typing import Annotated, Any, Literal, Self

from pydantic import Field, model_validator

from backend.core.canonical import MAX_NUMBER
from backend.schemas.agents import Hash, Identifier, Positive, Strict
from backend.schemas.market import Signed

ClauseCategory = Literal["OBLIGATION", "INDEMNITY", "TERMINATION"]
VerdictStatus = Literal["PASS", "CHALLENGED", "FAIL"]
PolicyFlag = Literal["UNCAPPED_LIABILITY", "UNILATERAL_IP_ASSIGNMENT", "MISSING_CURE_PERIOD"]
MemoStatus = Literal["COMPLETE", "INSUFFICIENT_EVIDENCE"]
ExecutionStatus = Literal["IN_PROGRESS", "COMPLETED", "FAILED"]
StageName = Literal["SCOUT", "VERIFIER", "SYNTHESIZER"]
ArtifactKind = Literal["CLAIM_SET", "VERDICT_SET", "RISK_MEMO"]
AdapterKind = Literal["deterministic", "ollama"]
ScenarioMode = Literal[
    "auto",
    "clean",
    "shifted_offset",
    "contradiction_retry",
    "backup_failover",
    "insufficient_evidence",
]
OffsetIndex = Annotated[int, Field(ge=0, le=MAX_NUMBER)]


class Claim(Strict):
    claim_id: Identifier
    category: ClauseCategory
    summary: str = Field(min_length=1, max_length=500, pattern=r"\S")
    start_offset: OffsetIndex
    end_offset: Positive
    quote: str = Field(min_length=1, max_length=2000)
    source_sha256: Hash

    @model_validator(mode="after")
    def valid_range(self) -> Self:
        if self.end_offset <= self.start_offset:
            raise ValueError("end_offset must exceed start_offset")
        return self


class ClaimSet(Strict):
    task_id: Identifier
    agent_id: Identifier
    attempt: Positive
    source_sha256: Hash
    claims: list[Claim] = Field(max_length=64)

    @model_validator(mode="after")
    def unique_claim_ids(self) -> Self:
        ids = [c.claim_id for c in self.claims]
        if len(set(ids)) != len(ids):
            raise ValueError("Duplicate claim_id in ClaimSet")
        return self


class Verdict(Strict):
    claim_id: Identifier
    status: VerdictStatus
    offset_verified: bool
    source_verified: bool
    policy_flags: list[PolicyFlag] = Field(default_factory=list)
    reasons: list[str] = Field(default_factory=list)


class VerdictSet(Strict):
    task_id: Identifier
    agent_id: Identifier
    attempt: Positive
    source_sha256: Hash
    claim_set_hash: Hash
    verdicts: list[Verdict]
    has_contradiction: bool
    missing_policy_flags: list[PolicyFlag] = Field(default_factory=list)


class RiskMemo(Strict):
    memo_status: MemoStatus
    task_id: Identifier
    agent_id: Identifier
    source_sha256: Hash
    verified_claims: list[Claim]
    omitted_claim_ids: list[Identifier]
    policy_flags: list[PolicyFlag]
    receipt_references: list[Identifier]
    summary: str = Field(min_length=1, max_length=4000, pattern=r"\S")

    @model_validator(mode="after")
    def verify_memo_invariant(self) -> Self:
        if self.memo_status == "INSUFFICIENT_EVIDENCE":
            if self.verified_claims:
                raise ValueError("INSUFFICIENT_EVIDENCE memo cannot include verified claims")
            if "INSUFFICIENT_EVIDENCE" not in self.summary:
                raise ValueError("INSUFFICIENT_EVIDENCE summary must state insufficiency")
        elif not self.verified_claims:
            raise ValueError("COMPLETE memo requires at least one verified claim")
        return self


class TaskReceiptPayload(Strict):
    receipt_id: Identifier
    task_id: Identifier
    from_agent: Identifier
    to_agent: Identifier
    artifact_hash: Hash
    verifier_verdict_hash: Hash
    ledger_sequence: Positive

    @model_validator(mode="after")
    def distinct_participants(self) -> Self:
        if self.from_agent == self.to_agent:
            raise ValueError("Receipt handoff requires distinct agents")
        return self


class TaskReceiptView(TaskReceiptPayload):
    receipt_hash: Hash
    from_signature_reference: Hash | None = None
    verdict_signature_reference: Hash | None = None
    created_at: int


class SignedExecutionHandoffs(Strict):
    claim_attempt_1: Signed[ClaimSet]
    verdict_attempt_1: Signed[VerdictSet]
    claim_attempt_2: Signed[ClaimSet] | None = None
    verdict_attempt_2: Signed[VerdictSet] | None = None
    memo: Signed[RiskMemo]


class ExecuteRequest(Strict):
    specification_hash: Hash
    contract_text: str = Field(min_length=1, max_length=65536)
    verifier_agent_id: Identifier | None = None
    synthesizer_agent_id: Identifier | None = None
    backup_agent_id: Identifier | None = None
    adapter: AdapterKind = "deterministic"
    scenario: ScenarioMode = "auto"
    signed_handoffs: SignedExecutionHandoffs | None = None

    @model_validator(mode="after")
    def all_or_no_explicit_roles(self) -> Self:
        if (self.verifier_agent_id is None) != (self.synthesizer_agent_id is None):
            raise ValueError("Supply both explicit roles or omit both for autonomous discovery")
        return self


class TeamPlan(Strict):
    task_id: Identifier
    scout_agent_id: Identifier
    verifier_agent_id: Identifier
    synthesizer_agent_id: Identifier
    backup_agent_id: Identifier | None = None
    verifier_ranked: list[Identifier]
    synthesizer_ranked: list[Identifier]
    policy: str = (
        "aegismesh.team.v1: capability, permission, liveness, capacity, owner diversity, trust"
    )


class ExecutionStepView(Strict):
    step_id: Identifier
    execution_id: Identifier
    attempt: Positive
    stage: StageName
    agent_id: Identifier
    status: str
    ledger_sequence: Positive
    created_at: int


class ExecutionArtifactView(Strict):
    artifact_id: Identifier
    execution_id: Identifier
    step_id: Identifier
    artifact_type: ArtifactKind
    agent_id: Identifier
    artifact_hash: Hash
    signature_reference: Hash | None = None
    created_at: int


class ExecutionArtifactPayloadView(ExecutionArtifactView):
    payload: dict[str, Any]


class ExecutionView(Strict):
    execution_id: Identifier
    task_id: Identifier
    assignment_id: Identifier
    adapter_name: str
    status: ExecutionStatus
    primary_scout_id: Identifier
    final_scout_id: Identifier
    verifier_id: Identifier
    synthesizer_id: Identifier
    backup_escalated: bool
    retry_count: int
    source_sha256: Hash
    memo_status: MemoStatus | None = None
    failure_reason: str | None = None
    memo: RiskMemo | None = None
    steps: list[ExecutionStepView]
    artifacts: list[ExecutionArtifactView]
    receipts: list[TaskReceiptView]
    started_at: int
    completed_at: int | None = None
