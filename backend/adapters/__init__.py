from typing import Protocol

from backend.schemas.audit import ClaimSet, RiskMemo, ScenarioMode, VerdictSet


class AdapterError(Exception):
    """Fail-closed adapter failure with static error code."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class AuditModelAdapter(Protocol):
    name: str

    def extract_claims(
        self,
        task_id: str,
        agent_id: str,
        attempt: int,
        contract_text: str,
        *,
        scenario: ScenarioMode = "auto",
    ) -> ClaimSet: ...

    def verify_claims(
        self,
        task_id: str,
        agent_id: str,
        attempt: int,
        contract_text: str,
        claim_set: ClaimSet,
    ) -> VerdictSet: ...

    def synthesize_memo(
        self,
        task_id: str,
        agent_id: str,
        contract_text: str,
        claim_set: ClaimSet,
        verdict_set: VerdictSet,
        receipt_references: list[str],
    ) -> RiskMemo: ...
