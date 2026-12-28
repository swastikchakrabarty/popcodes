"use client";

import {
  FilePlus2,
  FileText,
  History,
  LayoutDashboard,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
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
import { DiscoveryAuctionInspector } from "./DiscoveryAuctionInspector";
import { ExecutionDagAndContracts } from "./ExecutionDagAndContracts";
import { ChassisCorners } from "./HardwarePrimitives";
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
    subtitle: "System posture, agent trust overview, live activity, and registered roster",
    icon: LayoutDashboard,
  },
  {
    id: "registry",
    label: "Agents",
    subtitle: "Search registered agents, availability, trust standing, and capability leases",
    icon: Shield,
  },
  {
    id: "auctions",
    label: "Agent Selection",
    subtitle: "Transparent candidate ranking, why selected, and clear exclusion reasons",
    icon: Scale,
  },
  {
    id: "executions",
    label: "Contract Audits",
    subtitle: "Audit reports, verified clause findings, source evidence, and agent handoffs",
    icon: FileText,
  },
  {
    id: "trust",
    label: "Trust & Security",
    subtitle: "Collateral deposits, trust history, blocked reviews, penalties, and pause safeguards",
    icon: ShieldCheck,
  },
  {
    id: "replay",
    label: "Activity & Audit History",
    subtitle: "Verify audit history determinism and monitor live security events",
    icon: History,
  },
];

