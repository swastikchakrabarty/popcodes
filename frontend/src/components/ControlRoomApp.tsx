"use client";

import { useCallback, useEffect, useState } from "react";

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
import { DiscoveryAuctionInspector } from "./DiscoveryAuctionInspector";
import { ExecutionDagAndContracts } from "./ExecutionDagAndContracts";
import { NetworkOverview } from "./NetworkOverview";
import { RegistryAndCapabilities } from "./RegistryAndCapabilities";
import { ReplayAndEventFeed } from "./ReplayAndEventFeed";
import { TrustAndGovernance } from "./TrustAndGovernance";

type TabId = "registry" | "auctions" | "executions" | "trust" | "replay";

const TABS: { id: TabId; label: string }[] = [
  { id: "registry", label: "Registry & Capabilities" },
  { id: "auctions", label: "Discovery Auctions" },
  { id: "executions", label: "Audit DAG & Memos" },
  { id: "trust", label: "Trust, Stake & Governance" },
  { id: "replay", label: "Replay & Security Feed" },
];

export function ControlRoomApp() {
  const [activeTab, setActiveTab] = useState<TabId>("registry");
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
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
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
        streamStatus={stream.status}
        malformedStreamCount={stream.malformedCount}
        onRefresh={() => void loadSnapshot()}
      />

      <nav
        aria-label="Control Room Views"
        role="tablist"
        className="flex flex-wrap gap-2 rounded-lg border border-slate-800 bg-[#0d131f] p-2"
      >
        {TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={selected}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md px-3.5 py-2 font-mono text-xs font-medium transition ${
                selected
                  ? "border border-cyan-500/60 bg-cyan-500/15 text-cyan-200"
                  : "border border-transparent text-slate-400 hover:border-slate-700 hover:text-slate-200"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div role="tabpanel" aria-label={activeTab}>
        {activeTab === "registry" && <RegistryAndCapabilities connected={connected} />}
        {activeTab === "auctions" && (
          <DiscoveryAuctionInspector connected={connected} tasks={tasks} />
        )}
        {activeTab === "executions" && (
          <ExecutionDagAndContracts
            connected={connected}
            frozen={Boolean(networkStatus?.frozen)}
            tasks={tasks}
            onMutated={() => void loadSnapshot()}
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
          />
        )}
      </div>
    </main>
  );
}

