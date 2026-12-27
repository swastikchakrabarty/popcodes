# Multi-Agent Contract Audit DAG

Phase 3 executes an authenticated 3-agent contract auditing DAG (`SCOUT -> VERIFIER -> SYNTHESIZER`) on tasks transitioned to `ASSIGNED` in Phase 2.

## Execution & bounded retry flow

```mermaid
flowchart TD
    Start["POST /api/v1/tasks/{task_id}/execute"] --> Check["Verify creator, ASSIGNED task, distinct owners & active worker leases"]
    Check --> StartExec["Transition ASSIGNED -> IN_PROGRESS (EXECUTION_STARTED)"]
    StartExec --> Scout1["Attempt 1: SCOUT extracts ClaimSet with exact UTF-8 character offsets"]
    Scout1 --> Verifier1["Attempt 1: VERIFIER runs offsets.py + policy.py deterministically"]
    Verifier1 --> Contra{"has_contradiction?"}
    Contra -- No --> Mint1["Mint signed co-task Receipt 1 (SCOUT -> VERIFIER)"]
    Contra -- Yes --> RetryEvt["Append CONTRADICTION_RETRY_TRIGGERED (max 1 retry)"]
    RetryEvt --> BackupCheck{"Distinct eligible backup alternate?"}
    BackupCheck -- Yes --> Esc["Append BACKUP_AGENT_ESCALATED -> Backup SCOUT (attempt 2)"]
    BackupCheck -- No --> SameScout["Retry primary SCOUT (attempt 2)"]
    Esc --> Verifier2["Attempt 2: VERIFIER re-evaluates offsets.py + policy.py"]
    SameScout --> Verifier2
    Verifier2 --> Mint1
    Mint1 --> Synth{"Any PASS & offset_verified claims?"}
    Synth -- Yes --> MemoComplete["SYNTHESIZER emits COMPLETE RiskMemo (verified claims + receipts)"]
    Synth -- No --> MemoRefuse["SYNTHESIZER emits INSUFFICIENT_EVIDENCE (verified_claims = [])"]
    MemoComplete --> Mint2["Mint signed co-task Receipt 2 (VERIFIER -> SYNTHESIZER)"]
    MemoRefuse --> Mint2
    Mint2 --> Finish["IN_PROGRESS -> COMPLETED + RESERVATION_RELEASED"]
```

## Offset, policy, and fail-closed guarantees

- **Character offsets (`backend/core/offsets.py`)**: Enforces `0 <= start_offset < end_offset <= len(contract_text)`, exact substring slice equality `contract_text[start:end] == quote`, exact UTF-8 `source_sha256` equality (without normalizing `\r\n` vs `\n` or Unicode NFC/NFD), and flags duplicate/overlapping claims with `OVERLAPPING_CLAIM`.
- **Deterministic policy engine (`backend/core/policy.py`)**: Evaluates `UNCAPPED_LIABILITY` (respecting capped-liability exclusions), `UNILATERAL_IP_ASSIGNMENT`, and `MISSING_CURE_PERIOD`.
- **Model adapters (`backend/adapters/`)**:
  - `DeterministicAdapter`: default offline fixture and clause-scanning adapter supporting `clean`, `shifted_offset`, `contradiction_retry`, `backup_failover`, and `insufficient_evidence`.
  - `OllamaAdapter`: optional local `llama3.2` + `nomic-embed-text` adapter failing closed on HTTP/network errors, timeouts, malformed JSON, schema violations, prompt-injected forged quotes, or non-finite embedding vectors. On `AdapterError`, `execution.fail()` transitions `IN_PROGRESS -> FAILED`, releases reservations, and logs `EXECUTION_FAILED`.
- **Signed co-task receipts (`backend/services/receipts.py`)**: Mints deterministic `TaskReceiptPayload` records linked to `RECEIPT_MINTED` ledger events and `ReceiptProof` rows, binding `receipt_id`, `task_id`, `from_agent`, `to_agent`, `artifact_hash`, `verifier_verdict_hash`, and `ledger_sequence`. `GET /api/v1/receipts/{receipt_id}` verifies every field and rejects tampering with `409 forged_receipt`.

