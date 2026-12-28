# AegisMesh Control Room (Phase 5 & Phase 6 Showcase UI)

The AegisMesh Control Room (`frontend/`) is a Next.js 15 App Router + strict TypeScript +
Tailwind CSS security operations console framed around a **Brushed Champagne Gold & Deep
Charcoal Hardware Architecture** and an **Interactive 3D Cartridge Apparatus**. Every metric,
graph edge, claim span, and audit trace originates from FastAPI `/api/v1` responses or
`/api/v1/ledger/stream` Server-Sent Events (SSE). When the backend is disconnected, the
console switches calmly to a subtle **`Uplink: Offline`** standby indicator rather than
displaying multi-panel red error walls.

## Topology & Proxy Architecture

```mermaid
flowchart LR
    Browser["Browser (Control Room :3000 · Three.js + Hardware Console)"]
    Browser -->|"Client Ed25519 signing (@noble/ed25519)"| ClientSign["Canonical JSON SHA-256 Digest (memory-only keys)"]
    ClientSign -->|"POST signed envelopes"| NextProxy["Next.js Runtime Proxy (/api/[...path], /health -> AEGIS_API_ORIGIN)"]
    Browser -->|"GET + EventSource SSE"| NextProxy
    NextProxy -->|"Loopback proxy or CORSMiddleware (:8000)"| API["FastAPI v1 + SSE /ledger/stream"]
    API --> SQLite[(SQLite WAL · Hash-Chained Ledger)]
```

## Stitch MCP Design System & Token Mapping

Generated via **Stitch MCP** (`stitch:create_design_system` + `stitch:update_design_system`,
project `projects/745825082659790365`, asset `assets/1197325173084267921`, display name
`"AegisMesh Champagne Gold Hardware & Obsidian Instrument"`) and mapped directly into CSS custom
properties in [globals.css](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/globals.css)
and [layout.tsx](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/layout.tsx):

| Design Role | Resolved Token | CSS Variable | Instrument Usage |
| :--- | :--- | :--- | :--- |
| Instrument Ground | `#0B0D10` (`#0C0E11`) | `--bg-ground` | Straight-on desktop viewport ground & recessed data wells |
| Recessed Instrument Bay | `#171B20` (`#111317` / `#1A1C1F`) | `--bg-bay` | KPI cards, agent/auction/audit bays, 3D hardware enclosure |
| Elevated Panel / Drawer | `#1F242B` (`#1E2023` / `#282A2D`) | `--bg-elevated` | Slide-over `InspectorDrawer`, hover rows, secondary menus |
| Brushed Champagne Gold | `#C7A978` (`#E4C491` highlight) | `--chassis-gold` | Outer hardware chassis trims, active view rail, focus rings, CTAs |
| Hairline Metallic Border | `rgba(199, 169, 120, 0.24)` | `--border-chassis` | Crisp hardware bay framing (`1px solid`) |
| Restrained Jade | `#34D399` (`#45DFA4`) | `--status-jade` | `OPERATIONAL`, `ACTIVE`, `PASS`, `VALID`, signed handoffs |
| Honey Amber | `#F59E0B` (`#FFBC66`) | `--status-honey` | `PROBATION`, `CHALLENGED`, retries, `Uplink: Offline` standby |
| Coral Red | `#EF4444` (`#FFB4AB` / `#93000A`) | `--status-coral` | `REVOKED`, `QUARANTINED`, `UNVERIFIED_PAIR`, `FROZEN (423)` |

Typography uses `Inter` / `Geist` (`14px`–`16px` body copy, `22px`–`28px` view headings) paired
with tabular `JetBrains Mono` strictly for hashes, agent/task IDs, offsets, and basis-point
scores, plus visible `2px solid #E4C491` focus rings across interactive elements.

## Blender 3D Assets & WebGL Apparatus (`AegisMeshWorld3D.tsx`)

