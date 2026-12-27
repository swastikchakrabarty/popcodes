"""Pure UTF-8 character offset and source-digest verification for contract claims."""

from backend.core.canonical import sha256
from backend.schemas.audit import Claim


def source_digest(text: str) -> str:
    """Compute exact SHA-256 over UTF-8 bytes without line-ending or Unicode normalization."""
    return sha256(text.encode("utf-8"))


def validate_span(text: str, start_offset: int, end_offset: int, quote: str) -> list[str]:
    """Validate 0 <= start < end <= len(text) and exact verbatim slice equality."""
    if start_offset < 0 or end_offset <= start_offset:
        return ["INVALID_OFFSET_RANGE"]
    if end_offset > len(text):
        return ["OFFSET_OUT_OF_BOUNDS"]
    if text[start_offset:end_offset] != quote:
        return ["QUOTE_MISMATCH"]
    return []


def verify_claims(
    text: str, expected_source_sha256: str, claims: list[Claim]
) -> dict[str, tuple[bool, bool, list[str]]]:
    """Verify source hashes, exact character spans, and overlap/duplication across claims."""
    results: dict[str, tuple[bool, bool, list[str]]] = {}
    accepted_spans: list[tuple[int, int]] = []
    for claim in claims:
        source_ok = claim.source_sha256 == expected_source_sha256
        span_errors = validate_span(text, claim.start_offset, claim.end_offset, claim.quote)
        reasons: list[str] = []
        if not source_ok:
            reasons.append("SOURCE_HASH_MISMATCH")
        reasons.extend(span_errors)
        if not span_errors:
            overlaps = any(
                claim.start_offset < prev_end and prev_start < claim.end_offset
                for prev_start, prev_end in accepted_spans
            )
            if overlaps:
                reasons.append("OVERLAPPING_CLAIM")
            else:
                accepted_spans.append((claim.start_offset, claim.end_offset))
        results[claim.claim_id] = (len(span_errors) == 0, source_ok, reasons)
    return results
