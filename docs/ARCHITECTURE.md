# Phase 1 architecture

A single local FastAPI process admits signed actions. Each caller controls a different
Ed25519 secret. An operator first checks who owns a public key outside the service.
The process never receives private keys.

```mermaid
flowchart LR
    subgraph Untrusted
        A[Agent signing client]
        R[Metadata reader]
    end
    subgraph Host[Trusted local host]
        O[Operator CLI] --> S[Registration and revocation]
        B[JSON boundary] --> API[FastAPI v1]
        API --> S
        API --> C[Authentication and lease policy]
        API --> V[Read views and verification]
        S --> L[Ledger append]
        C --> L
        S --> D[(SQLite WAL)]
        C --> D
        L --> D
        V --> D
        M[Alembic] --> D
    end
    A --> B
    R --> B
```

| Component | Responsibility |
| --- | --- |
| `backend/app.py`, `boundary.py`, `api/` | Application factory, bounded JSON parsing, request IDs, sanitized errors and HTTP routing |
| `schemas/` | Strict protocol types, public views and paginated responses |
| `core/` | Canonical bytes, digest signing and verification, action rules and ledger hashing |
| `services/` | Owner approvals, registration, transactional action decisions, revocation and history |
| `database/`, `migrations/` | ORM mappings, transaction modes, query helpers, schema and triggers |
| `scripts/` | Local operator commands, temporary demo clients and verification gates |

## Registration

```mermaid
sequenceDiagram
    participant Operator
    participant Agent
    participant API
    participant DB
    Operator->>DB: Approve owner, agent, key and scope ceiling
    Agent->>API: Submit identity and capabilities
    API->>DB: Store fresh challenge and statement digest
    API-->>Agent: Statement with purpose, challenge and expiry
    Agent->>Agent: Check statement and sign canonical digest
    Agent->>API: Statement and signature
    API->>DB: Begin immediate and read challenge
    API->>API: Verify binding, expiry, signature and policy
    alt approved
        API->>DB: Consume challenge, store agent and leases, append events
        DB-->>API: Commit
        API-->>Agent: 201 public identity
    else denied
        API->>DB: Roll back
        API-->>Agent: Structured error
    end
```

## Authentication

```mermaid
sequenceDiagram
    participant Agent
    participant API
    participant DB
    Agent->>Agent: Hash payload and sign versioned body digest
    Agent->>API: POST /api/v1/actions
    API->>API: Validate JSON and schema
    API->>DB: Take writer lock, read stored agent
    API->>API: Verify signature, payload, epoch, time, status and nonce
    alt authentication rejected
        API->>DB: Commit unattributed AUTH_REJECTED
    else authenticated
        API->>DB: Append AUTH_ACCEPTED and look up lease
        alt scope and lease valid
            API->>DB: Advance nonce and commit ACTION_ACCEPTED
        else unauthorized
            API->>DB: Commit ACTION_REJECTED without nonce change
        end
    end
    API-->>Agent: Result and request ID
```

## Ledger flow and trust boundaries

Each append reads the last sequence and hash inside the same transaction as the
decision. The first event links to SHA-256 of the ASCII bytes
`aegismesh.ledger.v1.genesis`. Later events reference the previous event digest.
Readers can verify from genesis in one snapshot or page through an authenticated task
correlation. A hash chain can reveal local inconsistency. The operator and database
file remain trusted because there is no independent checkpoint store.

Phase 2 can use the declared capability names and schema hashes for matching. A future
executor must validate the contents of admitted payloads, authenticate handoffs and
write actual task and receipt records. No scheduler, work execution, trust scoring,
operator web controls or model adapters run here.
