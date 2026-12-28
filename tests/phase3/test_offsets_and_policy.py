import pytest
from pydantic import ValidationError

from backend.core.canonical import digest
from backend.core.dag import select_attempt_worker, should_retry, synthesize_memo
from backend.core.offsets import source_digest, validate_span, verify_claims
from backend.core.policy import claim_set_digest, detect_policy_flags, evaluate_claim_set
from backend.schemas.audit import Claim, ClaimSet, RiskMemo, TaskReceiptPayload, Verdict, VerdictSet


def test_utf8_and_crlf_offsets_and_bounds():
    text = "Clause \u00a71: Fee is \u20ac500.\r\nClause 2: Party \u2014 shall indemnify."
    start = text.index("Clause \u00a71")
    end = start + len("Clause \u00a71: Fee is \u20ac500.")
    assert validate_span(text, start, end, "Clause \u00a71: Fee is \u20ac500.") == []
    # CRLF vs LF mismatch changes exact byte digest and slice boundaries.
    lf_text = text.replace("\r\n", "\n")
    assert source_digest(text) != source_digest(lf_text)
    assert validate_span(text, -1, 5, text[:5]) == ["INVALID_OFFSET_RANGE"]
    assert validate_span(text, 5, 5, "") == ["INVALID_OFFSET_RANGE"]
    assert validate_span(text, 0, len(text) + 1, text) == ["OFFSET_OUT_OF_BOUNDS"]
    assert validate_span(text, start + 1, end, "Clause \u00a71: Fee is \u20ac500.") == [
        "QUOTE_MISMATCH"
    ]


def test_overlapping_and_duplicate_claims_flagged():
    text = "Supplier shall deliver records within 5 days."
    sha = source_digest(text)
    c1 = Claim(
        claim_id="c1",
        category="OBLIGATION",
        summary="Delivery clause",
        start_offset=0,
        end_offset=len(text),
        quote=text,
        source_sha256=sha,
    )
    c2 = Claim(
        claim_id="c2",
        category="OBLIGATION",
        summary="Overlapping duplicate clause",
        start_offset=9,
        end_offset=len(text),
        quote=text[9:],
        source_sha256=sha,
    )
    checked = verify_claims(text, sha, [c1, c2])
    assert checked["c1"] == (True, True, [])
    assert checked["c2"] == (True, True, ["OVERLAPPING_CLAIM"])


@pytest.mark.parametrize(
    ("category", "quote", "expected"),
    [
        (
            "INDEMNITY",
            "Supplier assumes unlimited liability for any breach.",
            ["UNCAPPED_LIABILITY"],
        ),
        (
            "INDEMNITY",
            "Supplier aggregate liability is capped at $100,000.",
            [],
        ),
        (
            "OBLIGATION",
            "Contractor irrevocably assigns all intellectual property including all background IP.",
            ["UNILATERAL_IP_ASSIGNMENT"],
        ),
        (
            "TERMINATION",
            "Client may terminate immediately without notice or cure period.",
            ["MISSING_CURE_PERIOD"],
        ),
    ],
)
def test_deterministic_policy_rules(category, quote, expected):
    assert detect_policy_flags(quote, category) == expected


def test_bounded_retry_and_memo_filters_challenged_claims():
    text = "Party shall pay invoices. Party may terminate immediately without notice."
    sha = source_digest(text)
    valid_quote = "Party shall pay invoices."
    c_pass = Claim(
        claim_id="c1",
        category="OBLIGATION",
        summary="Payment obligation",
        start_offset=0,
        end_offset=len(valid_quote),
        quote=valid_quote,
        source_sha256=sha,
    )
    c_bad = Claim(
        claim_id="c2",
        category="TERMINATION",
        summary="Bad offset claim",
        start_offset=5,
        end_offset=10,
        quote="WRONG",
        source_sha256=sha,
    )
    cset = ClaimSet(
        task_id="t1", agent_id="scout_01", attempt=1, source_sha256=sha, claims=[c_pass, c_bad]
    )
    verdicts, has_contradiction = evaluate_claim_set(text, sha, cset)
    assert has_contradiction is True
    assert verdicts[0].status == "PASS" and verdicts[1].status == "CHALLENGED"
    vset1 = VerdictSet(
        task_id="t1",
        agent_id="verifier_01",
        attempt=1,
        source_sha256=sha,
        claim_set_hash=digest(cset.model_dump()),
        verdicts=verdicts,
        has_contradiction=True,
    )
    assert should_retry(1, vset1) is True
    assert should_retry(2, vset1) is False
    assert select_attempt_worker(1, "scout_01", "backup_scout") == ("scout_01", False)
    assert select_attempt_worker(2, "scout_01", "backup_scout") == ("backup_scout", True)

    memo = synthesize_memo("t1", "synthesizer_01", sha, cset, vset1, ["rcpt_01"])
    assert memo.memo_status == "COMPLETE"
    assert [c.claim_id for c in memo.verified_claims] == ["c1"]
    assert memo.omitted_claim_ids == ["c2"]

    bad_only = ClaimSet(
        task_id="t1", agent_id="scout_01", attempt=2, source_sha256="0" * 64, claims=[c_pass]
    )
    fail_verdicts, fail_contra = evaluate_claim_set(text, sha, bad_only)
    assert fail_contra is True and fail_verdicts[0].status == "FAIL"
    vset2 = VerdictSet(
        task_id="t1",
        agent_id="verifier_01",
        attempt=2,
        source_sha256=sha,
        claim_set_hash=digest(bad_only.model_dump()),
        verdicts=[
            Verdict(
                claim_id="c1",
                status="FAIL",
                offset_verified=True,
                source_verified=False,
                reasons=["SOURCE_HASH_MISMATCH"],
            )
        ],
        has_contradiction=True,
    )
    refusal = synthesize_memo("t1", "synthesizer_01", sha, bad_only, vset2, ["rcpt_02"])
    assert refusal.memo_status == "INSUFFICIENT_EVIDENCE" and refusal.verified_claims == []
    assert claim_set_digest(bad_only) == digest(bad_only.model_dump())


