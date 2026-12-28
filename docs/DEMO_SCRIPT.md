# AegisMesh Judge Demonstration Script (3–4 Minutes)

All demonstrations run **100% offline** with synthetic data and zero external API keys.
Never modify or delete user runtime storage (`data/aegismesh.sqlite3`).

## Step 1 — Reset & Seed Isolated Demo Database

```bash
make reset-demo
```

Confirm output reports `data/demo_aegismesh.sqlite3` seeded (`>= 171` verified ledger events).
Ephemereal demo signing seeds are written locally with `0600` permissions inside gitignored
`data/` (`*.keyring.json`) and never exposed to the browser, repository, or logs.

## Step 2 — Start Backend API & Next.js Control Room

Terminal 1 (FastAPI API serving `data/demo_aegismesh.sqlite3` on `127.0.0.1:8000`):
```bash
make dev-demo
```

Terminal 2 (Next.js Control Room on `127.0.0.1:3000`):
```bash
make dev-ui
```

Open **`http://127.0.0.1:3000`** in a browser. Notice the seeded baseline shows 9 historical agents
(currently `OFFLINE` until live heartbeats arrive) and historical tasks `audit_p4` and
`rogue_task`.

## Step 3 — Run Live Signed End-to-End Contract Audit (1 Minute)

In Terminal 3, trigger a brand-new authenticated multi-agent audit against the running
demo server (while keeping the Control Room open side-by-side):

```bash
make demo-live
```

Wait ~2 seconds. Notice what executes strictly over HTTP through the real signed workflow:
1. Sends fresh Ed25519 heartbeats for eligible demo identities (`creator`, `scout_01`,
   `backup_scout`, `verifier_01`, `synthesizer_01`, `sybil_1`, `sybil_2`) -> UI flips `ONLINE`.
2. Creates & publishes a new unique synthetic contract task (`live_audit_<timestamp>`) with three
   clauses containing `UNCAPPED_LIABILITY`, `UNILATERAL_IP_ASSIGNMENT`, and `MISSING_CURE_PERIOD`.
3. Submits competitive signed bids (`scout_01`, `backup_scout`), runs deterministic discovery
   (explaining why `scout_01` wins on earned EigenTrust over `backup_scout` while `sibling_scout`
   and `rogue_scout` are excluded), and assigns the winning Scout + autonomous Verifier/Synthesizer team.
4. Runs **live security rejection checks** before valid completion:
   - Forged Ed25519 key on `/api/v1/actions` -> **HTTP `401 invalid_signature`** (`AUTH_REJECTED`)
   - Tampered evidence / forged verdict on `/execute` -> **HTTP `409 verdict_mismatch`** (`ACTION_REJECTED`)
5. Executes the full signed 4-party audit (`creator` + `scout_01` -> `verifier_01` -> `synthesizer_01`),
   advances the immutable hash-chained ledger, verifies both co-task handoff receipts, and verifies
   `/api/v1/trace/<task_id>/replay` from genesis.

## Step 4 — Live Control Room Walkthrough (2 Minutes)

1. **Overview**: Ledger head sequence has visibly increased above baseline (`VALID`), `SSE: LIVE`
   shows streamed events, and eligible agents now display **`ONLINE`** instead of `OFFLINE`.
2. **Agents**: Inspect `scout_01` (`PROBATION` / `ONLINE` / cap `1`), `backup_scout` (`ACTIVE` / `ONLINE` / cap `2`),
   `sibling_scout` (`QUARANTINED`), and `rogue_scout` (`REVOKED`, bumped `key_epoch = 2`).
3. **Agent Selection**: Select the new **`live_audit_<timestamp>`** task from the task selector to inspect
   the basis-point score bar chart, autonomous Verifier/Synthesizer selection policy, and exclusion reasons.
4. **Contract Audits**: Select **`live_audit_<timestamp>`** to read the Risk Memorandum (`COMPLETE`),
   exact character offsets, verbatim quotes matching all three clauses, and the **Agent Handoff History**
   containing both signed co-task receipts (`from_signature_reference` + `verdict_signature_reference`).
5. **Trust & Security**: Point out `UNVERIFIED_PAIR` blocking Sybil reviews at `0 bp`, collateral
   (`stake_locked <= stake_total`), slash records, and pause/kill operator controls (`423 Locked` on pause).
6. **Activity & Audit History**: Select **`live_audit_<timestamp>`**, click **Verify Audit History** to verify
   `DRAFT -> OPEN -> BIDDING -> ASSIGNED -> IN_PROGRESS -> COMPLETED` and its deterministic `replay_hash`, and
   filter by **Identity & Access** to inspect the live `AUTH_REJECTED` / `ACTION_REJECTED` security alerts.

*(Note: `make demo-phase3` runs separately on an isolated temporary SQLite database in CLI to demonstrate
bounded single-attempt contradiction retry, backup agent failover, and `INSUFFICIENT_EVIDENCE` zero-claim refusal;
its outputs go to `artifacts/phase3_demo.*` rather than the live Control Room server DB.)*

## Step 5 — Adversarial Security Suite & Clean Reset (1 Minute)

```bash
make security-suite
cat artifacts/report.md
```

Highlight the 6 defensive scenarios plus the **Documented Honest Bypass & v2 Mitigation**
(one-unit micro-task farming reduced from `10000 bp` to `0 bp`).

Reset back to the clean seeded demo snapshot between judge sessions:
```bash
make reset-demo
```
