# AegisMesh Control Room (Phase 5)

The Phase 5 Control Room (`frontend/`) is a Next.js 15 App Router + strict TypeScript +
Tailwind CSS dashboard providing real-time cryptographic visibility across AegisMesh.
Every metric, graph edge, claim span, and audit trace originates from FastAPI `/api/v1`
responses or `/api/v1/ledger/stream` Server-Sent Events (SSE). When the backend is
offline, every panel explicitly displays **`Disconnected / No Data`** instead of fallback
or synthetic statistics.

## Topology & Proxy Architecture

```mermaid
flowchart LR
    Browser["Browser (Control Room :3000)"]
    Browser -->|"Client Ed25519 signing (@noble/ed25519)"| ClientSign["Canonical JSON SHA-256 Digest (memory-only keys)"]
    ClientSign -->|"POST signed envelopes"| NextProxy["Next.js Runtime Proxy (/api/[...path], /health -> AEGIS_API_ORIGIN)"]
    Browser -->|"GET + EventSource SSE"| NextProxy
    NextProxy -->|"Loopback proxy or CORSMiddleware (:8000)"| API["FastAPI v1 + SSE /ledger/stream"]
    API --> SQLite[(SQLite WAL · Hash-Chained Ledger)]
```

## Dashboard Sections

1. **Network Overview** (`NetworkOverview.tsx`): Live `/health` connectivity banner,
   operator freeze alert banner (`423 network_frozen`), ledger head sequence & chain
   verification status, agent online/probation/revoked counters, and SSE stream indicator.
2. **Agent Registry & Identity Cards** (`RegistryAndCapabilities.tsx`): Separates
   `ACTIVE | PROBATION | QUARANTINED | REVOKED` lifecycle from
   `ONLINE | BUSY | OFFLINE | DRAINING` presence with multi-attribute filters, sorting,
   pagination, Ed25519 public key summary, epoch/nonce counters, and lease status.
3. **Capability Explorer** (`RegistryAndCapabilities.tsx`): Cross-agent capability
   schema hashes (`input_schema_hash`, `output_schema_hash`), required scopes, and
   active/revoked/expired lease indicators.
4. **Discovery Auction Inspector** (`DiscoveryAuctionInspector.tsx`): Recharts basis-point
   component breakdown, deterministic 5-level tie-break summary, ranked alternates, and
   machine-readable `why_rejected` reasons (`OWNER_CONFLICT`, `AGENT_OFFLINE`, etc.).
5. **Live Execution DAG** (`ExecutionDagAndContracts.tsx`): Interactive `@xyflow/react`
   topology (`scout -> verifier -> synthesizer`), `CONTRADICTION_RETRY` dashed loop,
   backup failover node, and clickable co-task receipt hashes.
6. **Contract Submission & Risk Memorandum** (`ExecutionDagAndContracts.tsx`): Client-side
   Ed25519 signed `POST /api/v1/tasks` & `POST /api/v1/tasks/{task_id}/execute`,
   `ClaimSet` span offsets, deterministic `VerdictSet` flags, and prominent
   `INSUFFICIENT_EVIDENCE` refusal banners.
7. **Trust Graph & Stake Ledger** (`TrustAndGovernance.tsx`): Interactive React Flow
   review graph highlighting verified co-task links vs zero-weight `UNVERIFIED_PAIR`
   (crimson) and `SELF_CLUSTER_PENALTY` (amber) edges, Recharts `stake_locked <= stake_total`
   and `ReputationHistory` charts, and `SlashEvent` ledger.
8. **Security Event Feed** (`ReplayAndEventFeed.tsx`): Live `/api/v1/ledger/stream` SSE
   feed with automatic exponential backoff reconnect, `Last-Event-ID` resume, heartbeat
   tracking, category filtering (`AUTH`, `GOVERNANCE`, `EXECUTION`, `MARKET`), and defensive
   malformed frame rejection.
9. **Human Governance Controls** (`TrustAndGovernance.tsx`): Dedicated `aegismesh.operator.v1`
   client-side signing panel for kill switch (`/kill/{agent_id}` with mandatory confirmation),
   `/freeze-network`, `/unfreeze-network`, and `/recompute-trust` with explicit `401`, `403`,
   `409`, and `423` surface handling.
10. **Historical Task Replay** (`ReplayAndEventFeed.tsx`): Full `/api/v1/trace/{task_id}` and
    `/api/v1/trace/{task_id}/replay` inspector displaying hash-chain validity, discovery
    replay confirmation, receipt proof verification, status timeline, and `replay_hash`.

## Local Loopback & CORS Configuration

- **Same-Origin Proxy (default)**: Start FastAPI (`make dev` on `127.0.0.1:8000`) and
  Next.js (`make dev-ui` on `127.0.0.1:3000`). Requests to `/api/*` and `/health` are
  proxied at runtime via App Router route handlers (`frontend/src/app/api/[...path]/route.ts`
  and `frontend/src/app/health/route.ts`) using `AEGIS_API_ORIGIN`, allowing container
  and dynamic-port deployments without rebuilding `.next`.
- **Direct Cross-Origin**: If setting `NEXT_PUBLIC_API_ORIGIN=http://127.0.0.1:8000`,
  `backend/app.py` restricts `CORSMiddleware` to `AEGIS_CORS_ORIGINS` (default
  `["http://127.0.0.1:3000", "http://localhost:3000"]`, exposing `X-Request-ID`).