def test_audit_schema_validators_and_source_mismatch():
    sha = source_digest("Hello world.")
    with pytest.raises(ValidationError):
        Claim(
            claim_id="c1",
            category="OBLIGATION",
            summary="Bad range",
            start_offset=5,
            end_offset=5,
            quote="world",
            source_sha256=sha,
        )
    valid = Claim(
        claim_id="c1",
        category="OBLIGATION",
        summary="Valid",
        start_offset=0,
        end_offset=5,
        quote="Hello",
        source_sha256=sha,
    )
    with pytest.raises(ValidationError):
        ClaimSet(task_id="t1", agent_id="s", attempt=1, source_sha256=sha, claims=[valid, valid])
    with pytest.raises(ValidationError):
        RiskMemo(
            memo_status="INSUFFICIENT_EVIDENCE",
            task_id="t1",
            agent_id="syn",
            source_sha256=sha,
            verified_claims=[valid],
            omitted_claim_ids=[],
            policy_flags=[],
            receipt_references=[],
            summary="INSUFFICIENT_EVIDENCE",
        )
    with pytest.raises(ValidationError):
        RiskMemo(
            memo_status="INSUFFICIENT_EVIDENCE",
            task_id="t1",
            agent_id="syn",
            source_sha256=sha,
            verified_claims=[],
            omitted_claim_ids=[],
            policy_flags=[],
            receipt_references=[],
            summary="No marker present",
        )
    with pytest.raises(ValidationError):
        RiskMemo(
            memo_status="COMPLETE",
            task_id="t1",
            agent_id="syn",
            source_sha256=sha,
            verified_claims=[],
            omitted_claim_ids=[],
            policy_flags=[],
            receipt_references=[],
            summary="Missing claims",
        )
    with pytest.raises(ValidationError):
        TaskReceiptPayload(
            receipt_id="r1",
            task_id="t1",
            from_agent="a1",
            to_agent="a1",
            artifact_hash=sha,
            verifier_verdict_hash=sha,
            ledger_sequence=1,
        )
    bad_source = Claim(
        claim_id="c2",
        category="OBLIGATION",
        summary="Mismatched hash",
        start_offset=0,
        end_offset=5,
        quote="Hello",
        source_sha256="0" * 64,
    )
    assert verify_claims("Hello world.", sha, [bad_source])["c2"] == (
        True,
        False,
        ["SOURCE_HASH_MISMATCH"],
    )


def test_wrong_category_cannot_hide_source_risk_or_publish_freeform_summary():
    quote = "Supplier assumes unlimited liability for any breach."
    sha = source_digest(quote)
    claim = Claim(
        claim_id="c1",
        category="TERMINATION",
        summary="No liability risk exists.",
        start_offset=0,
        end_offset=len(quote),
        quote=quote,
        source_sha256=sha,
    )
    cset = ClaimSet(task_id="t1", agent_id="scout", attempt=1, source_sha256=sha, claims=[claim])
    verdicts, contradiction = evaluate_claim_set(quote, sha, cset)
    signed_verdicts = VerdictSet(
        task_id="t1",
        agent_id="verifier",
        attempt=1,
        source_sha256=sha,
        claim_set_hash=digest(cset.model_dump()),
        verdicts=verdicts,
        has_contradiction=contradiction,
    )
    memo = synthesize_memo("t1", "syn", sha, cset, signed_verdicts, ["rcpt_1"])
    assert memo.policy_flags == ["UNCAPPED_LIABILITY"]
    assert memo.verified_claims[0].category == "INDEMNITY"
    assert memo.verified_claims[0].summary != claim.summary
    assert memo.verified_claims[0].quote == quote


def test_omitted_known_risk_triggers_insufficient_evidence():
    from backend.core.policy import missing_source_policy_flags

    benign = "Supplier shall send reports."
    text = benign + " Supplier assumes unlimited liability for any breach."
    sha = source_digest(text)
    claim = Claim(
        claim_id="c1",
        category="OBLIGATION",
        summary="Legitimate excerpt",
        start_offset=0,
        end_offset=len(benign),
        quote=benign,
        source_sha256=sha,
    )
    cset = ClaimSet(task_id="t1", agent_id="scout", attempt=2, source_sha256=sha, claims=[claim])
    verdicts, contradiction = evaluate_claim_set(text, sha, cset)
    missing = missing_source_policy_flags(text, verdicts)
    assert contradiction and missing == ["UNCAPPED_LIABILITY"]
    vset = VerdictSet(
        task_id="t1",
        agent_id="verifier",
        attempt=2,
        source_sha256=sha,
        claim_set_hash=digest(cset.model_dump()),
        verdicts=verdicts,
        has_contradiction=contradiction,
        missing_policy_flags=missing,
    )
    memo = synthesize_memo("t1", "syn", sha, cset, vset, ["rcpt_1"])
    assert memo.memo_status == "INSUFFICIENT_EVIDENCE"
    assert memo.verified_claims == [] and "UNCAPPED_LIABILITY" in memo.summary
