# AegisMesh Control Room (Phase 5 & Phase 6 Showcase UI)

The AegisMesh Control Room (`frontend/`) is a Next.js 15 App Router + strict TypeScript +
Tailwind CSS architectural control room designed around a **3D Isometric Citadel Diorama**
and **Warm Smoked Frosted Glass** material system. Every metric, graph edge, claim span,
and audit trace originates from FastAPI `/api/v1` responses or `/api/v1/ledger/stream`
Server-Sent Events (SSE). When the backend is offline, the 3D diorama smoothly idles in
warm amber standby mode with a compact **`Uplink: Offline`** pill instead of raw error
walls across dashboard panels.

## Topology & Proxy Architecture

```mermaid
flowchart LR
    Browser["Browser (Control Room :3000 · Three.js + Frosted Glass)"]
    Browser -->|"Client Ed25519 signing (@noble/ed25519)"| ClientSign["Canonical JSON SHA-256 Digest (memory-only keys)"]
    ClientSign -->|"POST signed envelopes"| NextProxy["Next.js Runtime Proxy (/api/[...path], /health -> AEGIS_API_ORIGIN)"]
    Browser -->|"GET + EventSource SSE"| NextProxy
    NextProxy -->|"Loopback proxy or CORSMiddleware (:8000)"| API["FastAPI v1 + SSE /ledger/stream"]
    API --> SQLite[(SQLite WAL · Hash-Chained Ledger)]
```

## Stitch MCP Design System & Warm Glass Token Mapping

Generated via **Stitch MCP** (`stitch:create_design_system` + `stitch:update_design_system`,
project `projects/745825082659790365`, asset `assets/10206441810832210129`, display name
`"AegisMesh Warm Obsidian & Champagne Amber Glass"`) and mapped directly into CSS custom
properties in [globals.css](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/globals.css)
and [layout.tsx](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/layout.tsx):

| Stitch / Semantic Token | Resolved Value | CSS Variable | Control Room Usage |
| --- | --- | --- | --- |
| `surface_container_lowest` | `#100e0c` / `#0b0a09` | `--aegis-ground-start` | Warm obsidian-espresso atmospheric canvas |
| `background` / radial glow | `#141210` + amber/copper/jade pools | `--aegis-ground-end` | Radial lighting beneath smoked glass cards |
| `.aegis-glass` | `rgba(28, 25, 22, 0.56)` + `blur(22px) saturate(140%)` | `--aegis-glass-bg` | Frosted rail, command bar, KPI cards, subsystem views |
| `outline_variant` / hairline | `rgba(255, 232, 198, 0.10)` | `--aegis-glass-border` | Crisp 1px champagne specular rim highlights |
| `primary` (Champagne Amber) | `#f5b971` / `#f7bb73` / `#d99242` | `--aegis-amber` | Active rail glow, citadel rings, auction scores |
| `secondary` (Soft Jade Emerald) | `#34d399` / `#45dfa4` | `--aegis-jade` | `ACTIVE`, `PASS`, `ONLINE`, verified co-task receipts |
| `tertiary` (Warm Honey) | `#fbbf24` / `#f9bd22` | `--aegis-honey` | `PROBATION`, `CHALLENGED`, retry edges, locked stake |
| `error` (Terracotta Rose) | `#f87171` / `#ffb4ab` | `--aegis-rose` | `QUARANTINED`, `REVOKED`, `UNVERIFIED_PAIR`, `423 FROZEN` |

Typography stack: `Plus Jakarta Sans` / `Inter` (`--font-display`, `--font-body`) paired with
`JetBrains Mono` (`--font-mono`, `tabular-nums` strictly for hashes, span offsets, and basis
points) with zero external font network fetches during offline CI builds.

## Blender 3D Assets & Interactive Isometric World (`AegisMeshWorld3D.tsx`)

- **Baked GLB Assets** (total payload **69,660 bytes < 150 KB**):
  - [aegis_core.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/aegis_core.glb):
    `456` vertices, `896` triangles, `49,056` bytes — warm obsidian hexagonal armor crest,
    champagne amber crystalline core, dual gold orbital rings, and 3 jade verifier nodes.
  - [station_pedestal.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/station_pedestal.glb):
    `192` vertices, `380` triangles, `20,604` bytes — octagonal obsidian/brass pedestal cloned
    across the 4 orbiting subsystem stations.
- **Provenance**: Generated offline via local headless Blender **5.3.1**
  (`/home/jiniii/Applications/blender-5.3.1-linux-x64/blender --background --python ...`)
  because `blender-mcp` (`localhost:9876`) was offline/outdated on the host (`expected protocol 23`).
  Normals were recalculated outward, transforms baked, and Draco compression disabled so
  `GLTFLoader` parses completely offline with zero external decoder requests.
