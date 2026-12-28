"""Pure typed DAG planning, bounded contradiction retry, and memo synthesis rules."""

from backend.schemas.audit import ClaimSet, PolicyFlag, RiskMemo, StageName, VerdictSet

DAG_ORDER: tuple[StageName, ...] = ("SCOUT", "VERIFIER", "SYNTHESIZER")
MAX_CONTRADICTION_RETRIES = 1


def should_retry(attempt: int, verdict_set: VerdictSet) -> bool:
    """Permit at most one bounded contradiction retry on attempt 1."""
    return attempt <= MAX_CONTRADICTION_RETRIES and verdict_set.has_contradiction


def select_attempt_worker(
    attempt: int, primary_agent_id: str, backup_agent_id: str | None
) -> tuple[str, bool]:
    """Escalate attempt 2 to an eligible distinct backup agent when available."""
    if attempt > 1 and backup_agent_id and backup_agent_id != primary_agent_id:
        return backup_agent_id, True
    return primary_agent_id, False


def synthesize_memo(
    task_id: str,
    agent_id: str,
    source_sha256: str,
    claim_set: ClaimSet,
    verdict_set: VerdictSet,
    receipt_references: list[str],
) -> RiskMemo:
    """Construct a RiskMemo from verified PASS claims only, or INSUFFICIENT_EVIDENCE."""
    verdict_map = {v.claim_id: v for v in verdict_set.verdicts}
    verified_claims = []
    omitted_claim_ids = []
    flags: set[PolicyFlag] = set()
    for claim in claim_set.claims:
        verdict = verdict_map.get(claim.claim_id)
        if (
            verdict is not None
            and verdict.status == "PASS"
            and verdict.offset_verified
            and verdict.source_verified
        ):
            # A verbatim quote and rule flags are verifiable, but a Scout's
            # free-text interpretation is not. Keep it in the raw audit artifact,
            # never present it as a verified assertion in the final memo.
            category = (
                "INDEMNITY"
                if "UNCAPPED_LIABILITY" in verdict.policy_flags
                else "TERMINATION"
                if "MISSING_CURE_PERIOD" in verdict.policy_flags
                else "OBLIGATION"
            )
            verified_claims.append(
                claim.model_copy(
                    update={
                        "category": category,
                        "summary": "Verified verbatim source excerpt; interpretation is not asserted.",
                    }
                )
            )
            flags.update(verdict.policy_flags)
        else:
            omitted_claim_ids.append(claim.claim_id)

    sorted_flags = sorted(flags)
    if not verified_claims or verdict_set.missing_policy_flags:
        missing = verdict_set.missing_policy_flags
        omitted_claim_ids = (
            [claim.claim_id for claim in claim_set.claims] if missing else omitted_claim_ids
        )
        return RiskMemo(
            memo_status="INSUFFICIENT_EVIDENCE",
            task_id=task_id,
            agent_id=agent_id,
            source_sha256=source_sha256,
            verified_claims=[],
            omitted_claim_ids=omitted_claim_ids,
            policy_flags=[],
            receipt_references=receipt_references,
            summary=(
                (
                    "INSUFFICIENT_EVIDENCE: Some known source risk flags were omitted: "
                    + ", ".join(missing)
                )
                if missing
                else (
                    "INSUFFICIENT_EVIDENCE: Zero claims passed span and policy verification; "
                    f"omitted {len(omitted_claim_ids)} unverified claim(s)."
                )
            ),
        )

    flag_text = ", ".join(sorted_flags) if sorted_flags else "NONE"
    return RiskMemo(
        memo_status="COMPLETE",
        task_id=task_id,
        agent_id=agent_id,
        source_sha256=source_sha256,
        verified_claims=verified_claims,
        omitted_claim_ids=omitted_claim_ids,
        policy_flags=sorted_flags,
        receipt_references=receipt_references,
        summary=(
            f"Verified {len(verified_claims)} claim(s) backed by {len(receipt_references)} "
            f"signed receipt(s); omitted {len(omitted_claim_ids)} claim(s); risk flags: {flag_text}."
        ),
    )
