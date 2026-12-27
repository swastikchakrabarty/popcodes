# Task Lifecycle, Bidding, and Reservations

Phase 2 introduces strongly typed, immutable task specifications (`TaskSpec`), signed bidding, atomic task assignment, and safe reservation release for cancellations and expirations.

## State machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: POST /tasks (TASK_CREATED)
    DRAFT --> OPEN: POST /tasks/{id}/publish (TASK_PUBLISHED)
    DRAFT --> CANCELLED: POST /tasks/{id}/cancel (TASK_CANCELLED)
    DRAFT --> EXPIRED: task_deadline <= now (TASK_EXPIRED)
    OPEN --> BIDDING: First eligible bid (BIDDING_STARTED)
    OPEN --> CANCELLED: POST /tasks/{id}/cancel (TASK_CANCELLED)
    OPEN --> EXPIRED: task_deadline <= now (TASK_EXPIRED)
    BIDDING --> ASSIGNED: POST /tasks/{id}/assign (TASK_ASSIGNED)
    BIDDING --> CANCELLED: POST /tasks/{id}/cancel (TASK_CANCELLED)
    BIDDING --> EXPIRED: task_deadline <= now (TASK_EXPIRED)
    ASSIGNED --> IN_PROGRESS: Phase 3 execution start
    ASSIGNED --> CANCELLED: Cancel + release reservations
    ASSIGNED --> EXPIRED: Deadline + release reservations
    IN_PROGRESS --> COMPLETED: Phase 3 completion + release
    IN_PROGRESS --> FAILED: Phase 3 failure + release
    IN_PROGRESS --> CANCELLED: Cancel + release reservations
    IN_PROGRESS --> EXPIRED: Deadline + release reservations
    COMPLETED --> [*]
    FAILED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
```

Valid transitions are explicitly enforced in `backend/services/tasks.py:TRANSITIONS`. Any other transition returns HTTP `409 invalid_transition`. SQLite triggers (`immutable_terms_update`, `immutable_terms_delete`, and `immutable_task`) forbid modifying `task_id`, `task_type`, `creator_agent_id`, `specification_hash`, `created_at`, or `task_requirements` once created.

## Task publication

```mermaid
sequenceDiagram
    participant Creator
    participant API
    participant Auth as Auth & Policy
    participant DB as SQLite (BEGIN IMMEDIATE)
    Creator->>API: POST /api/v1/tasks (Signed Terms)
    API->>DB: Lazy expiry + authenticate manage:task
    API->>API: Validate deadlines (bid_deadline > now, task_deadline - now >= max_exec * 1000)
    API->>DB: Insert Task (DRAFT), Requirements, TASK_CREATED, TaskHistory
    DB-->>Creator: 201 TaskSpec + specification_hash
    Creator->>API: POST /api/v1/tasks/{task_id}/publish (Signed Reference)
    API->>DB: Verify creator, specification_hash, DRAFT status, deadlines
    API->>DB: Transition DRAFT -> OPEN, append TASK_PUBLISHED + TaskHistory
    DB-->>Creator: 200 TaskSpec (OPEN)
```

## Signed bidding

```mermaid
sequenceDiagram
    participant Worker
    participant API
    participant Eligibility
    participant DB as SQLite (BEGIN IMMEDIATE)
    Worker->>API: POST /api/v1/tasks/{task_id}/bids (Signed Offer)
    API->>DB: Lazy expiry + authenticate worker (ACTIVE or PROBATION) & submit:bid lease
    API->>DB: Verify task is OPEN/BIDDING, now < bid_deadline, no live bid, fresh signature_reference
    API->>Eligibility: Evaluate Offer + Worker Profile against TaskSpec
    alt Fails eligibility
        Eligibility-->>API: RejectedOffer(reasons)
        API->>DB: Roll back savepoint, persist Bid(REJECTED) + BID_REJECTED without advancing nonce
        API-->>Worker: 403 or 409 with failure reason codes
    else Eligible
        API->>DB: Persist Bid(ELIGIBLE), append BID_SUBMITTED (+ BIDDING_STARTED if OPEN)
        DB-->>Worker: 201 BidView (ELIGIBLE)
    end
```

## Atomic assignment transaction

```mermaid
sequenceDiagram
    participant Creator
    participant API
    participant Discovery as Pure Evaluate
    participant DB as SQLite (BEGIN IMMEDIATE)
    Creator->>API: POST /api/v1/tasks/{task_id}/assign (Signed Acceptance)
    API->>DB: Authenticate creator + verify task is BIDDING with no prior Assignment
    API->>DB: Verify latest DiscoveryRun within discovery_ttl_seconds and matching Acceptance
    API->>Discovery: Re-capture fresh Snapshot at now and re-run evaluate()
    alt Snapshot, eligibility, or winner changed
        Discovery-->>API: Mismatch
        API-->>Creator: 409 stale_discovery (no state mutated)
    else Still valid
        API->>DB: Re-verify Offer signature, insert Assignment + signed Contract
        API->>DB: Increment agent.stake_locked, insert StakeReservation + CapacityReservation
        API->>DB: Mark winning Bid SELECTED, losing live bids CANCELLED, Task ASSIGNED
        API->>DB: Append STAKE_RESERVED, CAPACITY_RESERVED, TASK_ASSIGNED, TaskHistory
        DB-->>Creator: 201 AssignmentView
    end
```

## Reservation release

```mermaid
flowchart LR
    Trigger["Cancel request or lazy task_deadline <= now"] --> Check{"Terminal transition & active Assignment?"}
    Check -- No --> OnlyBids["Expire or cancel any live bids and record TaskHistory"]
    Check -- Yes --> Lock["Inside same BEGIN IMMEDIATE writer transaction"]
    Lock --> Refund["agent.stake_locked -= stake_reservation.amount"]
    Refund --> Mark["Set released_at = now on Assignment, StakeReservation, CapacityReservation"]
    Mark --> Bids["Set SELECTED or live bids to EXPIRED or CANCELLED"]
    Bids --> Event["Append RESERVATION_RELEASED + TASK_CANCELLED or TASK_EXPIRED"]
```

No Phase 4 slashing runs in Phase 2; cancelling or expiring an assigned task atomically restores `stake_locked` and frees the execution slot.

