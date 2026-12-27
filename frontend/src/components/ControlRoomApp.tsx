"use client";

import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import {
  Activity,
  GitBranch,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Search,
  Shield,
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
  shortLabel: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { id: "registry", label: "Registry & Capabilities", shortLabel: "Registry", icon: Shield },
  { id: "auctions", label: "Discovery Auctions", shortLabel: "Auctions", icon: Scale },
  { id: "executions", label: "Audit DAG & Memos", shortLabel: "Audit DAG", icon: GitBranch },
  { id: "trust", label: "Trust, Stake & Governance", shortLabel: "Governance", icon: ShieldCheck },
  { id: "replay", label: "Replay & Security Feed", shortLabel: "Replay", icon: History },
];

export function ControlRoomApp() {
  const [activeTab, setActiveTab] = useState<TabId>("registry");
  const [railCollapsed, setRailCollapsed] = useState(false);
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
          ? `Backend error (${err.status} ${err.code}): ${err.message}`
          : "Backend API unreachable",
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

  // Auto-refresh summary telemetry when SSE sees significant state transitions.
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

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#080e19] text-[#dde2f2] lg:flex">
        {/* Sticky Collapsible Institutional Rail */}
        <aside
          aria-label="Primary Control Rail"
          className={`shrink-0 border-b border-[#3d494c]/55 bg-[#0d131f] transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between lg:border-b-0 lg:border-r ${
            railCollapsed ? "lg:w-[76px]" : "lg:w-[252px]"
          }`}
        >
          <div className="space-y-4 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <AegisCoreCanvas
                  frozen={Boolean(networkStatus?.frozen)}
                  connected={connected}
                  size="sm"
                />
                {!railCollapsed && (
                  <div className="min-w-0">
                    <p className="font-display truncate text-sm font-bold tracking-tight text-[#dde2f2]">
                      AegisMesh
                    </p>
                    <p className="font-mono text-[10px] tracking-widest text-[#2fd9f4]">
                      ZERO-TRUST CORE
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
                aria-expanded={!railCollapsed}
                onClick={() => setRailCollapsed((c) => !c)}
                className="hidden rounded-md border border-[#3d494c]/60 bg-[#161c27] p-1.5 text-[#bcc9cd] transition hover:border-[#2fd9f4]/60 hover:text-[#dde2f2] lg:inline-flex"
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
                    className={`relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-left font-mono text-xs font-medium transition-colors ${
                      selected
                        ? "text-[#dde2f2]"
                        : "text-[#869397] hover:bg-[#161c27] hover:text-[#bcc9cd]"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="rail-active-indicator"
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-lg border border-[#2fd9f4]/50 bg-[#2fd9f4]/12"
                      />
                    )}
                    <Icon
                      className={`relative z-10 h-4 w-4 shrink-0 ${
                        selected ? "text-[#2fd9f4]" : "text-[#869397]"
                      }`}
                    />
                    {!railCollapsed && <span className="relative z-10 truncate">{tab.label}</span>}
                  </button>
                );
              })}
            </nav>
          </div>

          {!railCollapsed && (
            <div className="hidden space-y-2 border-t border-[#3d494c]/55 p-3.5 font-mono text-[10px] lg:block">
              <div className="flex items-center justify-between text-[#bcc9cd]">
                <span className="flex items-center gap-1.5">
                  <Activity className="h-3 w-3 text-[#4edea3]" />
                  Ledger Head
                </span>
                <span className="tabular-nums text-[#2fd9f4]">
                  {ledgerHead ? `#${ledgerHead.sequence_number}` : "OFFLINE"}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#869397]">
                <span>Head Hash</span>
                <span>{shortHash(ledgerHead?.event_hash)}</span>
              </div>
              <div className="flex items-center justify-between text-[#869397]">
                <span>Auth Protocol</span>
                <span className="text-[#bcc9cd]">Ed25519 / Epoch</span>
              </div>
            </div>
          )}
        </aside>

        {/* Main Workspace Canvas */}
        <div className="min-w-0 flex-1">
          {/* Command Header */}
          <header className="sticky top-0 z-30 border-b border-[#3d494c]/55 bg-[#080e19]/90 px-4 py-2.5 backdrop-blur sm:px-6 lg:px-8">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[240px] flex-1 max-w-xl">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#869397]" />
                <input
                  type="search"
                  aria-label="Global command search"
                  placeholder="Command filter: agent ID, owner, task ID, or ledger event..."
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  className="w-full rounded-lg border border-[#3d494c]/70 bg-[#0d131f] py-1.5 pl-9 pr-8 font-mono text-xs text-[#dde2f2] placeholder:text-[#869397] focus:border-[#2fd9f4]/70 focus:outline-none"
                />
                {globalQuery && (
                  <button
                    type="button"
                    aria-label="Clear command search"
                    onClick={() => setGlobalQuery("")}
                    className="absolute right-2.5 top-2 text-[#869397] hover:text-[#dde2f2]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span className="rounded border border-[#3d494c]/60 bg-[#161c27] px-2 py-1 tabular-nums text-[#bcc9cd]">
                  Agents: {agents.length} · Tasks: {tasks.length}
                </span>
                {inspectedItem && (
                  <button
                    type="button"
                    onClick={() => setInspectedItem(null)}
                    className="rounded border border-[#2fd9f4]/40 bg-[#2fd9f4]/10 px-2.5 py-1 text-[#2fd9f4]"
                  >
                    Inspector Open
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
            />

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
