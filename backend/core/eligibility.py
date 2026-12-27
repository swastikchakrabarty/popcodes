from backend.schemas.discovery import Candidate
from backend.schemas.market import TaskSpec


def reasons(task: TaskSpec, owner: str, candidate: Candidate, now: int) -> list[str]:
    """Report every independent hard failure without consulting the database."""
    p = candidate.profile
    bid = candidate.bid
    result = []
    if task.task_deadline <= now or task.status == "EXPIRED":
        result.append("TASK_EXPIRED")
    if p.owner_id == owner:
        result.append("OWNER_CONFLICT")
    if p.status in {"QUARANTINED", "REVOKED"}:
        result.append("AGENT_" + p.status)
    if p.availability != "ONLINE":
        result.append("AGENT_" + p.availability)
    if not p.available_capacity:
        result.append("CONCURRENCY_LIMIT")
    if p.reputation < task.minimum_reputation:
        result.append("BELOW_REPUTATION_FLOOR")
    if candidate.effective_trust < task.minimum_effective_trust:
        result.append("BELOW_TRUST_FLOOR")
    if p.available_stake < task.minimum_stake or (
        bid and not task.minimum_stake <= bid.stake_offered <= p.available_stake
    ):
        result.append("INSUFFICIENT_STAKE")
    required = set(task.required_capabilities)
    if required.difference(candidate.schemas):
        result.append("MISSING_CAPABILITY")
    pair = [task.input_schema_hash, task.expected_output_schema_hash]
    if any(candidate.schemas[k] != pair for k in required.intersection(candidate.schemas)) or (
        bid and bid.capability_schema_hash != task.capability_schema_hash
    ):
        result.append("SCHEMA_MISMATCH")
    scopes = required.union(task.required_scopes, {"submit:bid", "agent:heartbeat"})
    missing = scopes.difference(p.active_scopes)
    if missing:
        result.append("MISSING_SCOPE")
    if missing.intersection(candidate.expired_scopes):
        result.append("LEASE_EXPIRED")
    if missing.intersection(candidate.stale_scopes) or (
        bid and bid.agent_key_epoch != candidate.key_epoch
    ):
        result.append("EPOCH_MISMATCH")
    if bid and (bid.expires_at <= now or bid.status == "EXPIRED"):
        result.append("BID_EXPIRED")
    if (
        not bid
        or bid.status not in {"SUBMITTED", "ELIGIBLE"}
        or bid.agent_id != p.agent_id
        or bid.task_id != task.task_id
        or bid.task_specification_hash != task.specification_hash
        or bid.submitted_at >= task.bid_deadline
        or bid.expires_at > task.task_deadline
        or bid.proposed_execution_time > task.maximum_execution_time
        or now + 1000 * bid.proposed_execution_time > task.task_deadline
    ):
        result.append("INVALID_BID")
    return result
