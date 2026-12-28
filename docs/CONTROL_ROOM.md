# AegisMesh Control Room (Blender-First Hardware Console UI)

The AegisMesh Control Room (`frontend/`) is a Next.js 15 App Router + strict TypeScript +
Tailwind CSS security operations console framed around a **Precision-Machined Brushed Champagne
Gold (`#C7A978`) & Deep Recessed Obsidian (`#0B0D10`) Hardware Architecture** designed first in
live Blender 5.3.1 (`AegisMesh_Console`) and translated cleanly across all six views. Every
metric, review verification, contract finding, deposit balance, and audit log originates directly
from FastAPI `/api/v1` endpoints or `/api/v1/ledger/stream` Server-Sent Events (SSE). When the
backend is offline, the console surfaces a calm **`Disconnected`** standby status rather than
displaying giant multi-panel red error walls.

## Topology & Proxy Architecture

```mermaid
flowchart LR
    Browser["Browser (Control Room :3000 · Static Hardware Console + Dimensional Charts)"]
    Browser -->|"Client Ed25519 signing (@noble/ed25519)"| ClientSign["Canonical JSON SHA-256 Digest (memory-only keys)"]
    ClientSign -->|"POST signed envelopes"| NextProxy["Next.js Runtime Proxy (/api/[...path], /health -> AEGIS_API_ORIGIN)"]
    Browser -->|"GET + EventSource SSE"| NextProxy
    NextProxy -->|"Loopback proxy or CORSMiddleware (:8000)"| API["FastAPI v1 + SSE /ledger/stream"]
    API --> SQLite[(SQLite WAL · Audit Ledger)]
```

## Blender Source, Exported Assets & Stitch Design System