export function ControlRoomApp() {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [securityMenuOpen, setSecurityMenuOpen] = useState(false);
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
    <div className="min-h-screen px-2 py-2 sm:px-4 sm:py-3 lg:px-6 lg:py-4">
      {/* Precision-Machined Brushed Champagne-Gold Outer Hardware Chassis */}
      <div className="aegis-hardware-shell mx-auto max-w-[1720px]">
        <ChassisCorners />

        <div className="aegis-hardware-core min-h-[calc(100vh-2rem)] overflow-hidden lg:flex">
          {/* Unified Brushed-Graphite Navigation Rail */}
          <aside
            aria-label="Primary Control Rail"
            className={`shrink-0 border-b border-[#7A623F]/35 bg-[#121418] lg:sticky lg:top-0 lg:flex lg:max-h-screen lg:flex-col lg:justify-between lg:border-b-0 lg:border-r lg:border-r-[#7A623F]/35 ${
              railCollapsed ? "lg:w-[76px]" : "lg:w-[252px]"
            }`}
          >
            <div className="p-4">
              {/* Clean Open Brand Lockup (No redundant nested box) */}
              <div className="flex items-center justify-between gap-2 border-b border-[#F1EEE8]/8 pb-4">
                <div className="flex min-w-0 items-center gap-3">
                  <AegisCoreCanvas
                    frozen={Boolean(networkStatus?.frozen)}
                    connected={connected}
                    size="sm"
                  />
                  {!railCollapsed && (
                    <div className="min-w-0">
                      <p className="font-display truncate text-base font-semibold tracking-tight text-[#F1EEE8]">
                        AegisMesh
                      </p>
                      <p className="truncate text-xs text-[#C7A978]">Contract Risk Console</p>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  aria-label={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
                  aria-expanded={!railCollapsed}
                  onClick={() => setRailCollapsed((c) => !c)}
                  className="hidden shrink-0 rounded-md p-1.5 text-[#B9B7B0] hover:bg-white/[0.05] hover:text-[#F1EEE8] lg:inline-flex"
                >
                  {railCollapsed ? (
                    <PanelLeftOpen className="h-4 w-4" />
                  ) : (
                    <PanelLeftClose className="h-4 w-4" />
                  )}
                </button>
              </div>

              {/* Naturally Grouped Nav Entries — Only Active Entry Prominently Framed */}
              <nav
                aria-label="Control Room Views"
                role="tablist"
                className="mt-4 flex flex-wrap gap-1 lg:flex-col lg:gap-1"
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
                          ? "border border-[#C7A978]/50 bg-gradient-to-r from-[#221C14] to-[#171511] text-[#F1EEE8] shadow-[inset_0_1px_0_rgba(223,195,143,0.18),0_4px_12px_-4px_rgba(0,0,0,0.65)]"
                          : "border border-transparent text-[#B9B7B0] hover:bg-white/[0.03] hover:text-[#F1EEE8]"
                      }`}
                    >
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="h-4 w-1 shrink-0 rounded-full bg-[#DFC38F]"
                        />
                      )}
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          selected ? "text-[#DFC38F]" : "text-[#B9B7B0]"
                        }`}
                      />
                      {!railCollapsed && <span className="truncate">{tab.label}</span>}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Clean Integrated Footer Status (Zero extra box wrapper) */}
            <div className="hidden border-t border-[#F1EEE8]/8 px-5 py-4 lg:block">
              {railCollapsed ? (
                <div className="flex flex-col items-center gap-1.5">
                  <span
                    title={connected ? "Audit Ledger Verified" : "Standby"}
                    className={`h-2.5 w-2.5 rounded-full ${
                      networkStatus?.frozen
                        ? "bg-[#F87171]"
                        : connected && verification?.valid
                          ? "bg-[#34D399]"
                          : "bg-[#DCA85A]"
                    }`}
                  />
                  <span className="font-mono text-xs text-[#B9B7B0]">
                    {ledgerHead ? `#${ledgerHead.sequence_number}` : "v1"}
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[#F1EEE8]">
                    <span className="flex items-center gap-2 font-medium">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          networkStatus?.frozen
                            ? "bg-[#F87171]"
                            : connected && verification?.valid
                              ? "bg-[#34D399]"
                              : "bg-[#DCA85A]"
                        }`}
                      />
                      Audit Ledger
                    </span>
                    <span
                      className={`font-semibold ${
                        networkStatus?.frozen
                          ? "text-[#F87171]"
                          : connected && verification?.valid
                            ? "text-[#34D399]"
                            : "text-[#DCA85A]"
                      }`}
                    >
                      {ledgerHead
                        ? verification?.valid
                          ? "Verified"
                          : "Check Required"
                        : "Standby"}
                    </span>
                  </div>
                  <details className="font-mono text-xs text-[#B9B7B0]">
                    <summary className="cursor-pointer text-[#C7A978]">
                      Record {ledgerHead ? `#${ledgerHead.sequence_number}` : "—"} · Details
                    </summary>
                    <p className="mt-1 truncate text-[#F1EEE8]">
                      Hash: {shortHash(ledgerHead?.event_hash)}
                    </p>
                  </details>
                </div>
              )}
            </div>
          </aside>

          {/* Main Straight-On 16:9 Workspace Stage */}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="border-b border-[#F1EEE8]/8 bg-[#121418] px-5 py-4 sm:px-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F1EEE8]">
                    {activeMeta.label}
                  </h1>
                  <p className="mt-0.5 text-sm text-[#B9B7B0]">{activeMeta.subtitle}</p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative min-w-[235px] sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#B9B7B0]" />
                    <input
                      type="search"
                      aria-label="Global command search"
                      placeholder="Search agents, tasks..."
                      value={globalQuery}
                      onChange={(e) => setGlobalQuery(e.target.value)}
                      className="w-full rounded-lg border border-[#F1EEE8]/10 bg-[#0B0D10] py-1.5 pl-9 pr-8 text-sm text-[#F1EEE8] placeholder:text-[#B9B7B0]"
                    />
                    {globalQuery && (
                      <button
                        type="button"
                        aria-label="Clear command search"
                        onClick={() => setGlobalQuery("")}
                        className="absolute right-2.5 top-2 text-[#B9B7B0] hover:text-[#F1EEE8]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Discreet Text Connection Status */}
                  <span
                    className={`inline-flex items-center gap-1.5 px-1.5 py-1 text-xs font-medium ${
                      networkStatus?.frozen
                        ? "text-[#F87171]"
                        : connected
                          ? "text-[#34D399]"
                          : "text-[#DCA85A]"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        networkStatus?.frozen
                          ? "bg-[#F87171]"
                          : connected
                            ? "bg-[#34D399]"
                            : "bg-[#DCA85A]"
                      }`}
                    />
                    {connected
                      ? stream.status === "reconnecting"
                        ? "Reconnecting"
                        : "Connected"
                      : "Disconnected"}
                  </span>

                  <button
                    type="button"
                    onClick={openNewAuditComposer}
                    className="aegis-gold-pad inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    New Contract Audit
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setSecurityMenuOpen((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                        networkStatus?.frozen
                          ? "border-[#F87171]/50 bg-[#93000A]/35 text-[#F87171]"
                          : "border-[#F1EEE8]/12 bg-[#0B0D10] text-[#B9B7B0] hover:border-[#C7A978]/50 hover:text-[#F1EEE8]"
                      }`}
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Security Controls
                    </button>

                    {securityMenuOpen && (
                      <div className="aegis-elevated absolute right-0 z-40 mt-2 w-72 space-y-2.5 p-4 text-xs">
                        <div className="flex items-center justify-between border-b border-[#F1EEE8]/10 pb-2">
                          <span className="font-semibold text-[#F1EEE8]">Security Safeguards</span>
                          <ShieldAlert className="h-4 w-4 text-[#DCA85A]" />
                        </div>
                        <p className="text-xs leading-relaxed text-[#B9B7B0]">
                          Pause writes, recalculate trust standings, or revoke a compromised agent
                          with confirmed authorization.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSecurityMenuOpen(false);
                            setActiveTab("trust");
                          }}
                          className="w-full rounded-md bg-white/[0.04] px-3 py-2 text-left text-xs text-[#F1EEE8] hover:bg-white/[0.08]"
                        >
                          Open Pause &amp; Kill Switch Controls -&gt;
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSecurityMenuOpen(false);
                            setActiveTab("replay");
                          }}
                          className="w-full rounded-md bg-white/[0.03] px-3 py-2 text-left text-xs text-[#B9B7B0] hover:bg-white/[0.07] hover:text-[#F1EEE8]"
                        >
                          Open Audit History Verification -&gt;
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </header>

            <main className="flex-1 space-y-5 p-5 sm:p-7">
              <div key={activeTab} role="tabpanel" aria-label={activeTab}>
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
                    onNavigate={(target) => setActiveTab(target)}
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
              </div>
            </main>
          </div>
        </div>

        <InspectorDrawer item={inspectedItem} onClose={() => setInspectedItem(null)} />
      </div>
    </div>
  );
}
