"""Deterministic contract risk policy evaluation and verifier verdict generation."""

import re

from backend.core.canonical import digest
from backend.core.offsets import verify_claims
from backend.schemas.audit import ClaimSet, ClauseCategory, PolicyFlag, Verdict

_CAPPED_RE = re.compile(
    r"\b(?:liability\s+(?:is|shall\s+be)\s+capped\s+at|aggregate\s+liability\s+shall\s+not\s+exceed|"
    r"maximum\s+aggregate\s+liability)\b",
    re.IGNORECASE,
)
_UNCAPPED_RE = re.compile(
    r"\b(?:unlimited\s+liability|uncapped\s+liability|without\s+(?:any\s+)?(?:cap|limit)\s+on\s+liability|"
    r"liability\s+shall\s+not\s+be\s+limited|indemnif\w*[^.]{0,80}\bwithout\s+limit)\b",
    re.IGNORECASE,
)
_UNILATERAL_IP_RE = re.compile(
    r"\b(?:unilateral\s+assignment|sole\s+and\s+exclusive\s+property|"
    r"irrevocably\s+assigns?\s+all\s+(?:intellectual\s+property|rights,\s*title,\s*and\s*interest)|"
    r"including\s+all\s+background\s+ip)\b",
    re.IGNORECASE,
)
_MISSING_CURE_RE = re.compile(
    r"\b(?:terminate\s+immediately\s+without\s+(?:prior\s+)?notice|"
    r"without\s+(?:any\s+|a\s+)?(?:cure\s+period|opportunity\s+to\s+cure)|"
    r"no\s+cure\s+period)\b",
    re.IGNORECASE,
)


def detect_policy_flags(quote: str, category: ClauseCategory) -> list[PolicyFlag]:
    """Identify deterministic risk flags on verified clause quotes."""
    # The signed extractor's category is an untrusted label; it must not hide
    # a known risk phrase in otherwise valid source evidence.
    del category
    flags: list[PolicyFlag] = []
    if _UNCAPPED_RE.search(quote) and not _CAPPED_RE.search(quote):
        flags.append("UNCAPPED_LIABILITY")
    if _UNILATERAL_IP_RE.search(quote):
        flags.append("UNILATERAL_IP_ASSIGNMENT")
    if _MISSING_CURE_RE.search(quote):
        flags.append("MISSING_CURE_PERIOD")
    return sorted(flags)


def missing_source_policy_flags(text: str, verdicts: list[Verdict]) -> list[PolicyFlag]:
    """Known lexical risks in the original source must not disappear through omission.

    These are deterministic rules over source sentences, not a claim to legal
    semantic completeness. Unknown or ambiguous legal risks remain out of scope.
    """
    expected: set[PolicyFlag] = set()
    for fragment in re.split(r"[\r\n.!?]+", text):
        expected.update(detect_policy_flags(fragment, "OBLIGATION"))
    present = {flag for v in verdicts if v.status == "PASS" for flag in v.policy_flags}
    return sorted(expected - present)


def evaluate_claim_set(
    text: str, expected_source_sha256: str, claim_set: ClaimSet
) -> tuple[list[Verdict], bool]:
    """Check source integrity, spans, and deterministic policies for every claim."""
    span_checks = verify_claims(text, expected_source_sha256, claim_set.claims)
    verdicts: list[Verdict] = []
    set_source_ok = claim_set.source_sha256 == expected_source_sha256
    for claim in claim_set.claims:
        offset_ok, source_ok, reasons = span_checks[claim.claim_id]
        if not set_source_ok and "SOURCE_HASH_MISMATCH" not in reasons:
            source_ok = False
            reasons = ["SOURCE_HASH_MISMATCH", *reasons]
        if not source_ok:
            verdicts.append(
                Verdict(
                    claim_id=claim.claim_id,
                    status="FAIL",
                    offset_verified=offset_ok,
                    source_verified=False,
                    policy_flags=[],
                    reasons=reasons,
                )
            )
        elif reasons:
            verdicts.append(
                Verdict(
                    claim_id=claim.claim_id,
                    status="CHALLENGED",
                    offset_verified=offset_ok,
                    source_verified=True,
                    policy_flags=[],
                    reasons=reasons,
                )
            )
        else:
            verdicts.append(
                Verdict(
                    claim_id=claim.claim_id,
                    status="PASS",
                    offset_verified=True,
                    source_verified=True,
                    policy_flags=detect_policy_flags(claim.quote, claim.category),
                    reasons=[],
                )
            )
    has_contradiction = (
        not set_source_ok
        or not verdicts
        or any(v.status != "PASS" for v in verdicts)
        or bool(missing_source_policy_flags(text, verdicts))
    )
    return verdicts, has_contradiction


def claim_set_digest(claim_set: ClaimSet) -> str:
    return digest(claim_set.model_dump())
