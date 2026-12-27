"use client";

import { motion } from "framer-motion";
import { Activity, Database, RefreshCw, ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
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
import { AegisMeshWorld3D, type DioramaStationId } from "./AegisMeshWorld3D";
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
  onSelectStation?: (station: DioramaStationId) => void;
  forceFallback3D?: boolean;
}

const STREAM_BADGE: Record<StreamStatus, string> = {
  live: "border-[#34d399]/45 bg-[#34d399]/10 text-[#6ee7b7]",
  connecting: "border-[#f5b971]/45 bg-[#f5b971]/10 text-[#ffddb8]",
  reconnecting: "border-[#fbbf24]/45 bg-[#fbbf24]/10 text-[#fde68a]",
  disconnected: "border-[#f5b971]/40 bg-[#292017]/80 text-[#f5b971]",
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
      <div className="mt-2.5 flex h-7 items-center border-t border-dashed border-[rgba(255,232,198,0.10)] pt-1 font-mono text-[10px] text-[#9f8e7e]">
        {data.length === 1 ? `1 point (${data[0].val})` : "Standby · Awaiting telemetry"}
      </div>
    );
  }
  return (
    <div className="mt-2.5 h-8 w-full">
      <ResponsiveContainer width="100%" height={32}>
        <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.38} />
              <stop offset="95%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="val"
            stroke={color}
            strokeWidth={1.7}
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
  onSelectStation,
  forceFallback3D = false,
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
    <section aria-label="Network Overview" className="space-y-4">
      {/* Header strip + controls */}
      <div className="aegis-glass flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f5b971]/40 bg-[#f5b971]/12 text-[#f5b971]">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-base font-semibold tracking-tight text-[#e8e1dd]">
                AegisMesh Citadel Telemetry
              </h1>
              <span className="rounded-full border border-[rgba(255,232,198,0.14)] bg-[#141210]/80 px-2 py-0.5 font-mono text-[10px] text-[#d7c3b2]">
                v1 · ZERO-TRUST AUDIT MESH
              </span>
            </div>
            <p className="text-xs text-[#9f8e7e]">
              {connected && health
                ? `Authenticated uplink to ${health.service} (${health.status})`
                : errorMessage
                  ? `Uplink Offline — ${errorMessage}`
                  : "Standby mode — awaiting backend uplink"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs ${STREAM_BADGE[streamStatus]}`}
          >
            <Activity className="h-3.5 w-3.5" />
            SSE: {streamStatus.toUpperCase()}
            {malformedStreamCount > 0 ? ` (${malformedStreamCount} dropped)` : ""}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(255,232,198,0.14)] bg-[#211f1d]/80 px-3.5 py-1.5 text-xs font-medium text-[#e8e1dd] transition hover:border-[#f5b971]/55 hover:text-[#ffddb8] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Sync Mesh
          </button>
        </div>
      </div>

      {networkStatus?.frozen && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#f87171]/60 bg-[#3a1614]/75 px-4 py-3 text-[#fecaca] backdrop-blur-xl"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#f87171]" />
            <div>
              <p className="font-mono text-xs font-bold tracking-wider text-[#fecaca]">
                NETWORK FROZEN BY OPERATOR GOVERNANCE (HTTP 423 ON WRITES)
              </p>
              <p className="mt-0.5 text-xs text-[#fecaca]/90">
                Reason: {networkStatus.reason ?? "Emergency containment"} · By{" "}
                <span className="font-mono">{networkStatus.updated_by ?? "operator"}</span> ·{" "}
                {formatMs(networkStatus.updated_at)}
              </p>
            </div>
          </div>
          <span className="rounded-full border border-[#f87171]/50 bg-[#141210]/70 px-3 py-1 font-mono text-[11px] text-[#fecaca]">
            READ FORENSICS ACTIVE
          </span>
        </div>
      )}

      {/* Centerpiece 3D Isometric World Diorama */}
      <AegisMeshWorld3D
        connected={connected}
        frozen={Boolean(networkStatus?.frozen)}
        agents={agents}
        tasks={tasks}
        events={events}
        ledgerHead={ledgerHead}
        onSelectStation={onSelectStation}
        forceFallback={forceFallback3D}
      />

      {/* Frosted Glass KPI Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          className="aegis-glass p-4"
        >
          <div className="flex items-center justify-between text-xs text-[#d7c3b2]">
            <span>Governance State</span>
            <ShieldAlert className="h-4 w-4 text-[#f5b971]" />
          </div>
          <p
            className={`mt-1.5 font-mono text-lg font-semibold tabular-nums ${
              !connected || !networkStatus
                ? "text-[#f5b971]"
                : networkStatus.frozen
                  ? "text-[#f87171]"
                  : "text-[#34d399]"
            }`}
          >
            {!connected || !networkStatus
              ? "Standby"
              : networkStatus.frozen
                ? "FROZEN (423)"
                : "OPERATIONAL"}
          </p>
          <p className="mt-1 truncate text-xs text-[#9f8e7e]">
            {networkStatus?.reason
              ? `Last action: ${networkStatus.reason}`
              : connected
                ? "No active incident lock"
                : "Awaiting backend governance check"}
          </p>
          <KpiSparkline data={stakeSeries} color="#fbbf24" id="kpiStakeGrad" />
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          className="aegis-glass p-4"
        >
          <div className="flex items-center justify-between text-xs text-[#d7c3b2]">
            <span>Hash-Chained Ledger</span>
            <Database className="h-4 w-4 text-[#f5b971]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#e8e1dd]">
            {!connected || !ledgerHead ? "Standby" : `Seq #${ledgerHead.sequence_number}`}
          </p>
          <p className="mt-1 truncate font-mono text-xs text-[#9f8e7e]">
            {verification
              ? verification.valid
                ? `VALID (${verification.verified_count}) · ${shortHash(ledgerHead?.event_hash)}`
                : `BROKEN @ #${verification.first_invalid ?? "?"}`
              : "Awaiting genesis verification"}
          </p>
          <KpiSparkline data={ledgerSeries} color="#f5b971" id="kpiLedgerGrad" />
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          className="aegis-glass p-4"
        >
          <div className="flex items-center justify-between text-xs text-[#d7c3b2]">
            <span>Registered Agents</span>
            <Activity className="h-4 w-4 text-[#34d399]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#e8e1dd]">
            {!connected ? "Standby" : `${onlineAgents} / ${agents.length} online`}
          </p>
          <p className="mt-1 font-mono text-xs text-[#9f8e7e]">
            {connected
              ? `Probation: ${probationAgents} · Quarantined/Revoked: ${revokedOrQuarantined}`
              : "Registry vault standing by"}
          </p>
          <KpiSparkline data={trustSeries} color="#34d399" id="kpiTrustGrad" />
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          className="aegis-glass p-4"
        >
          <div className="flex items-center justify-between text-xs text-[#d7c3b2]">
            <span>Contract Tasks</span>
            <ShieldCheck className="h-4 w-4 text-[#f5b971]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#e8e1dd]">
            {!connected ? "Standby" : `${tasks.length} total`}
          </p>
          <p className="mt-1 font-mono text-xs text-[#9f8e7e]">
            {connected
              ? `Active: ${activeTasks} · Completed: ${completedTasks}`
              : "Audit pipeline standing by"}
          </p>
          <KpiSparkline data={taskSeries} color="#d99242" id="kpiTaskGrad" />
        </motion.div>
      </div>
    </section>
  );
}
