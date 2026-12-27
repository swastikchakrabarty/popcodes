"""Mint, persist, and cryptographically verify co-task handoff receipts."""

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core.canonical import canonical, digest
from backend.core.ledger import append, head
from backend.database.models import AuditArtifact, Event, Receipt, ReceiptProof
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.audit import TaskReceiptPayload, TaskReceiptView


def expected_receipt_id(
    task_id: str,
    from_agent: str,
    to_agent: str,
    artifact_hash: str,
    verifier_verdict_hash: str,
) -> str:
    """Compute the deterministic co-task receipt identifier for a signed handoff."""
    return (
        "rcpt_"
        + digest(
            {
                "task_id": task_id,
                "from_agent": from_agent,
                "to_agent": to_agent,
                "artifact_hash": artifact_hash,
                "verifier_verdict_hash": verifier_verdict_hash,
            }
        )[:24]
    )


def mint(
    db: Session,
    *,
    task_id: str,
    execution_id: str,
    from_agent: str,
    to_agent: str,
    artifact_hash: str,
    verifier_verdict_hash: str,
    from_signature_reference: str | None = None,
    verdict_signature_reference: str | None = None,
    now: int,
) -> TaskReceiptView:
    if from_agent == to_agent:
        raise Problem(409, "invalid_receipt", "Receipt handoff requires distinct agents")
    require_agent(db, from_agent)
    require_agent(db, to_agent)
    receipt_id = expected_receipt_id(
        task_id, from_agent, to_agent, artifact_hash, verifier_verdict_hash
    )
    next_seq = head(db).sequence_number + 1
    payload = TaskReceiptPayload(
        receipt_id=receipt_id,
        task_id=task_id,
        from_agent=from_agent,
        to_agent=to_agent,
        artifact_hash=artifact_hash,
        verifier_verdict_hash=verifier_verdict_hash,
        ledger_sequence=next_seq,
    )
    receipt_hash = digest(payload.model_dump())
    event = append(
        db,
        "RECEIPT_MINTED",
        receipt_hash,
        actor=from_agent,
        task=task_id,
        metadata={
            "receipt_id": receipt_id,
            "to_agent": to_agent,
            "artifact_hash": artifact_hash,
            "verifier_verdict_hash": verifier_verdict_hash,
        },
    )
    db.add(
        Receipt(
            receipt_id=receipt_id,
            task_id=task_id,
            from_agent=from_agent,
            to_agent=to_agent,
            artifact_hash=artifact_hash,
            verifier_verdict_hash=verifier_verdict_hash,
            ledger_sequence=event.sequence_number,
            created_at=now,
        )
    )
    db.flush()
    db.add(
        ReceiptProof(
            receipt_id=receipt_id,
            execution_id=execution_id,
            receipt_hash=receipt_hash,
            payload_json=canonical(payload.model_dump()).decode(),
            from_signature_reference=from_signature_reference,
            verdict_signature_reference=verdict_signature_reference,
        )
    )
    return TaskReceiptView(
        **payload.model_dump(),
        receipt_hash=receipt_hash,
        from_signature_reference=from_signature_reference,
        verdict_signature_reference=verdict_signature_reference,
        created_at=now,
    )


def verify_receipt(db: Session, receipt_id: str) -> TaskReceiptView:
    row = db.get(Receipt, receipt_id)
    if row is None:
        raise Problem(404, "receipt_not_found", "Unknown receipt")
    proof = db.get(ReceiptProof, receipt_id)
    event = db.get(Event, row.ledger_sequence)
    if proof is None or event is None:
        raise Problem(409, "forged_receipt", "Receipt proof or ledger link missing")
    try:
        payload = TaskReceiptPayload.model_validate_json(proof.payload_json)
    except ValidationError as exc:
        raise Problem(409, "forged_receipt", "Receipt proof failed validation") from exc
    if (
        payload.receipt_id != row.receipt_id
        or payload.task_id != row.task_id
        or payload.from_agent != row.from_agent
        or payload.to_agent != row.to_agent
        or payload.artifact_hash != row.artifact_hash
        or payload.verifier_verdict_hash != row.verifier_verdict_hash
        or payload.ledger_sequence != row.ledger_sequence
        or digest(payload.model_dump()) != proof.receipt_hash
        or event.event_type != "RECEIPT_MINTED"
        or event.actor_id != row.from_agent
        or event.task_id != row.task_id
        or event.payload_hash != proof.receipt_hash
    ):
        raise Problem(409, "forged_receipt", "Receipt failed cryptographic verification")

    if proof.from_signature_reference is not None:
        matched_from = db.scalar(
            select(AuditArtifact).filter_by(
                execution_id=proof.execution_id,
                artifact_hash=row.artifact_hash,
                signature_reference=proof.from_signature_reference,
            )
        )
        if matched_from is None:
            matched_verdict_from = db.scalar(
                select(AuditArtifact).filter_by(
                    execution_id=proof.execution_id,
                    artifact_hash=row.verifier_verdict_hash,
                    signature_reference=proof.from_signature_reference,
                )
            )
            if matched_verdict_from is None:
                raise Problem(409, "forged_receipt", "Signed source artifact missing")

    if proof.verdict_signature_reference is not None:
        matched_verdict = db.scalar(
            select(AuditArtifact).filter_by(
                execution_id=proof.execution_id,
                signature_reference=proof.verdict_signature_reference,
            )
        )
        if matched_verdict is None or matched_verdict.artifact_hash not in {
            row.verifier_verdict_hash,
            row.artifact_hash,
        }:
            raise Problem(409, "forged_receipt", "Signed verdict or memo artifact missing")

    return TaskReceiptView(
        **payload.model_dump(),
        receipt_hash=proof.receipt_hash,
        from_signature_reference=proof.from_signature_reference,
        verdict_signature_reference=proof.verdict_signature_reference,
        created_at=row.created_at,
    )