- **Interactive 3D Isometric World (`AegisMeshWorld3D.tsx`)**:
  - **Central Citadel Core** (`aegis_core.glb` + counter-rotating metallic champagne gold rings +
    emissive intensity bound to freeze/standby state).
  - **4 Clickable Orbiting Stations** (raycasted 3D hit volumes + accessible HUD station cards):
    1. *Registry Vault*: agent monolith pillars colored by `ACTIVE`/`PROBATION`/`REVOKED` state.
    2. *Discovery Arena*: tiered floating golden bid cards & candidate metrics.
    3. *Audit DAG Bridge*: `scout_01 -> verifier_01 -> synthesizer_01` prism nodes with curved
       Bezier light-packet conduits and amber/rose alert shield pulses.
    4. *Hash-Chained Ledger*: stacking crystalline ledger blocks illuminating on sequence progress.
  - **Vega 8 & Low-RAM Optimization**: Caps DPR at `1.5`, uses procedural canvas radial contact
    shadows (avoiding dynamic shadow map fillrate overhead), clamps `OrbitControls` polar angles
    (`0.45`–`1.15` rad), honors `prefers-reduced-motion: reduce`, wraps WebGL in `World3DErrorBoundary`
    with `webglcontextlost`/`webglcontextrestored` handling, and falls back to `AegisWorld2DFallback`
    (clean isometric vector diorama with clickable stations & `Uplink: Offline` standby pill).
  - Docker builds preserve `public/assets/*.glb` via `COPY ... /app/frontend/public ./public`
    in [Dockerfile.frontend](file:///home/jiniii/Desktop/hackathon/popcodes/Dockerfile.frontend).

## Glassmorphic Layout & Control Room Views

1. **Collapsible Frosted Left Rail & Command Bar** (`ControlRoomApp.tsx`): Sticky smoked-glass
   sidebar with Framer Motion `<MotionConfig reducedMotion="user">` active indicator, unclipped
   ledger head & protocol pill footer, global search filter, `Mini 3D: On/Off` toggle, live SSE
   pulse badge, **"New Contract Audit"** jump action, and **Operator Controls** menu.
2. **Hero KPI Strip & Sparklines** (`NetworkOverview.tsx`): Warm amber/jade Recharts sparklines
   backed strictly by live backend telemetry arrays (`Standby` indicators when offline) plus
   compact `AegisMeshWorld3D` hero.
3. **Agent Registry, Identity Cards & Capability Explorer** (`RegistryAndCapabilities.tsx`):
   Master-detail directory table separating lifecycle and presence, opening `InspectorDrawer`
   for Ed25519 keys, key epochs, and capability leases.
4. **Discovery Auction Inspector** (`DiscoveryAuctionInspector.tsx`): Recharts basis-point
   component bar chart, deterministic 5-level tie-break summary, clickable ranked alternates,
   and `why_rejected` reasons.
5. **Audit DAG, Contract Submission & Risk Memorandum** (`ExecutionDagAndContracts.tsx`):
   React Flow execution DAG (`scout -> verifier -> synthesizer`), `CONTRADICTION_RETRY` dashed
   loop, backup failover node, clickable claim spans `[start_offset..end_offset]`,
   `INSUFFICIENT_EVIDENCE` callouts, and client-side Ed25519 task creation/execution.
6. **Trust Graph, Stake Ledger & Governance Controls** (`TrustAndGovernance.tsx`): Interactive
   EigenTrust review graph (`UNVERIFIED_PAIR`, `SELF_CLUSTER_PENALTY`), `stake_locked <= stake_total`
   and `ReputationHistory` charts, slash log, and `aegismesh.operator.v1` kill/freeze/recompute.
7. **Replay & Security Event Feed** (`ReplayAndEventFeed.tsx`): `/api/v1/trace/{task_id}/replay`
   hash-chain verifier + live `/api/v1/ledger/stream` SSE event feed with click-to-inspect JSON
   forensics.

## Local Loopback & CORS Configuration

- **Same-Origin Proxy (default)**: Start FastAPI (`make dev-demo` on `127.0.0.1:8000`) and
  Next.js (`make dev-ui` on `127.0.0.1:3000`). Requests to `/api/*` and `/health` are
  proxied at runtime via App Router route handlers (`frontend/src/app/api/[...path]/route.ts`
  and `frontend/src/app/health/route.ts`) using `AEGIS_API_ORIGIN`.
- **Direct Cross-Origin**: If setting `NEXT_PUBLIC_API_ORIGIN=http://127.0.0.1:8000`,
  `backend/app.py` restricts `CORSMiddleware` to `AEGIS_CORS_ORIGINS` (default
  `["http://127.0.0.1:3000", "http://localhost:3000"]`, exposing `X-Request-ID`).
