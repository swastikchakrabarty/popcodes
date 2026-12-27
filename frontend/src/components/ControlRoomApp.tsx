"use client";

import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import {
  FilePlus2,
  GitBranch,
  History,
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

type TabId = "registry" | "auctions" | "executions" | "trust" | "replay";

const TABS: {
  id: TabId;
  label: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { id: "registry", label: "Registry & Capabilities", icon: Shield },
  { id: "auctions", label: "Discovery Auctions", icon: Scale },
  { id: "executions", label: "Audit DAG & Memos", icon: GitBranch },
  { id: "trust", label: "Trust, Stake & Governance", icon: ShieldCheck },
  { id: "replay", label: "Replay & Security Feed", icon: History },
];

export function ControlRoomApp() {
  const [activeTab, setActiveTab] = useState<TabId>("registry");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [miniDiorama, setMiniDiorama] = useState(false);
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
      const [h, net, hd, ver, ag, tk, ev] = await Promise.all([
        aegisApi.getHealth(),
        aegisApi.getNetworkStatus(),
        aegisApi.getLedgerHead(),
        aegisApi.verifyLedger(),
        aegisApi.searchAgents({ limit: 100, offset: 0 }),
        aegisApi.listTasks({ limit: 100, offset: 0 }),
        aegisApi.getLedgerEvents(50, 0),
      ]);
      setHealth(h);
      setNetworkStatus(net);
      setLedgerHead(hd);
      setVerification(ver);
      setAgents(ag.items);
      setTasks(tk.items);
      setInitialEvents(ev.items);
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
      latestType.includes("COMPLETED") ||
      latestType.includes("TRUST")
    ) {
      void loadSnapshot();
    }
  }, [connected, latestSeq, ledgerHead?.sequence_number, stream.events, loadSnapshot]);

  function openNewAuditComposer() {
    setActiveTab("executions");
    if (typeof document !== "undefined") {
      setTimeout(() => {
        document.getElementById("contract-submission-console")?.scrollIntoView({ behavior: "smooth" });
      }, 120);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen text-[#e8e1dd] lg:flex">
        {/* Sticky Collapsible Warm Smoked-Glass Left Sidebar */}
        <aside
          aria-label="Primary Control Rail"
          className={`aegis-glass shrink-0 rounded-none border-b border-t-0 border-l-0 border-[rgba(255,232,198,0.10)] transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between lg:border-b-0 lg:border-r ${
            railCollapsed ? "lg:w-[78px]" : "lg:w-[268px]"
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
                    <p className="font-display text-sm font-bold tracking-tight text-[#e8e1dd]">
                      AegisMesh
                    </p>
                    <p className="font-mono text-[10px] tracking-widest text-[#f5b971]">
                      CITADEL CONTROL
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
                aria-expanded={!railCollapsed}
                onClick={() => setRailCollapsed((c) => !c)}
                className="hidden shrink-0 rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#1d1b19]/80 p-1.5 text-[#d7c3b2] transition hover:border-[#f5b971]/55 hover:text-[#ffddb8] lg:inline-flex"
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
              className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-1.5"
            >
              {TABS.map((tab) => {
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
                    className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-left font-mono text-xs font-medium transition-colors ${
                      selected
                        ? "text-[#ffddb8]"
                        : "text-[#9f8e7e] hover:bg-[#1d1b19]/70 hover:text-[#e8e1dd]"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="rail-active-indicator"
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-xl border border-[#f5b971]/45 bg-[#f5b971]/12 shadow-[0_0_24px_-8px_rgba(245,185,113,0.45)]"
                      />
                    )}
                    <Icon
                      className={`relative z-10 h-4 w-4 shrink-0 ${
                        selected ? "text-[#f5b971]" : "text-[#9f8e7e]"
                      }`}
                    />
                    {!railCollapsed && <span className="relative z-10 leading-snug">{tab.label}</span>}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Unclipped Footer Protocol Telemetry */}
          <div className="hidden border-t border-[rgba(255,232,198,0.10)] px-4 py-3.5 lg:block">
            {railCollapsed ? (
              <div className="flex flex-col items-center gap-2">
                <span
                  title={connected ? "Uplink Live" : "Uplink Offline"}
                  className={`h-2.5 w-2.5 rounded-full ${
                    networkStatus?.frozen
                      ? "bg-[#f87171]"
                      : connected
                        ? "bg-[#34d399]"
                        : "bg-[#f5b971]"
                  }`}
                />
                <span className="font-mono text-[9px] text-[#9f8e7e]">v1</span>
              </div>
            ) : (
              <div className="space-y-2.5 font-mono text-[11px]">
                <div className="flex items-center justify-between gap-2 text-[#d7c3b2]">
                  <span className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        networkStatus?.frozen
                          ? "bg-[#f87171]"
                          : connected
                            ? "bg-[#34d399]"
                            : "bg-[#f5b971]"
                      }`}
                    />
                    Ledger Head
                  </span>
                  <span className="tabular-nums text-[#f5b971]">
                    {ledgerHead ? `#${ledgerHead.sequence_number}` : "Standby"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#9f8e7e]">
                  <span>Head Digest</span>
                  <span className="tabular-nums text-[#d7c3b2]">
                    {shortHash(ledgerHead?.event_hash)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="rounded-full border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 px-2.5 py-0.5 text-[10px] text-[#f5b971]">
                    Ed25519 · Epoch
                  </span>
                  <span className="text-[10px] text-[#9f8e7e]">Phase 1–6</span>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Main Workspace Canvas */}
        <div className="min-w-0 flex-1">
          {/* Floating Glass Command Header */}
          <header className="sticky top-0 z-30 px-4 pt-3 sm:px-6 lg:px-8">
            <div className="aegis-glass mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
              <div className="relative min-w-[210px] flex-1 max-w-lg">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#9f8e7e]" />
                <input
                  type="search"
                  aria-label="Global command search"
                  placeholder="Command filter: agent ID, owner, task ID, or event..."
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  className="w-full rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/80 py-1.5 pl-9 pr-8 font-mono text-xs text-[#e8e1dd] placeholder:text-[#9f8e7e] focus:border-[#f5b971]/60 focus:outline-none"
                />
                {globalQuery && (
                  <button
                    type="button"
                    aria-label="Clear command search"
                    onClick={() => setGlobalQuery("")}
                    className="absolute right-2.5 top-2 text-[#9f8e7e] hover:text-[#e8e1dd]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <MiniDioramaToggle enabled={miniDiorama} onToggle={() => setMiniDiorama((m) => !m)} />

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                    connected
                      ? "border-[#34d399]/40 bg-[#34d399]/10 text-[#6ee7b7]"
                      : "border-[#f5b971]/40 bg-[#292017]/80 text-[#ffddb8]"
                  }`}
                >
                  <Radio className="h-3 w-3" />
                  {connected ? "SSE Pulse" : "Uplink: Offline"}
                </span>

                <button
                  type="button"
                  onClick={openNewAuditComposer}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#f5b971]/50 bg-[#f5b971]/15 px-3 py-1 font-medium text-[#ffddb8] transition hover:bg-[#f5b971]/25"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  New Contract Audit
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOperatorMenuOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 font-medium transition ${
                      networkStatus?.frozen
                        ? "border-[#f87171]/60 bg-[#93000a]/45 text-[#fecaca]"
                        : "border-[rgba(255,232,198,0.14)] bg-[#1d1b19]/85 text-[#d7c3b2] hover:border-[#f87171]/55 hover:text-[#fecaca]"
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Operator Controls
                  </button>

                  {operatorMenuOpen && (
                    <div className="aegis-glass-elevated absolute right-0 mt-2 w-64 space-y-2 p-3 text-xs shadow-2xl">
                      <div className="flex items-center justify-between border-b border-[rgba(255,232,198,0.10)] pb-2">
                        <span className="font-semibold text-[#e8e1dd]">Governance Menu</span>
                        <ShieldAlert className="h-3.5 w-3.5 text-[#f87171]" />
                      </div>
                      <p className="text-[11px] text-[#9f8e7e]">
                        Requires client-side `aegismesh.operator.v1` Ed25519 signature.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setOperatorMenuOpen(false);
                          setActiveTab("trust");
                        }}
                        className="w-full rounded-lg border border-[#f87171]/45 bg-[#93000a]/30 px-2.5 py-1.5 text-left text-[11px] text-[#fecaca] hover:bg-[#93000a]/50"
                      >
                        Open Freeze / Kill Switch Panel -&gt;
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOperatorMenuOpen(false);
                          setActiveTab("replay");
                        }}
                        className="w-full rounded-lg border border-[rgba(255,232,198,0.12)] bg-[#141210]/70 px-2.5 py-1.5 text-left text-[11px] text-[#d7c3b2] hover:border-[#f5b971]/45"
                      >
                        Inspect Live Security Feed -&gt;
                      </button>
                    </div>
                  )}
                </div>

                {inspectedItem && (
                  <button
                    type="button"
                    onClick={() => setInspectedItem(null)}
                    className="rounded-full border border-[#f5b971]/45 bg-[#f5b971]/12 px-2.5 py-1 text-[#ffddb8]"
                  >
                    Drawer Open
                  </button>
                )}
              </div>
            </div>
          </header>

          <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 lg:px-8">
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
              onRefresh={() => void loadSnapshot()}
              onSelectStation={(st) => setActiveTab(st)}
            />

            {miniDiorama && (
              <div className="aegis-glass p-2">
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
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
              >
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