1. **Live Blender Source Scene**:
   [assets/blender/aegismesh_console.blend](file:///home/jiniii/Desktop/hackathon/popcodes/assets/blender/aegismesh_console.blend)
   (`Scene 'AegisMesh_Console'`, `128` beveled mesh parts, `4` tapered static luminous gold curve
   strands, `7` studio area lights, `3` cameras — `9,698` vertices, `9,740` faces, zero animations
   or drivers; unrelated `'Scene'` preserved intact).
2. **Optimized Exported Web Assets (`144.8 KB` total payload)**:
   - [studio_halo.webp](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/studio_halo.webp)
     (`18.7 KB`, `1920x1080`): Warm amber studio cyclorama halo and tapered static gold filaments
     rendered directly from Blender (`Camera_Front`).
   - [aegis_core.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/aegis_core.glb)
     (`8.6 KB`): Static beveled octagonal champagne-gold and jade hardware crest exported from
     `NavRail_Crest_Housing` + `NavRail_Crest_Core_Emblem`, rendered once cleanly in
     `AegisCoreCanvas.tsx` with zero `requestAnimationFrame` loops, ErrorBoundary recovery, and
     static SVG fallback when WebGL is unavailable.
   - [chart_cradle.glb](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/public/assets/chart_cradle.glb)
     (`117.5 KB`): Sculptural 3D chart housing geometry (`05_ChartBay_3D`) whose physical relief—3
     stepped lower terrace plinths, protruding left/right wing flanges, graduated Y-axis ticks,
     cantilevered X-axis caliper rail, and smoked-glass visor—is translated cleanly into
     `DimensionalChartStage` (`HardwarePrimitives.tsx`) around live data-driven Recharts visualizations.
3. **Stitch MCP Design System**:
   `stitch:create_design_system` + `stitch:update_design_system` (`projects/745825082659790365`,
   asset `assets/6380593891368353253` — `"AegisMesh Precision Champagne Hardware (Blender Derived)"`)
   mapped into [globals.css](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/globals.css)
   and [layout.tsx](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/layout.tsx):

| Design Role | Resolved Token | CSS Variable | Instrument Usage |
| :--- | :--- | :--- | :--- |
| Studio Stage & Recessed Well | `#0B0D10` | `--bg-ground` | Obsidian interior screens, table wells, chart cavities |
| Satin Graphite Bay | `#17191C` | `--bg-graphite` | Navigation rail, top bar, recessed modular bay housings |
| Elevated Inspector Surface | `#1E2127` | `--bg-elevated` | Slide-over `InspectorDrawer` & secondary action popovers |
| Brushed Champagne Gold | `#C7A978` (`#DFC38F` chamfer) | `--chassis-gold` | Outer hardware chassis, corner L-caps, axis rails, primary pads |
| Warm Amber Studio Halo | `#D99B48` | `--studio-amber` | Soft perimeter studio lighting & curved backdrop strands |
| Restrained Jade | `#34D399` | `--status-jade` | `OPERATIONAL`, `Verified`, `ACTIVE`, `PASS`, co-task handoffs |
| Honey Amber | `#F59E0B` | `--status-honey` | `PROBATION`, `CHALLENGED`, `INSUFFICIENT_EVIDENCE`, standby |
| Coral Red | `#EF4444` (`#FFB4AB` / `#93000A`) | `--status-coral` | `REVOKED`, `QUARANTINED`, `UNVERIFIED_PAIR`, `PAUSED (423)` |

## Six Customer-Friendly Navigation Views & Deliberate Removals

1. **Overview**: Displays System Health, Audit Ledger continuity (`Verified` + expandable record
   details), Registered/Online Agents, Contract Audit counts, a **Dimensional Chart Stage** (`Agent
   Trust & Security Collateral` plotting live trust scores and deposits), plain-English recent
   activity, and the Registered Agents roster with `View details`. *(Removed: circular spinning
   `AegisMeshWorld3D` orbital rings, Mini 3D On/Off toggle, and 2D Schematic toggle.)*
2. **Agents**: Searchable directory with availability/status/capability/organization/deposit filters,
   clear `View details` drawer inspection, and collapsible technical disclosures for Ed25519 keys,
   key epochs, scopes, and capability schema digests.
3. **Agent Selection**: Clear task selector, prominent **Selected Agent** card with plain-English
   **`Why selected`** rationale, dimensional candidate bar chart, ranked alternates, **`Why rejected`**
   explanations paired with machine reason codes, and submitted bids. For already completed or
   closed tasks, displays recorded execution roles cleanly via `/executions` without triggering spurious
   `409` calls against `/team`.
4. **Contract Audits**: Unified task toolbar with status and `New Contract Audit`, `INSUFFICIENT_EVIDENCE`
   refusal banner when zero clauses verify, side-by-side **Audit Report & Risk Summary** +
   **Verified Findings & Source Evidence**, ordered **Agent Handoff History** list with real signed
   receipts, and expandable signed contract submission console. *(Removed: upper React Flow `"Live
   Execution DAG & Receipt Chain"` node graph.)*
5. **Trust & Security**: Summary KPI pockets, side-by-side dimensional charts for **Security Deposit &
   Collateral** and **Trust Score History**, Peer Review Verifications explaining blocked unverified
   or same-organization pairs cleanly, Penalties & Restrictions list, and confirmable **Security
   Controls** (`Pause Network`, `Resume Network`, `Recalculate Trust Scores`, and checkbox-gated `Execute
   Kill Switch`). *(Removed: 9-node React Flow `"EigenTrust Relationship Graph & Stake Collateral"` diagram.)*
6. **Activity & Audit History**: Task selector with **`Verify Audit History`**, cryptographic proof
   pockets (Audit Ledger Integrity, Selection Replay, Handoff Receipt Proofs, Deterministic Replay
   Hash), horizontal lifecycle progression, human-readable activity log, and live SSE **Security Feed**.

## Runtime Console Issue Fixes

- Eliminated the Next.js DevTools `"1 Issue"` exception (`TypeError: Cannot read properties of
  undefined (reading 'x')` inside `AegisMeshWorld3DCanvas.useEffect.tick` ->
  `CatmullRomCurve3.getPointAt`) by removing `AegisMeshWorld3D.tsx` and making `AegisCoreCanvas`
  strictly single-frame static with zero animation loops.
- Added [icon.svg](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/icon.svg) and
  [route.ts](file:///home/jiniii/Desktop/hackathon/popcodes/frontend/src/app/favicon.ico/route.ts)
  so `/favicon.ico` and app icon probes return `200` cleanly instead of `404`.
- Guarded `GET /api/v1/tasks/{task_id}/team` behind live task statuses in `DiscoveryAuctionInspector`,
  eliminating spurious `409` console errors on historical completed audits.

## Local Loopback & CORS Configuration

- **Same-Origin Proxy (default)**: Start FastAPI (`make dev-demo` on `127.0.0.1:8000`) and
  Next.js (`make dev-ui` on `127.0.0.1:3000`). Requests to `/api/*` and `/health` are
  proxied at runtime via App Router route handlers (`frontend/src/app/api/[...path]/route.ts`
  and `frontend/src/app/health/route.ts`) using `AEGIS_API_ORIGIN`.
- **Direct Cross-Origin**: If setting `NEXT_PUBLIC_API_ORIGIN=http://127.0.0.1:8000`,
  `backend/app.py` restricts `CORSMiddleware` to `AEGIS_CORS_ORIGINS` (default
  `["http://127.0.0.1:3000", "http://localhost:3000"]`, exposing `X-Request-ID`).
