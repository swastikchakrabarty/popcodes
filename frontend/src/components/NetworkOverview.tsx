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
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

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
import {
  describeEventType,
  DimensionalChartStage,
  HardwareBayPanel,
  HardwareKpiPocket,
} from "./HardwarePrimitives";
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
  onNavigate?: (view: "registry" | "auctions" | "executions" | "trust" | "replay") => void;
  onInspectItem?: (item: InspectorItem) => void;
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
  onNavigate,
  onInspectItem,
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
          describeEventType(e.event_type).toLowerCase().includes(q) ||
          (e.actor_id ?? "").toLowerCase().includes(q) ||
          (e.task_id ?? "").toLowerCase().includes(q),
      )
    : events;

  const postureChartData = connected
    ? agents.slice(0, 10).map((a) => ({
        agent_id: a.agent_id,
        trustScore: a.reputation,
        collateral: a.available_stake,
      }))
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
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#C7A978]/45 bg-[#0B0D10] text-[#DFC38F]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#EEF2F6]">
              {connected && health
                ? networkStatus?.frozen
                  ? `Security Pause Active · ${health.service}`
                  : `System Healthy · ${health.service} Live`
                : errorMessage
                  ? `Disconnected — ${errorMessage}`
                  : "Standby Mode — Awaiting Backend Uplink"}
            </p>
            <p className="text-xs text-[#A1ABBC]">
              Real-time contract auditing, agent trust verification, and tamper-evident audit logs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            data-testid="overview-connection-status"
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              networkStatus?.frozen
                ? "text-[#FFB4AB]"
                : connected && streamStatus === "live"
                  ? "text-[#34D399]"
                  : connected
                    ? "text-[#DFC38F]"
                    : "text-[#F59E0B]"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                networkStatus?.frozen
                  ? "bg-[#EF4444]"
                  : connected && streamStatus === "live"
                    ? "bg-[#34D399]"
                    : connected
                      ? "bg-[#DFC38F]"
                      : "bg-[#F59E0B]"
              }`}
            />
            {connected
              ? streamStatus === "live"
                ? "Connected"
                : streamStatus === "reconnecting"
                  ? "Reconnecting"
                  : "Connected"
              : "Disconnected"}
            {malformedStreamCount > 0 ? ` (${malformedStreamCount} dropped)` : ""}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7A978]/45 bg-[#0B0D10] px-3 py-1.5 text-sm font-medium text-[#EEF2F6] transition hover:border-[#DFC38F] hover:text-[#F3DBB0] disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {loading ? "Refreshing..." : "Refresh"}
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
              <p className="text-xs font-bold tracking-wide text-[#FFDBD7]">
                NETWORK PAUSED BY SECURITY CONTROLS (HTTP 423 ON WRITES)
              </p>
              <p className="mt-0.5 text-sm text-[#FFB4AB]">
                Reason: {networkStatus.reason ?? "Emergency containment"} · Authorized by{" "}
                <span className="font-mono">{networkStatus.updated_by ?? "operator"}</span> ·{" "}
                {formatMs(networkStatus.updated_at)}
              </p>
            </div>
          </div>
          <span className="rounded border border-[#EF4444]/50 bg-[#0B0D10] px-2.5 py-1 text-xs font-medium text-[#FFB4AB]">
            Read-Only Forensics Active
          </span>
        </div>
      )}

      {/* 4 Precision Recessed Obsidian KPI Bays */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <HardwareKpiPocket
          label="Network Status"
          value={
            !connected || !networkStatus
              ? "Standby"
              : networkStatus.frozen
                ? "PAUSED (423)"
                : "OPERATIONAL"
          }
          hint={
            networkStatus?.reason
              ? `Last action: ${networkStatus.reason}`
              : connected
                ? "All audit & trust pipelines active"
                : "Awaiting local API connection"
          }
          tone={
            !connected || !networkStatus
              ? "warning"
              : networkStatus.frozen
                ? "danger"
                : "healthy"
          }
          icon={<ShieldCheck className="h-4 w-4 text-[#C7A978]" />}
        />

        <HardwareKpiPocket
          label="Audit Ledger"
          value={
            !connected || !ledgerHead
              ? "Standby"
              : `${verification?.valid ? "Verified" : "Check Required"} · ${ledgerHead.sequence_number}`
          }
          hint={
            verification
              ? verification.valid
                ? `${verification.verified_count} chained records · ${shortHash(ledgerHead?.event_hash)}`
                : `Broken integrity near #${verification.first_invalid ?? "?"}`
              : "Tamper-evident hash chain verification"
          }
          tone={!connected ? "neutral" : verification?.valid ? "healthy" : "danger"}
          icon={<Database className="h-4 w-4 text-[#C7A978]" />}
        />

        <HardwareKpiPocket
          label="Agents"
          value={!connected ? "Standby" : `${agents.length} registered · ${onlineAgents} online`}
          hint={
            connected
              ? `Probation: ${probationAgents} · Quarantined/Revoked: ${revokedOrQuarantined}`
              : "Agent directory standing by"
          }
          tone={!connected ? "neutral" : revokedOrQuarantined > 0 ? "gold" : "healthy"}
          icon={<Activity className="h-4 w-4 text-[#34D399]" />}
        />

        <HardwareKpiPocket
          label="Contract Audits"
          value={!connected ? "Standby" : `${tasks.length} tasks · ${completedTasks} audited`}
          hint={
            connected
              ? `Active in progress: ${activeTasks} · Completed: ${completedTasks}`
              : "Contract auditing pipeline ready"
          }
          tone="gold"
          icon={<ShieldAlert className="h-4 w-4 text-[#C7A978]" />}
        />
      </div>

      {/* Reclaimed Centerpiece Row: Dimensional Chart Cradle + Activity Feed */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <DimensionalChartStage
            title="Agent Trust & Security Collateral"
            subtitle="Live agent reputation scores alongside available collateral deposits"
            unitLabel="Trust 0–10,000 bp"
            legend={[
              { label: "Trust Score (bp)", color: "#DFC38F" },
              { label: "Available Deposit", color: "#34D399" },
            ]}
            headerRight={
              <button
                type="button"
                onClick={() => onNavigate?.("trust")}
                className="inline-flex items-center gap-1 rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 text-xs font-medium text-[#DFC38F] hover:border-[#DFC38F]"
              >
                Trust &amp; Security
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            }
            emptyMessage={
              !connected
                ? "Connect to the local server to chart verified agent trust and collateral metrics."
                : postureChartData.length === 0
                  ? "No registered agents found yet."
                  : null
            }
          >
            <ResponsiveContainer width="100%" height={240}>
              <BarChart
                data={postureChartData}
                margin={{ top: 14, right: 8, bottom: 26, left: 0 }}
              >
                <CartesianGrid stroke="rgba(199,169,120,0.10)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="agent_id"
                  interval={0}
                  angle={-22}
                  textAnchor="end"
                  height={46}
                  stroke="#A1ABBC"
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="trust"
                  domain={[0, 10000]}
                  stroke="#A1ABBC"
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="stake"
                  orientation="right"
                  stroke="#34D399"
                  fontSize={11}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#14171C",
                    borderColor: "rgba(199,169,120,0.42)",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  yAxisId="trust"
                  dataKey="trustScore"
                  name="Trust Score (bp)"
                  fill="#C7A978"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  yAxisId="stake"
                  dataKey="collateral"
                  name="Available Deposit"
                  fill="#34D399"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </DimensionalChartStage>
        </div>

        <HardwareBayPanel
          className="xl:col-span-5"
          title="Recent Security & Audit Activity"
          subtitle="Latest recorded events across selection, audits, and safeguards"
          headerAction={
            <button
              type="button"
              onClick={() => onNavigate?.("replay")}
              className="inline-flex items-center gap-1 rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 text-xs font-medium text-[#DFC38F] hover:border-[#DFC38F]"
            >
              Audit History
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
        >
          {!connected ? (
            <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
              Standby — live activity feed loads once backend API connects.
            </p>
          ) : visibleEvents.length === 0 ? (
            <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
              No matching audit ledger activity found.
            </p>
          ) : (
            <ul className="space-y-2">
              {visibleEvents.slice(0, 6).map((ev) => {
                const isAlert =
                  ev.event_type.includes("SLASH") ||
                  ev.event_type.includes("KILLED") ||
                  ev.event_type.includes("FROZEN") ||
                  ev.event_type.includes("REJECTED") ||
                  ev.event_type.includes("DEFECT");
                return (
                  <li key={ev.sequence_number}>
                    <button
                      type="button"
                      onClick={() => onInspectItem?.({ kind: "event", event: ev })}
                      className="aegis-well flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:border-[#DFC38F]/50 hover:bg-[#14171D]"
                    >
                      <div className="min-w-0">
                        <p
                          className={`truncate text-sm font-medium ${
                            isAlert ? "text-[#FFB4AB]" : "text-[#EEF2F6]"
                          }`}
                        >
                          {describeEventType(ev.event_type)}
                        </p>
                        <p className="truncate font-mono text-xs text-[#A1ABBC]">
                          #{ev.sequence_number} · {ev.actor_id ?? "system"}
                          {ev.task_id ? ` · ${ev.task_id}` : ""}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-[#C7A978]">
                        {shortHash(ev.event_hash)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </HardwareBayPanel>
      </div>

      {/* Bottom Full-Width Agent Overview Roster */}
      <HardwareBayPanel
        title={`Registered Agents (${visibleAgents.length})`}
        subtitle="Verified identities, availability, trust standing, and collateral deposits"
        headerAction={
          <button
            type="button"
            onClick={() => onNavigate?.("registry")}
            className="inline-flex items-center gap-1 rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 text-xs font-medium text-[#DFC38F] hover:border-[#DFC38F]"
          >
            Manage Agents
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        }
      >
        {!connected ? (
          <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
            Standby — registered agent directory loads once API uplink connects.
          </p>
        ) : visibleAgents.length === 0 ? (
          <p className="p-4 text-sm text-[#A1ABBC]">No agents match your current filter.</p>
        ) : (
          <div className="aegis-well overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#C7A978]/15 bg-[#14171C] text-xs font-medium text-[#A1ABBC]">
                <tr>
                  <th className="px-3.5 py-2.5">Agent Identity</th>
                  <th className="px-3.5 py-2.5">Capabilities</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5">Presence</th>
                  <th className="px-3.5 py-2.5 text-right">Trust Score</th>
                  <th className="px-3.5 py-2.5 text-right">Deposit</th>
                  <th className="px-3.5 py-2.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]/8 text-[#EEF2F6]">
                {visibleAgents.slice(0, 8).map((agent) => (
                  <tr key={agent.agent_id} className="hover:bg-[#191C22]">
                    <td className="px-3.5 py-2.5">
                      <div className="font-mono text-xs font-semibold text-[#EEF2F6]">
                        {agent.agent_id}
                      </div>
                      <div className="text-xs text-[#A1ABBC]">{agent.owner_id}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {agent.capabilities.slice(0, 2).map((cap) => (
                          <span
                            key={cap}
                            className="rounded border border-[#EEF2F6]/10 bg-[#14171C] px-2 py-0.5 font-mono text-xs text-[#A1ABBC]"
                          >
                            {cap}
                          </span>
                        ))}
                        {agent.capabilities.length > 2 && (
                          <span className="font-mono text-xs text-[#A1ABBC]">
                            +{agent.capabilities.length - 2}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <LifecycleBadge status={agent.status} />
                    </td>
                    <td className="px-3.5 py-2.5">
                      <PresenceBadge availability={agent.availability} />
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-xs tabular-nums text-[#DFC38F]">
                      {agent.reputation} bp
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-xs tabular-nums text-[#34D399]">
                      {agent.available_stake}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        aria-label={`View details ${agent.agent_id}`}
                        onClick={() => void inspectAgent(agent)}
                        className="inline-flex items-center gap-1 rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 text-xs font-medium text-[#DFC38F] hover:border-[#DFC38F]"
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
      </HardwareBayPanel>
    </section>
  );
}
