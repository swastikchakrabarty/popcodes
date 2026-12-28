"""Deterministic offline contract auditing adapter."""

import re

from backend.core.canonical import digest
from backend.core.dag import synthesize_memo as build_memo
from backend.core.offsets import source_digest
from backend.core.policy import evaluate_claim_set, missing_source_policy_flags
from backend.schemas.audit import (
    Claim,
    ClaimSet,
    ClauseCategory,
    RiskMemo,
    ScenarioMode,
    VerdictSet,
)

_SENTENCE_RE = re.compile(r"[^\r\n.!?]+(?:[.!?])?")
_RULES: tuple[tuple[ClauseCategory, re.Pattern[str], str], ...] = (
    (
        "INDEMNITY",
        re.compile(r"\b(?:indemnif|liability|hold\s+harmless|damages)\b", re.IGNORECASE),
        "Extracted indemnity or liability obligation",
    ),
    (
        "TERMINATION",
        re.compile(r"\b(?:terminat|cure\s+period|without\s+notice)\b", re.IGNORECASE),
        "Extracted termination trigger and notice clause",
    ),
    (
        "OBLIGATION",
        re.compile(
            r"\b(?:shall|must|agrees\s+to|assigns?|intellectual\s+property)\b", re.IGNORECASE
        ),
        "Extracted contractual obligation or rights clause",
    ),
)


def _scan_clauses(contract_text: str, sha: str) -> list[Claim]:
    claims: list[Claim] = []
    for match in _SENTENCE_RE.finditer(contract_text):
        raw = match.group(0)
        leading = len(raw) - len(raw.lstrip())
        trailing = len(raw) - len(raw.rstrip())
        start = match.start() + leading
        end = match.end() - trailing
        if end <= start:
            continue
        quote = contract_text[start:end]
        for category, pattern, summary in _RULES:
            if pattern.search(quote):
                claims.append(
                    Claim(
                        claim_id=f"claim_{len(claims) + 1:02d}",
                        category=category,
                        summary=summary,
                        start_offset=start,
                        end_offset=end,
                        quote=quote,
                        source_sha256=sha,
                    )
                )
                break
    return claims


class DeterministicAdapter:
    name = "deterministic"

    def extract_claims(
        self,
        task_id: str,
        agent_id: str,
        attempt: int,
        contract_text: str,
        *,
        scenario: ScenarioMode = "auto",
    ) -> ClaimSet:
        sha = source_digest(contract_text)
        claims = _scan_clauses(contract_text, sha)

        if scenario == "insufficient_evidence":
            # Emit a fabricated quote that cannot match contract_text on any attempt.
            claims = [
                Claim(
                    claim_id="claim_01",
                    category="OBLIGATION",
                    summary="Fabricated unverified obligation",
                    start_offset=0,
                    end_offset=min(len(contract_text), 12),
                    quote="UNVERIFIABLE_FABRICATED_QUOTE",
                    source_sha256=sha,
                )
            ]
        elif scenario == "shifted_offset" and claims:
            first = claims[0]
            shifted_end = min(len(contract_text), first.end_offset)
            shifted_start = min(first.start_offset + 2, max(0, shifted_end - 1))
            claims[0] = Claim(
                claim_id=first.claim_id,
                category=first.category,
                summary=first.summary,
                start_offset=shifted_start,
                end_offset=shifted_end,
                quote=first.quote,
                source_sha256=sha,
            )
        elif scenario in {"contradiction_retry", "backup_failover"} and attempt == 1:
            if claims:
                first = claims[0]
                claims = [
                    *claims,
                    Claim(
                        claim_id=f"claim_{len(claims) + 1:02d}",
                        category=first.category,
                        summary="Challenged overlapping span on attempt 1",
                        start_offset=first.start_offset,
                        end_offset=first.end_offset,
                        quote=first.quote + " [TAMPERED]",
                        source_sha256=sha,
                    ),
                ]
            else:
                claims = [
                    Claim(
                        claim_id="claim_01",
                        category="OBLIGATION",
                        summary="Challenged synthetic span",
                        start_offset=0,
                        end_offset=min(len(contract_text), 10),
                        quote="UNMATCHED",
                        source_sha256=sha,
                    )
                ]

        return ClaimSet(
            task_id=task_id,
            agent_id=agent_id,
            attempt=attempt,
            source_sha256=sha,
            claims=claims,
        )

    def verify_claims(
        self,
        task_id: str,
        agent_id: str,
        attempt: int,
        contract_text: str,
        claim_set: ClaimSet,
    ) -> VerdictSet:
        sha = source_digest(contract_text)
        verdicts, has_contradiction = evaluate_claim_set(contract_text, sha, claim_set)
        return VerdictSet(
            task_id=task_id,
            agent_id=agent_id,
            attempt=attempt,
            source_sha256=sha,
            claim_set_hash=digest(claim_set.model_dump()),
            verdicts=verdicts,
            has_contradiction=has_contradiction,
            missing_policy_flags=missing_source_policy_flags(contract_text, verdicts),
        )

    def synthesize_memo(
        self,
        task_id: str,
        agent_id: str,
        contract_text: str,
        claim_set: ClaimSet,
        verdict_set: VerdictSet,
        receipt_references: list[str],
    ) -> RiskMemo:
        return build_memo(
            task_id=task_id,
            agent_id=agent_id,
            source_sha256=source_digest(contract_text),
            claim_set=claim_set,
            verdict_set=verdict_set,
            receipt_references=receipt_references,
        )