- **Baked Hardware GLB Modules** (total payload **58,816 bytes < 150 KB**):
  - [aegis_core.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/aegis_core.glb):
    `336` vertices, `616` triangles, `41,956` bytes — brushed champagne-gold shield frame
    housing a deep charcoal cavity and **3 vertical blade cartridges** (`Scout`, `Verifier`,
    `Synthesizer`) with status LED strips.
  - [station_pedestal.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/station_pedestal.glb):
    `80` vertices, `156` triangles, `10,000` bytes — chamfered octagonal anodized dock
    platform with champagne brass rim collar.
  - [ledger_module.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/ledger_module.glb):
    `48` vertices, `88` triangles, `6,860` bytes — stackable obsidian/brass ledger cartridge.
- **Provenance**: Baked offline via local headless Blender **5.3.1** because `blender-mcp`
  (`localhost:9876`) was offline/outdated on the host (`expected protocol 23`). Normals are
  recalculated outward, transforms baked, and Draco disabled so `GLTFLoader` parses completely
  offline.
- **Hardware Apparatus & Fallback Rules**:
  - Central 3-blade Shield Core flanked by 4 clickable perimeter docks (**Registry**,
    **Discovery**, **Audit**, **Ledger**) joined via arched curved conduits and fiber-optic light
    pulses.
  - Optimized for Radeon Vega 8 / 6 GB RAM: DPR capped `<= 1.5`, procedural radial contact shadow
    (zero shadow map fillrate overhead), clamped `OrbitControls` polar angles (`0.48`–`1.12`
    rad), interactive **3D / 2D Schematic** toggle, `World3DErrorBoundary`,
    `webglcontextlost`/`webglcontextrestored` handlers, and `prefers-reduced-motion` compliance.

## Six Navigation Views & Hardened Flow Reconciliation

1. **Overview**: 4 live KPI bays (`OPERATIONAL` / `FROZEN`, Ledger head `#N / VALID`, Registered
   vs Online agents, Contract Audits), compact ~34% height interactive 3D hardware bay, concise
   Agent Registry table (`View details` opening `InspectorDrawer`), and tail-window Ledger
   Activity Feed (fetches `offset = max(0, head - 100)` so sequences beyond `#50` never get
   skipped before SSE attach).
2. **Agent Registry**: Full searchable/filterable directory separating Lifecycle and Presence,
   inline identity card, `View details` forensic drawer, and Capability Explorer.
3. **Discovery Auctions**: Candidate basis-point bar chart, deterministic 5-level tie-break
   banner, **Autonomous Team Plan** (`GET /api/v1/tasks/{task_id}/team`), ranked alternates, and
   `why_rejected` breakdown chips.
4. **Audit DAG & Memos**: React Flow `Scout -> Verifier -> Synthesizer` DAG, signed co-task
   receipts, `SIGNED HANDOFFS` vs `SIMULATION` indicator, side-by-side Risk Memorandum & Source
   Span Evidence (`missing_policy_flags` surfaced clearly), `INSUFFICIENT_EVIDENCE` callout, and
   an **expandable Signed Contract Submission Console** supporting partnerless autonomous team
   execution (`aegismesh.team.v1`).
5. **Trust & Governance**: EigenTrust graph (`UNVERIFIED_PAIR`, `SELF_CLUSTER_PENALTY`),
   `stake_locked <= stake_total` & reputation charts, quarantine/slash/defect ledger, and
   confirmable Operator Controls (visually secondary).
6. **Replay & Security Feed**: `/api/v1/trace/{task_id}/replay` verifier, horizontal state
   timeline, chronological trace table with click-to-inspect JSON metadata, and live SSE feed
   supporting `VERIFIED_WORK_DEFECT` and `AUDIT_TEAM_DISCOVERED` events.

## Local Loopback & CORS Configuration

- **Same-Origin Proxy (default)**: Start FastAPI (`make dev-demo` on `127.0.0.1:8000`) and
  Next.js (`make dev-ui` on `127.0.0.1:3000`). Requests to `/api/*` and `/health` are
  proxied at runtime via App Router route handlers (`frontend/src/app/api/[...path]/route.ts`
  and `frontend/src/app/health/route.ts`) using `AEGIS_API_ORIGIN`.
- **Direct Cross-Origin**: If setting `NEXT_PUBLIC_API_ORIGIN=http://127.0.0.1:8000`,
  `backend/app.py` restricts `CORSMiddleware` to `AEGIS_CORS_ORIGINS` (default
  `["http://127.0.0.1:3000", "http://localhost:3000"]`, exposing `X-Request-ID`).
