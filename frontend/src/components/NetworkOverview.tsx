"use client";

import { Activity, AlertTriangle, Database, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";

import type { StreamStatus } from "@/lib/stream";
import type {
  EventView,
  Head,
  HealthResponse,
  Listing,
  NetworkStatusView,
  TaskSpec,
  Verification,
} from "@/lib/types";
import { formatMs, shortHash } from "./StatusBadges";

interface NetworkOverviewProps {
  connected: boolean;
  loading: boolean;
  errorMessage: string | null;
  health: HealthResponse | null;
  networkStatus: NetworkStatusView | null;
  ledgerHead: Head | null;
  verification: Verification | null;
  agents: Listing[];
  tasks: TaskSpec[];
  events?: EventView[];
  streamStatus: StreamStatus;
  malformedStreamCount: number;
  onRefresh: () => void;
}

const STREAM_BADGE: Record<StreamStatus, string> = {
  live: "border-[#4edea3]/45 bg-[#4edea3]/10 text-[#4edea3]",
  connecting: "border-[#2fd9f4]/45 bg-[#2fd9f4]/10 text-[#2fd9f4]",
  reconnecting: "border-[#ffb95f]/45 bg-[#ffb95f]/10 text-[#ffb95f]",
  disconnected: "border-[#ffb4ab]/50 bg-[#93000a]/35 text-[#ffb4ab]",
};

function KpiSparkline({
  data,
  color,
  id,
}: {
  data: Array<{ idx: number; val: number }>;
  color: string;
  id: string;
}) {
  if (data.length < 2) {
    return (
      <div className="mt-2 flex h-7 items-center border-t border-dashed border-[#3d494c]/40 pt-1 font-mono text-[10px] text-[#869397]">
        {data.length === 1 ? `1 data point (${data[0].val})` : "Awaiting series telemetry"}
      </div>
    );
  }
  return (
    <div className="mt-2 h-8 w-full">
      <ResponsiveContainer width="100%" height={32}>
        <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.35} />
              <stop offset="95%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="val"
            stroke={color}
            strokeWidth={1.6}
            fill={`url(#${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function NetworkOverview({
  connected,
  loading,
  errorMessage,
  health,
  networkStatus,
  ledgerHead,
  verification,
  agents,
  tasks,
  events = [],
  streamStatus,
  malformedStreamCount,
  onRefresh,
}: NetworkOverviewProps) {
  const onlineAgents = agents.filter(
    (a) => a.availability === "ONLINE" || a.availability === "BUSY",
  ).length;
  const revokedOrQuarantined = agents.filter(
    (a) => a.status === "REVOKED" || a.status === "QUARANTINED",
  ).length;
  const probationAgents = agents.filter((a) => a.status === "PROBATION").length;
  const activeTasks = tasks.filter((t) =>
    ["OPEN", "BIDDING", "ASSIGNED", "IN_PROGRESS"].includes(t.status),
  ).length;
  const completedTasks = tasks.filter((t) => t.status === "COMPLETED").length;

  // Real telemetry series strictly derived from live API responses.
  const trustSeries = connected
    ? agents.slice(0, 12).map((a, idx) => ({ idx, val: a.reputation }))
    : [];
  const stakeSeries = connected
    ? agents.slice(0, 12).map((a, idx) => ({ idx, val: a.available_stake }))
    : [];
  const ledgerSeries = connected
    ? [...events]
        .slice(0, 12)
        .reverse()
        .map((e, idx) => ({ idx, val: e.sequence_number }))
    : [];
  const taskSeries = connected
    ? tasks.slice(0, 12).map((t, idx) => ({ idx, val: t.priority }))
    : [];

  return (
    <section aria-label="Network Overview" className="space-y-3">
      <div className="aegis-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2fd9f4]/40 bg-[#2fd9f4]/10 text-[#2fd9f4]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base font-semibold tracking-tight text-[#dde2f2]">
                AegisMesh Control Room
              </h1>
              <span className="rounded border border-[#3d494c]/70 bg-[#080e19] px-1.5 py-0.5 font-mono text-[10px] text-[#bcc9cd]">
                v1 / PHASE 1-6
              </span>
            </div>
            <p className="text-xs text-[#869397]">
              {connected && health
                ? `Connected to ${health.service} (${health.status})`
                : "Disconnected / No Data"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs ${STREAM_BADGE[streamStatus]}`}
          >
            <Activity className="h-3.5 w-3.5" />
            SSE: {streamStatus.toUpperCase()}
            {malformedStreamCount > 0 ? ` (${malformedStreamCount} dropped)` : ""}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#3d494c]/70 bg-[#1a202b] px-3 py-1.5 text-xs font-medium text-[#dde2f2] transition hover:border-[#2fd9f4]/60 hover:text-[#a2eeff] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Telemetry
          </button>
        </div>
      </div>

      {!connected && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-[#ffb4ab]/45 bg-[#93000a]/25 px-4 py-3 text-[#ffdad6]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ffb4ab]" />
          <div className="text-xs">
            <p className="font-semibold">Disconnected / No Data</p>
            <p className="mt-0.5 text-[#ffb4ab]/90">
              {errorMessage ??
                "FastAPI backend did not respond. Start `make dev` or set AEGIS_API_ORIGIN; no synthetic fallback data is shown."}
            </p>
          </div>
        </div>
      )}

      {networkStatus?.frozen && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#ffb4ab]/70 bg-[#93000a]/40 px-4 py-3 text-[#ffdad6]"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#ffb4ab]" />
            <div>
              <p className="font-mono text-xs font-bold tracking-wider text-[#ffdad6]">
                NETWORK FROZEN BY OPERATOR GOVERNANCE (HTTP 423 ON WRITES)
              </p>
              <p className="mt-0.5 text-xs text-[#ffb4ab]">
                Reason: {networkStatus.reason ?? "Emergency containment"} · By{" "}
                <span className="font-mono">{networkStatus.updated_by ?? "operator"}</span> ·{" "}
                {formatMs(networkStatus.updated_at)}
              </p>
            </div>
          </div>
          <span className="rounded border border-[#ffb4ab]/50 bg-[#080e19]/60 px-2.5 py-1 font-mono text-[11px] text-[#ffdad6]">
            READ FORENSICS ACTIVE
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="aegis-panel p-3.5">
          <div className="flex items-center justify-between text-xs text-[#bcc9cd]">
            <span>Governance State</span>
            <ShieldAlert className="h-4 w-4 text-[#869397]" />
          </div>
          <p
            className={`mt-1.5 font-mono text-lg font-semibold tabular-nums ${
              !connected || !networkStatus
                ? "text-[#869397]"
                : networkStatus.frozen
                  ? "text-[#ffb4ab]"
                  : "text-[#4edea3]"
            }`}
          >
            {!connected || !networkStatus
              ? "Disconnected / No Data"
              : networkStatus.frozen
                ? "FROZEN (423)"
                : "OPERATIONAL"}
          </p>
          <p className="mt-1 truncate text-xs text-[#869397]">
            {networkStatus?.reason ? `Last action: ${networkStatus.reason}` : "No active incident lock"}
          </p>
          <KpiSparkline data={stakeSeries} color="#ffb95f" id="kpiStakeGrad" />
        </div>

        <div className="aegis-panel p-3.5">
          <div className="flex items-center justify-between text-xs text-[#bcc9cd]">
            <span>Hash-Chained Ledger</span>
            <Database className="h-4 w-4 text-[#869397]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#dde2f2]">
            {!connected || !ledgerHead
              ? "Disconnected / No Data"
              : `Seq #${ledgerHead.sequence_number}`}
          </p>
          <p className="mt-1 truncate font-mono text-xs text-[#869397]">
            {verification
              ? verification.valid
                ? `VALID (${verification.verified_count} verified) · ${shortHash(ledgerHead?.event_hash)}`
                : `BROKEN @ #${verification.first_invalid ?? "?"}`
              : "Chain unverified"}
          </p>
          <KpiSparkline data={ledgerSeries} color="#2fd9f4" id="kpiLedgerGrad" />
        </div>

        <div className="aegis-panel p-3.5">
          <div className="flex items-center justify-between text-xs text-[#bcc9cd]">
            <span>Registered Agents</span>
            <Activity className="h-4 w-4 text-[#869397]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#dde2f2]">
            {!connected ? "Disconnected / No Data" : `${onlineAgents} / ${agents.length} online`}
          </p>
          <p className="mt-1 font-mono text-xs text-[#869397]">
            {connected
              ? `Probation: ${probationAgents} · Quarantined/Revoked: ${revokedOrQuarantined}`
              : "Awaiting registry telemetry"}
          </p>
          <KpiSparkline data={trustSeries} color="#4edea3" id="kpiTrustGrad" />
        </div>

        <div className="aegis-panel p-3.5">
          <div className="flex items-center justify-between text-xs text-[#bcc9cd]">
            <span>Contract Tasks</span>
            <ShieldCheck className="h-4 w-4 text-[#869397]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#dde2f2]">
            {!connected ? "Disconnected / No Data" : `${tasks.length} total`}
          </p>
          <p className="mt-1 font-mono text-xs text-[#869397]">
            {connected
              ? `Active: ${activeTasks} · Completed: ${completedTasks}`
              : "Awaiting task index"}
          </p>
          <KpiSparkline data={taskSeries} color="#a2eeff" id="kpiTaskGrad" />
        </div>
      </div>
    </section>
  );
}
