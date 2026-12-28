"use client";

import {
  Activity,
  ArrowRight,
  Database,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";

import { aegisApi } from "@/lib/api";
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
import type { InspectorItem } from "./InspectorDrawer";
import { formatMs, LifecycleBadge, PresenceBadge, shortHash } from "./StatusBadges";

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
  globalQuery?: string;
  onRefresh: () => void;
  onSelectStation?: (station: DioramaStationId) => void;
  onInspectItem?: (item: InspectorItem) => void;
  forceFallback3D?: boolean;
}

const STREAM_BADGE: Record<StreamStatus, string> = {
  live: "border-[#34D399]/45 bg-[#34D399]/10 text-[#34D399]",
  connecting: "border-[#C7A978]/45 bg-[#C7A978]/12 text-[#E4C491]",
  reconnecting: "border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[#FFBC66]",
  disconnected: "border-[#F59E0B]/45 bg-[#0B0D10] text-[#F59E0B]",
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
      <div className="mt-2.5 flex h-7 items-center border-t border-dashed border-[#EEF2F6]/10 pt-1 font-mono text-xs text-[#9AA4B2]">
        {data.length === 1 ? `1 point (${data[0].val})` : "Standby"}
      </div>
    );
  }
  return (
    <div className="mt-2.5 h-8 w-full">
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
  globalQuery = "",
  onRefresh,
  onSelectStation,
  onInspectItem,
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

  const q = globalQuery.trim().toLowerCase();
  const visibleAgents = q
    ? agents.filter(
        (a) =>
          a.agent_id.toLowerCase().includes(q) ||
          a.owner_id.toLowerCase().includes(q) ||
          a.status.toLowerCase().includes(q),
      )
    : agents;
  const visibleEvents = q
    ? events.filter(
        (e) =>
          e.event_type.toLowerCase().includes(q) ||
          (e.actor_id ?? "").toLowerCase().includes(q) ||
          (e.task_id ?? "").toLowerCase().includes(q),
      )
    : events;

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

  async function inspectAgent(agent: Listing) {
    if (!onInspectItem) return;
    try {
      const [detail, trust, caps, leases] = await Promise.all([
        aegisApi.getAgent(agent.agent_id),
        aegisApi.getAgentTrust(agent.agent_id),
        aegisApi.getAgentCapabilities(agent.agent_id, 50, 0),
        aegisApi.getAgentLeases(agent.agent_id, 50, 0),
      ]);
      onInspectItem({
        kind: "agent",
        listing: agent,
        detail,
        trust,
        caps: caps.items,
        leases: leases.items,
      });
    } catch {
      onInspectItem({ kind: "agent", listing: agent });
    }
  }

  return (
    <section aria-label="Network Overview" className="space-y-4">
      {/* Compact Instrument Sync Bar */}
      <div className="aegis-chassis flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C7A978]/40 bg-[#C7A978]/12 text-[#C7A978]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#EEF2F6]">
              {connected && health
                ? `Verified Session · ${health.service} (${health.status})`
                : errorMessage
                  ? `Uplink Offline — ${errorMessage}`
                  : "Standby Mode — Awaiting Backend Uplink"}
            </p>
            <p className="text-xs text-[#9AA4B2]">
              Zero-trust marketplace telemetry sampled from local SQLite WAL ledger
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs ${STREAM_BADGE[streamStatus]}`}
          >
            <Activity className="h-3.5 w-3.5" />
            SSE: {streamStatus.toUpperCase()}
            {malformedStreamCount > 0 ? ` (${malformedStreamCount} dropped)` : ""}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7A978]/40 bg-[#0B0D10] px-3 py-1.5 text-sm font-medium text-[#EEF2F6] transition hover:border-[#E4C491] hover:text-[#FFDEA9] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {networkStatus?.frozen && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EF4444]/60 bg-[#93000A]/35 px-4 py-3 text-[#FFB4AB]"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
            <div>
              <p className="font-mono text-xs font-bold tracking-wider text-[#FFDBD7]">
                NETWORK FROZEN BY OPERATOR GOVERNANCE (HTTP 423 ON WRITES)
              </p>
              <p className="mt-0.5 text-sm text-[#FFB4AB]">
                Reason: {networkStatus.reason ?? "Emergency containment"} · By{" "}
                <span className="font-mono">{networkStatus.updated_by ?? "operator"}</span> ·{" "}
                {formatMs(networkStatus.updated_at)}
              </p>
            </div>
          </div>
          <span className="rounded border border-[#EF4444]/50 bg-[#0B0D10] px-2.5 py-1 font-mono text-xs text-[#FFB4AB]">
            READ FORENSICS ACTIVE
          </span>
        </div>
      )}

      {/* 4 Hardware Instrument KPI Bays */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="aegis-bay p-4">
          <div className="flex items-center justify-between text-sm text-[#9AA4B2]">
            <span>Governance State</span>
            <ShieldAlert className="h-4 w-4 text-[#C7A978]" />
          </div>
          <p
            className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${
              !connected || !networkStatus
                ? "text-[#F59E0B]"
                : networkStatus.frozen
                  ? "text-[#EF4444]"
                  : "text-[#34D399]"
            }`}
          >
            {!connected || !networkStatus
              ? "Standby"
              : networkStatus.frozen
                ? "FROZEN (423)"
                : "OPERATIONAL"}
          </p>
          <p className="mt-1 truncate text-xs text-[#9AA4B2]">
            {networkStatus?.reason
              ? `Last action: ${networkStatus.reason}`
              : connected
                ? "No active freeze lock"
                : "Awaiting governance telemetry"}
          </p>
          <KpiSparkline data={stakeSeries} color="#C7A978" id="kpiStakeGrad" />
        </div>

        <div className="aegis-bay p-4">
          <div className="flex items-center justify-between text-sm text-[#9AA4B2]">
            <span>Hash-Chained Ledger</span>
            <Database className="h-4 w-4 text-[#C7A978]" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#EEF2F6]">
            {!connected || !ledgerHead
              ? "Standby"
              : `#${ledgerHead.sequence_number} / ${verification?.valid ? "VALID" : "VERIFYING"}`}
          </p>
          <p className="mt-1 truncate font-mono text-xs text-[#9AA4B2]">
            {verification
              ? verification.valid
                ? `${verification.verified_count} verified · ${shortHash(ledgerHead?.event_hash)}`
                : `BROKEN @ #${verification.first_invalid ?? "?"}`
              : "Awaiting chain verification"}
          </p>
          <KpiSparkline data={ledgerSeries} color="#34D399" id="kpiLedgerGrad" />
        </div>

        <div className="aegis-bay p-4">
          <div className="flex items-center justify-between text-sm text-[#9AA4B2]">
            <span>Registered Agents</span>
            <Activity className="h-4 w-4 text-[#34D399]" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#EEF2F6]">
            {!connected ? "Standby" : `${agents.length} registered · ${onlineAgents} online`}
          </p>
          <p className="mt-1 font-mono text-xs text-[#9AA4B2]">
            {connected
              ? `Probation: ${probationAgents} · Quarantined/Revoked: ${revokedOrQuarantined}`
              : "Registry standing by"}
          </p>
          <KpiSparkline data={trustSeries} color="#34D399" id="kpiTrustGrad" />
        </div>

        <div className="aegis-bay p-4">
          <div className="flex items-center justify-between text-sm text-[#9AA4B2]">
            <span>Contract Audits</span>
            <ShieldCheck className="h-4 w-4 text-[#C7A978]" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#EEF2F6]">
            {!connected ? "Standby" : `${tasks.length} tasks · ${completedTasks} completed`}
          </p>
          <p className="mt-1 font-mono text-xs text-[#9AA4B2]">
            {connected ? `In flight: ${activeTasks} · Completed: ${completedTasks}` : "Audit pipeline standing by"}
          </p>
          <KpiSparkline data={taskSeries} color="#C7A978" id="kpiTaskGrad" />
        </div>
      </div>

      {/* Compact 3D Isometric Hardware Apparatus (~34% Desktop Height) */}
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

      {/* Lower Split Deck: Readable Agent Registry Summary + Compact Ledger Feed */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="aegis-bay p-4 xl:col-span-7">
          <div className="flex items-center justify-between border-b border-[#EEF2F6]/10 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#EEF2F6]">
                Registered Agents ({visibleAgents.length})
              </h2>
              <p className="text-xs text-[#9AA4B2]">
                Inspect keys, epochs, capability leases, and live concurrency slots.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectStation?.("registry")}
              className="inline-flex items-center gap-1 rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 font-mono text-xs text-[#E4C491] hover:border-[#E4C491]"
            >
              Open Registry
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {!connected ? (
            <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/12 bg-[#0B0D10] p-5 text-center text-sm text-[#9AA4B2]">
              Standby mode — agent roster loads once API uplink connects.
            </p>
          ) : visibleAgents.length === 0 ? (
            <p className="mt-4 text-sm text-[#9AA4B2]">No agents match filter criteria.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#EEF2F6]/10 text-[#9AA4B2]">
                  <tr>
                    <th className="py-2 pr-3">Agent</th>
                    <th className="py-2 pr-3">Lifecycle</th>
                    <th className="py-2 pr-3">Presence</th>
                    <th className="py-2 pr-3 text-right">Trust</th>
                    <th className="py-2 pr-3 text-right">Stake</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]/8 text-[#EEF2F6]">
                  {visibleAgents.slice(0, 6).map((agent) => (
                    <tr key={agent.agent_id} className="hover:bg-[#1F242B]">
                      <td className="py-2 pr-3">
                        <div className="font-semibold">{agent.agent_id}</div>
                        <div className="text-[#9AA4B2]">{agent.owner_id}</div>
                      </td>
                      <td className="py-2 pr-3">
                        <LifecycleBadge status={agent.status} />
                      </td>
                      <td className="py-2 pr-3">
                        <PresenceBadge availability={agent.availability} />
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums text-[#E4C491]">
                        {agent.reputation} bp
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums text-[#34D399]">
                        {agent.available_stake}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          aria-label={`View details ${agent.agent_id}`}
                          onClick={() => void inspectAgent(agent)}
                          className="inline-flex items-center gap-1 rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2 py-1 text-xs text-[#E4C491] hover:border-[#E4C491]"
                        >
                          View details
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="aegis-bay p-4 xl:col-span-5">
          <div className="flex items-center justify-between border-b border-[#EEF2F6]/10 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#EEF2F6]">
                Recent Ledger Activity
              </h2>
              <p className="text-xs text-[#9AA4B2]">
                Hash-chained events in reverse chronological sequence order.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectStation?.("replay")}
              className="inline-flex items-center gap-1 rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 font-mono text-xs text-[#E4C491] hover:border-[#E4C491]"
            >
              Replay &amp; Feed
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {!connected ? (
            <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/12 bg-[#0B0D10] p-5 text-center text-sm text-[#9AA4B2]">
              Standby mode — streaming ledger tail awaits uplink.
            </p>
          ) : visibleEvents.length === 0 ? (
            <p className="mt-4 text-sm text-[#9AA4B2]">No recent ledger events recorded.</p>
          ) : (
            <ul className="mt-3 space-y-2 font-mono text-xs">
              {visibleEvents.slice(0, 6).map((ev) => (
                <li key={ev.sequence_number}>
                  <button
                    type="button"
                    onClick={() => onInspectItem?.({ kind: "event", event: ev })}
                    className="flex w-full items-center justify-between gap-2 rounded border border-[#EEF2F6]/10 bg-[#0B0D10] px-3 py-2 text-left transition hover:border-[#C7A978]/45"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-[#C7A978]">#{ev.sequence_number}</span>
                        <span className="truncate font-semibold text-[#EEF2F6]">
                          {ev.event_type}
                        </span>
                      </div>
                      <p className="truncate text-[#9AA4B2]">
                        {ev.actor_id ?? "system"}
                        {ev.task_id ? ` · ${ev.task_id}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-[#9AA4B2]">{shortHash(ev.event_hash)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
