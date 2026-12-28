"use client";

import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import {
  FilePlus2,
  GitBranch,
  History,
  LayoutDashboard,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { type ComponentType, useCallback, useEffect, useState } from "react";

import { aegisApi, ApiError } from "@/lib/api";
import { useLedgerStream } from "@/lib/stream";
import type {
  EventView,
  Head,
  HealthResponse,
  Listing,
  NetworkStatusView,
  TaskSpec,
  Verification,
} from "@/lib/types";
import { AegisCoreCanvas } from "./AegisCoreCanvas";
import { AegisMeshWorld3D, MiniDioramaToggle } from "./AegisMeshWorld3D";
import { DiscoveryAuctionInspector } from "./DiscoveryAuctionInspector";
import { ExecutionDagAndContracts } from "./ExecutionDagAndContracts";
import { InspectorDrawer, type InspectorItem } from "./InspectorDrawer";
import { NetworkOverview } from "./NetworkOverview";
import { RegistryAndCapabilities } from "./RegistryAndCapabilities";
import { ReplayAndEventFeed } from "./ReplayAndEventFeed";
import { shortHash } from "./StatusBadges";
import { TrustAndGovernance } from "./TrustAndGovernance";

type TabId = "overview" | "registry" | "auctions" | "executions" | "trust" | "replay";

const NAV_VIEWS: {
  id: TabId;
  label: string;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  {
    id: "overview",
    label: "Overview",
    subtitle: "Citadel posture, hardware bay apparatus, live roster, and ledger tail",
    icon: LayoutDashboard,
  },
  {
    id: "registry",
    label: "Agent Registry",
    subtitle: "Server-verified lifecycles, presence TTL, Ed25519 keys, and scope leases",
    icon: Shield,
  },
  {
    id: "auctions",
    label: "Discovery Auctions",
    subtitle: "Deterministic basis-point ranking, autonomous team plan, and rejection proofs",
    icon: Scale,
  },
  {
    id: "executions",
    label: "Audit DAG & Memos",
    subtitle: "Scout -> Verifier -> Synthesizer pipeline, span proofs, and signed handoffs",
    icon: GitBranch,
  },
  {
    id: "trust",
    label: "Trust & Governance",
    subtitle: "Receipt-backed EigenTrust graph, stake collateral, defects, and operator locks",
    icon: ShieldCheck,
  },
  {
    id: "replay",
    label: "Replay & Security Feed",
    subtitle: "Deterministic genesis hash-chain replay and live SSE security stream",
    icon: History,
  },
];

export function ControlRoomApp() {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [miniDiorama, setMiniDiorama] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [operatorMenuOpen, setOperatorMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [inspectedItem, setInspectedItem] = useState<InspectorItem | null>(null);

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [networkStatus, setNetworkStatus] = useState<NetworkStatusView | null>(null);
  const [ledgerHead, setLedgerHead] = useState<Head | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [agents, setAgents] = useState<Listing[]>([]);
  const [tasks, setTasks] = useState<TaskSpec[]>([]);
  const [initialEvents, setInitialEvents] = useState<EventView[]>([]);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [h, net, hd, ver, ag, tk] = await Promise.all([
        aegisApi.getHealth(),
        aegisApi.getNetworkStatus(),
        aegisApi.getLedgerHead(),
        aegisApi.verifyLedger(),
        aegisApi.searchAgents({ limit: 100, offset: 0 }),
        aegisApi.listTasks({ limit: 100, offset: 0 }),
      ]);
      // Fetch newest tail window from ledger head so events above sequence #50 are never skipped.
      const tailOffset = Math.max(0, hd.sequence_number - 100);
      const ev = await aegisApi.getLedgerEvents(100, tailOffset);

      setHealth(h);
      setNetworkStatus(net);
      setLedgerHead(hd);
      setVerification(ver);
      setAgents(ag.items);
      setTasks(tk.items);
      setInitialEvents([...ev.items].sort((a, b) => b.sequence_number - a.sequence_number));
      setConnected(true);
    } catch (err) {
      setConnected(false);
      setErrorMessage(
        err instanceof ApiError
          ? `Backend (${err.status} ${err.code}): ${err.message}`
          : "Awaiting local API server",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const afterSeq = initialEvents.reduce(
    (max, item) => Math.max(max, item.sequence_number),
    ledgerHead?.sequence_number ?? 0,
  );
  const stream = useLedgerStream({
    enabled: connected,
    initialEvents,
    afterSequence: afterSeq,
  });

  const latestSeq = stream.events[0]?.sequence_number ?? 0;
  useEffect(() => {
    if (!connected || latestSeq === 0 || latestSeq <= (ledgerHead?.sequence_number ?? 0)) return;
    const latestType = stream.events[0]?.event_type ?? "";
    if (
      latestType.includes("FROZEN") ||
      latestType.includes("KILLED") ||
      latestType.includes("SLASH") ||
      latestType.includes("DEFECT") ||
      latestType.includes("COMPLETED") ||
      latestType.includes("TRUST")
    ) {
      void loadSnapshot();
    }
  }, [connected, latestSeq, ledgerHead?.sequence_number, stream.events, loadSnapshot]);

  function openNewAuditComposer() {
    setActiveTab("executions");
    setComposerExpanded(true);
    if (typeof document !== "undefined") {
      setTimeout(() => {
        const el = document.getElementById("contract-submission-console");
        if (el && typeof el.scrollIntoView === "function") {
          el.scrollIntoView({ behavior: "smooth" });
        }
      }, 120);
    }
  }

  const activeMeta = NAV_VIEWS.find((v) => v.id === activeTab) ?? NAV_VIEWS[0];

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#0B0D10] text-[#EEF2F6] lg:flex">
        {/* Sticky Brushed-Chassis Left Navigation Rail */}
        <aside
          aria-label="Primary Control Rail"
          className={`aegis-bay shrink-0 rounded-none border-b border-t-0 border-l-0 border-[#C7A978]/25 transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between lg:border-b-0 lg:border-r ${
            railCollapsed ? "lg:w-[76px]" : "lg:w-[256px]"
          }`}
        >
          <div className="space-y-5 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <AegisCoreCanvas
                  frozen={Boolean(networkStatus?.frozen)}
                  connected={connected}
                  size="sm"
                />
                {!railCollapsed && (
                  <div className="min-w-0">
                    <p className="font-display text-base font-semibold tracking-tight text-[#EEF2F6]">
                      AegisMesh
                    </p>
                    <p className="font-mono text-xs text-[#C7A978]">Security Console</p>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
                aria-expanded={!railCollapsed}
                onClick={() => setRailCollapsed((c) => !c)}
                className="hidden shrink-0 rounded-lg border border-[#C7A978]/30 bg-[#0B0D10] p-1.5 text-[#9AA4B2] transition hover:border-[#E4C491] hover:text-[#EEF2F6] lg:inline-flex"
              >
                {railCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>

            <nav
              aria-label="Control Room Views"
              role="tablist"
              className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-1"
            >
              {NAV_VIEWS.map((tab) => {
                const selected = activeTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={selected}
                    type="button"
                    title={tab.label}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                      selected
                        ? "text-[#EEF2F6]"
                        : "text-[#9AA4B2] hover:bg-[#1F242B] hover:text-[#EEF2F6]"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="rail-active-indicator"
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-lg border border-[#C7A978]/55 bg-[#C7A978]/14"
                      />
                    )}
                    <Icon
                      className={`relative z-10 h-4 w-4 shrink-0 ${
                        selected ? "text-[#E4C491]" : "text-[#9AA4B2]"
                      }`}
                    />
                    {!railCollapsed && <span className="relative z-10">{tab.label}</span>}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Unclipped Footer Ledger Integrity Badge */}
          <div className="hidden border-t border-[#C7A978]/20 px-4 py-3.5 lg:block">
            {railCollapsed ? (
              <div className="flex flex-col items-center gap-1.5">
                <span
                  title={connected ? "Uplink Live" : "Uplink Offline"}
                  className={`h-2.5 w-2.5 rounded-full ${
                    networkStatus?.frozen
                      ? "bg-[#EF4444]"
                      : connected && verification?.valid
                        ? "bg-[#34D399]"
                        : "bg-[#F59E0B]"
                  }`}
                />
                <span className="font-mono text-xs text-[#9AA4B2]">
                  {ledgerHead ? `#${ledgerHead.sequence_number}` : "v1"}
                </span>
              </div>
            ) : (
              <div className="space-y-2 font-mono text-xs">
                <div className="flex items-center justify-between gap-2 text-[#EEF2F6]">
                  <span className="flex items-center gap-2">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        networkStatus?.frozen
                          ? "bg-[#EF4444]"
                          : connected && verification?.valid
                            ? "bg-[#34D399]"
                            : "bg-[#F59E0B]"
                      }`}
                    />
                    LEDGER
                  </span>
                  <span className="tabular-nums text-[#E4C491]">
                    {ledgerHead
                      ? `#${ledgerHead.sequence_number} ${verification?.valid ? "VALID" : "CHECK"}`
                      : "STANDBY"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#9AA4B2]">
                  <span>Digest</span>
                  <span className="tabular-nums text-[#EEF2F6]">
                    {shortHash(ledgerHead?.event_hash)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2 py-0.5 text-xs text-[#C7A978]">
                    Ed25519 · Epoch
                  </span>
                  <span className="text-xs text-[#9AA4B2]">Phase 1–6</span>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Main 1920x1080 Straight-On Workspace */}
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 border-b border-[#C7A978]/20 bg-[#0B0D10]/95 px-4 py-3 backdrop-blur-sm sm:px-6 lg:px-8">
            <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EEF2F6]">
                  {activeMeta.label}
                </h1>
                <p className="text-sm text-[#9AA4B2]">{activeMeta.subtitle}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[230px] sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#9AA4B2]" />
                  <input
                    type="search"
                    aria-label="Global command search"
                    placeholder="Filter agent, owner, task, event..."
                    value={globalQuery}
                    onChange={(e) => setGlobalQuery(e.target.value)}
                    className="w-full rounded-lg border border-[#C7A978]/30 bg-[#171B20] py-1.5 pl-9 pr-8 font-mono text-xs text-[#EEF2F6] placeholder:text-[#9AA4B2]"
                  />
                  {globalQuery && (
                    <button
                      type="button"
                      aria-label="Clear command search"
                      onClick={() => setGlobalQuery("")}
                      className="absolute right-2.5 top-2 text-[#9AA4B2] hover:text-[#EEF2F6]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {activeTab !== "overview" && (
                  <MiniDioramaToggle
                    enabled={miniDiorama}
                    onToggle={() => setMiniDiorama((m) => !m)}
                  />
                )}

                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 font-mono text-xs ${
                    connected
                      ? "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
                      : "border-[#F59E0B]/45 bg-[#171B20] text-[#F59E0B]"
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" />
                  {connected ? `SSE: ${stream.status.toUpperCase()}` : "Uplink: Offline"}
                </span>

                <button
                  type="button"
                  onClick={openNewAuditComposer}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4C491]/70 bg-[#C7A978] px-3.5 py-1.5 text-sm font-semibold text-[#0B0D10] transition hover:bg-[#E4C491]"
                >
                  <FilePlus2 className="h-4 w-4" />
                  New Contract Audit
                </button>

                {/* Operator controls kept visually secondary and confirmable */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOperatorMenuOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                      networkStatus?.frozen
                        ? "border-[#EF4444]/60 bg-[#93000A]/40 text-[#FFB4AB]"
                        : "border-[#EEF2F6]/15 bg-[#171B20] text-[#9AA4B2] hover:border-[#C7A978]/50 hover:text-[#EEF2F6]"
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Operator
                  </button>

                  {operatorMenuOpen && (
                    <div className="aegis-elevated absolute right-0 mt-2 w-72 space-y-2.5 p-3.5 text-xs shadow-2xl">
                      <div className="flex items-center justify-between border-b border-[#EEF2F6]/10 pb-2">
                        <span className="font-semibold text-[#EEF2F6]">Operator Controls</span>
                        <ShieldAlert className="h-4 w-4 text-[#F59E0B]" />
                      </div>
                      <p className="text-xs text-[#9AA4B2]">
                        Requires confirmable client-side `aegismesh.operator.v1` Ed25519 signature.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setOperatorMenuOpen(false);
                          setActiveTab("trust");
                        }}
                        className="w-full rounded border border-[#C7A978]/35 bg-[#0B0D10] px-3 py-2 text-left text-xs text-[#EEF2F6] hover:border-[#E4C491]"
                      >
                        Open Freeze / Kill Switch Bay -&gt;
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOperatorMenuOpen(false);
                          setActiveTab("replay");
                        }}
                        className="w-full rounded border border-[#EEF2F6]/12 bg-[#0B0D10] px-3 py-2 text-left text-xs text-[#9AA4B2] hover:text-[#EEF2F6]"
                      >
                        Verify Ledger &amp; Trace Replay -&gt;
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </header>

          <main className="mx-auto max-w-[1640px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
            {activeTab !== "overview" && miniDiorama && (
              <div className="aegis-chassis p-2">
                <AegisMeshWorld3D
                  compact
                  connected={connected}
                  frozen={Boolean(networkStatus?.frozen)}
                  agents={agents}
                  tasks={tasks}
                  events={stream.events}
                  ledgerHead={ledgerHead}
                  onSelectStation={(st) => setActiveTab(st)}
                />
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                role="tabpanel"
                aria-label={activeTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.14 }}
              >
                {activeTab === "overview" && (
                  <NetworkOverview
                    connected={connected}
                    loading={loading}
                    errorMessage={errorMessage}
                    health={health}
                    networkStatus={networkStatus}
                    ledgerHead={ledgerHead}
                    verification={verification}
                    agents={agents}
                    tasks={tasks}
                    events={stream.events}
                    streamStatus={stream.status}
                    malformedStreamCount={stream.malformedCount}
                    globalQuery={globalQuery}
                    onRefresh={() => void loadSnapshot()}
                    onSelectStation={(st) => setActiveTab(st)}
                    onInspectItem={setInspectedItem}
                  />
                )}
                {activeTab === "registry" && (
                  <RegistryAndCapabilities
                    connected={connected}
                    globalQuery={globalQuery}
                    onInspectItem={setInspectedItem}
                  />
                )}
                {activeTab === "auctions" && (
                  <DiscoveryAuctionInspector
                    connected={connected}
                    tasks={tasks}
                    globalQuery={globalQuery}
                    onInspectItem={setInspectedItem}
                  />
                )}
                {activeTab === "executions" && (
                  <ExecutionDagAndContracts
                    connected={connected}
                    frozen={Boolean(networkStatus?.frozen)}
                    tasks={tasks}
                    defaultComposerOpen={composerExpanded}
                    onMutated={() => void loadSnapshot()}
                    onInspectItem={setInspectedItem}
                  />
                )}
                {activeTab === "trust" && (
                  <TrustAndGovernance
                    connected={connected}
                    agents={agents}
                    networkStatus={networkStatus}
                    onMutated={() => void loadSnapshot()}
                    onInspectItem={setInspectedItem}
                  />
                )}
                {activeTab === "replay" && (
                  <ReplayAndEventFeed
                    connected={connected}
                    tasks={tasks}
                    events={stream.events}
                    streamStatus={stream.status}
                    malformedCount={stream.malformedCount}
                    lastHeartbeatSeq={stream.lastHeartbeatSeq}
                    globalQuery={globalQuery}
                    onInspectItem={setInspectedItem}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <InspectorDrawer item={inspectedItem} onClose={() => setInspectedItem(null)} />
      </div>
    </MotionConfig>
  );
}
