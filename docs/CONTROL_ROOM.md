# AegisMesh Control Room (Phase 5 & Phase 6 Executive UI)

The AegisMesh Control Room (`frontend/`) is a Next.js 15 App Router + strict TypeScript +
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

## Stitch MCP Design System & Token Mapping

Generated via **Stitch MCP** (`stitch:create_design_system` + `stitch:update_design_system`,
project `projects/745825082659790365`, asset `assets/217268038036646643`, display name
`"AegisMesh Zero-Trust Control Room Dark"`) and mapped directly into CSS custom properties in
[globals.css](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/globals.css)
and [layout.tsx](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/layout.tsx):

| Stitch Role | Resolved Hex | CSS Variable | Control Room Usage |
| --- | --- | --- | --- |
| `surface_container_lowest` | `#080e19` | `--stitch-surface-lowest` | Root canvas background & dense table backing |
| `background` / `surface` | `#0d131f` | `--stitch-background` | Primary left navigation rail & slide-over drawer ground |
| `surface_container_low` | `#161c27` | `--stitch-surface-low` | `.aegis-panel` cards & master-detail containers |
| `surface_container` | `#1a202b` | `--stitch-surface` | Selected table row & elevated inspector headers |
| `outline_variant` | `#3d494c` | `--stitch-outline-variant` | 1px institutional hairline borders |
| `outline` | `#869397` | `--stitch-outline` | Secondary labels & metadata timestamps |
| `on_surface` | `#dde2f2` | `--stitch-on-surface` | Primary crisp dark-mode foreground copy |
| `primary` | `#2fd9f4` | `--stitch-primary` | Active rail highlight, telemetry accents, ledger head |
| `secondary` | `#4edea3` | `--stitch-secondary` | `ACTIVE` / `PASS` / verified co-task receipts |
| `tertiary` | `#ffb95f` | `--stitch-tertiary` | `PROBATION` / `CHALLENGED` / retry edges / locked stake |
| `error` / `error_container` | `#ffb4ab` / `#93000a` | `--stitch-error` | `REVOKED` / `FAIL` / `UNVERIFIED_PAIR` / `423 FROZEN` alerts |

Typography stack: `Space Grotesk` (`--font-display`), `Inter` (`--font-body`), and
`JetBrains Mono` (`--font-mono`, `tabular-nums` for ledger sequences, basis points, and
stake bounds) with local system font fallbacks so offline `next build` requires zero external
Google Fonts network calls.

## Blender 3D Asset & WebGL Guard (`AegisCoreCanvas.tsx`)

- **Asset Path**: [aegis_core.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/aegis_core.glb)
- **Provenance**: Generated cleanly via headless local Blender **5.3.1**
  (`/home/jiniii/Applications/blender-5.3.1-linux-x64/blender --background --python ...`)
  using `bmesh` + PBR `BSDF_PRINCIPLED` materials (metallic obsidian hexagonal crest cage,
  emissive cyan octagonal core, titanium orbital ring, emerald verifier nodes). `blender-mcp`
  (`localhost:9876`) was offline/outdated on the host (`expected protocol 23`), so headless
  Blender `5.3.1` executed the export offline directly.
- **Mesh & Export Specs**:
  - Vertices: `264`
  - Triangles: `512`
  - Binary Size: `32,608` bytes
  - Normals recalculated outward (`normals_make_consistent(inside=False)`), transforms applied,
    and Draco compression intentionally **disabled** (`export_draco_mesh_compression_enable=False`)
    so `three/examples/jsm/loaders/GLTFLoader.js` parses the GLB offline without fetching external
    WASM/Draco decoders.
