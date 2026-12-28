# AegisMesh Judge Demonstration Script (3–4 Minutes)

All demonstrations run **100% offline** with synthetic data and zero external API keys.

## Step 1 — Reset & Seed Isolated Demo Database

Never delete or mutate user runtime DBs. Use the guarded demo helper targeting
`data/demo_aegismesh.sqlite3`:

```bash
make reset-demo
```

Confirm output reports a seeded database (`>= 171` verified ledger events) and zero touches
to `data/aegismesh.sqlite3`.

## Step 2 — Start Backend API & Next.js Control Room

Terminal 1 (FastAPI API on `127.0.0.1:8000` — stop any stale listener on `:8000` first):
```bash
make dev-demo
```

(Or directly: `AEGIS_DB_PATH=data/demo_aegismesh.sqlite3 .venv/bin/python -m uvicorn backend.app:create_app --factory --host 127.0.0.1 --port 8000`)

Terminal 2 (Next.js Control Room on `127.0.0.1:3000`):
```bash
make dev-ui
```

Open **`http://127.0.0.1:3000`** in a browser.

## Step 3 — Live Control Room Walkthrough (2 Minutes)

1. **Network Overview**: Point out the live ledger head sequence (at least 171 events after seeding), hash-chain
   `VALID` verification pill, `SSE: LIVE` feed status, and real online/probation/revoked
   agent counts.
2. **Registry & Capabilities**: Inspect `scout_01` vs `sibling_scout` (`QUARANTINED`) vs
   `rogue_scout` (`REVOKED`), showing strict separation between **Lifecycle** and
   **Presence**, plus active vs revoked `Key Epoch` leases.
3. **Discovery Auctions**: Select `audit_p4`, display the Recharts basis-point breakdown,
   deterministic 5-level tie-break rationale, autonomous Verifier/Synthesizer team plan (`GET /api/v1/tasks/{task_id}/team` for a newly assigned task before execution), and machine-readable rejection tags
   (`OWNER_CONFLICT`, `AGENT_OFFLINE`, etc.).
4. **Audit DAG & `INSUFFICIENT_EVIDENCE`**: Switch to **Audit DAG & Memos** to inspect the
   React Flow `Scout -> Verifier -> Synthesizer` graph, character-offset span quotes, and
   co-task receipts. Run `make demo-phase3` in terminal to show bounded single retry and
   `INSUFFICIENT_EVIDENCE` zero-claim refusal.
5. **Trust Graph, Slashing & Governance**: Switch to **Trust, Stake & Governance** to point
   out `UNVERIFIED_PAIR` dashed crimson edges blocking Sybil pairs at `0 bp`, `stake_locked <=
   stake_total` collateral bars, and authenticated `aegismesh.operator.v1` kill-switch /
   network-freeze controls (`423 Locked` on mutations while trace replay remains readable).
6. **Historical Task Replay**: Switch to **Replay & Security Feed**, select `audit_p4`, and
   click **Verify & Replay** to verify every step and deterministic `replay_hash` from genesis.

## Step 4 — Run Adversarial Security & Honest Bypass Suite (1 Minute)

```bash
make security-suite
cat artifacts/report.md
```

Highlight:
- Invalid signatures, key epochs, nonce replays, concurrent duplicate races (`[200, 409, ...]`),
  expired leases, shifted offsets, forged verdicts (`409`), and canary quarantine failover.
- **Historical bypass regression**: the original one-unit micro-task farming attack reached
  `10000 bp`; after signed receipt enforcement, review deduplication, the 100-unit trust
  stake floor, and explicit trust-anchor behavior it earns `0 bp`. Higher-stake collusion
  remains a residual risk. Show the generated report rather than claiming universal security.

## Clean Reset Between Judge Sessions

```bash
make reset-demo
```