- **Runtime Safety**:
  - Wrapped in React `AegisCoreErrorBoundary` (`componentDidCatch` degrades to static vector SVG).
  - Pre-checks WebGL capability (`webgl2` / `webgl`) before creating `THREE.WebGLRenderer`.
  - Handles `webglcontextlost` (`ev.preventDefault()`) and `webglcontextrestored`, caps
    `devicePixelRatio` at `1.5`, honors `prefers-reduced-motion: reduce`, and disposes all
    geometries, materials, animation frames, and renderer resources on unmount.
  - Docker builds preserve `public/assets/aegis_core.glb` via `COPY ... /app/frontend/public ./public`
    in [Dockerfile.frontend](file:///home/jiniii/Desktop/hackathon/popcodes/Dockerfile.frontend).

## Executive Layout & Motion Architecture

1. **Sticky Collapsible Left Rail & Command Header** (`ControlRoomApp.tsx`): CRM-inspired master
   layout with Framer Motion `<MotionConfig reducedMotion="user">`, shared-element `layoutId`
   active tab indicator, global command search filter across agents/tasks/events, and
   `devIndicators: false` in `frontend/next.config.ts` to keep production/dev screenshots free of
   floating Next.js badges.
2. **Slide-Over Forensic Inspector Drawer** (`InspectorDrawer.tsx`): Inspects Ed25519 public
   keys, key epochs, capability leases, exact UTF-8 claim span bounds `[start_offset..end_offset]`,
   verdict flags, co-task receipt hashes, candidate basis-point breakdowns, and redacted ledger
   event JSON payloads without leaving the workspace.
3. **Network Overview & Sparklines** (`NetworkOverview.tsx`): Live `/health` connectivity banner,
   operator freeze alert (`423 network_frozen`), ledger head sequence & chain verification status,
   and compact Recharts micro-sparklines fed strictly from live backend arrays (never synthetic).
4. **Agent Registry & Capability Explorer** (`RegistryAndCapabilities.tsx`): Master-detail
   table separating `ACTIVE | PROBATION | QUARANTINED | REVOKED` lifecycle from
   `ONLINE | BUSY | OFFLINE | DRAINING` presence with filters, sorting, pagination, and drawer
   triggers alongside schema hash & lease expiration tables.
5. **Discovery Auction Inspector** (`DiscoveryAuctionInspector.tsx`): Recharts basis-point
   component breakdown, deterministic 5-level tie-break summary, clickable ranked alternates,
   and machine-readable `why_rejected` reasons.
6. **Live Execution DAG & Risk Memorandum** (`ExecutionDagAndContracts.tsx`): Interactive
   `@xyflow/react` topology (`scout -> verifier -> synthesizer`), `CONTRADICTION_RETRY` dashed
   loop, backup failover node, clickable claim spans, `INSUFFICIENT_EVIDENCE` callouts, and
   client-side Ed25519 `POST /api/v1/tasks` & `POST /api/v1/tasks/{task_id}/execute`.
7. **Trust Graph, Stake Ledger & Human Governance** (`TrustAndGovernance.tsx`): Interactive
   React Flow review graph (`UNVERIFIED_PAIR`, `SELF_CLUSTER_PENALTY`), Recharts
   `stake_locked <= stake_total` and `ReputationHistory` charts, `SlashEvent` ledger, and
   authenticated `aegismesh.operator.v1` kill-switch / freeze / recompute controls.
8. **Replay & Security Event Feed** (`ReplayAndEventFeed.tsx`): Full `/api/v1/trace/{task_id}/replay`
   hash-chain verifier + live `/api/v1/ledger/stream` SSE feed with exponential backoff reconnect,
   category filtering, malformed frame guards, and click-to-inspect event forensics.

## Local Loopback & CORS Configuration

- **Same-Origin Proxy (default)**: Start FastAPI (`make dev` on `127.0.0.1:8000`) and
  Next.js (`make dev-ui` on `127.0.0.1:3000`). Requests to `/api/*` and `/health` are
  proxied at runtime via App Router route handlers (`frontend/src/app/api/[...path]/route.ts`
  and `frontend/src/app/health/route.ts`) using `AEGIS_API_ORIGIN`, allowing container
  and dynamic-port deployments without rebuilding `.next`.
- **Direct Cross-Origin**: If setting `NEXT_PUBLIC_API_ORIGIN=http://127.0.0.1:8000`,
  `backend/app.py` restricts `CORSMiddleware` to `AEGIS_CORS_ORIGINS` (default
  `["http://127.0.0.1:3000", "http://localhost:3000"]`, exposing `X-Request-ID`).
