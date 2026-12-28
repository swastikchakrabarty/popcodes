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
  HardwareKpiStrip,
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
    <section aria-label="Network Overview" className="space-y-5">
      {/* Compact Unboxed Status Line + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-5 w-5 shrink-0 text-[#C7A978]" />
          <p className="text-sm text-[#F1EEE8]">
            <span className="font-semibold">
              {connected && health
                ? networkStatus?.frozen
                  ? `Security Pause Active · ${health.service}`
                  : `System Healthy · ${health.service} Live`
                : errorMessage
                  ? `Disconnected — ${errorMessage}`
                  : "Standby Mode — Awaiting Backend Uplink"}
            </span>
            <span className="ml-2 hidden text-[#B9B7B0] sm:inline">
              Real-time contract auditing, agent trust verification, and tamper-evident audit logs
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            data-testid="overview-connection-status"
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              networkStatus?.frozen
                ? "text-[#F87171]"
                : connected && streamStatus === "live"
                  ? "text-[#34D399]"
                  : connected
                    ? "text-[#DFC38F]"
                    : "text-[#DCA85A]"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                networkStatus?.frozen
                  ? "bg-[#F87171]"
                  : connected && streamStatus === "live"
                    ? "bg-[#34D399]"
                    : connected
                      ? "bg-[#DFC38F]"
                      : "bg-[#DCA85A]"
              }`}
            />
            {connected
              ? streamStatus === "reconnecting"
                ? "Reconnecting"
                : "Connected"
              : "Disconnected"}
            {malformedStreamCount > 0 ? ` (${malformedStreamCount} dropped)` : ""}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F1EEE8]/12 bg-[#14171C] px-3 py-1.5 text-sm font-medium text-[#F1EEE8] transition hover:border-[#C7A978]/50 hover:text-[#DFC38F] disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {networkStatus?.frozen && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F87171]/45 bg-[#93000A]/30 px-4 py-3 text-[#F87171]"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#F87171]" />
            <div>
              <p className="text-xs font-bold tracking-wide text-[#F1EEE8]">
                NETWORK PAUSED BY SECURITY CONTROLS (HTTP 423 ON WRITES)
              </p>
              <p className="mt-0.5 text-sm text-[#F1EEE8]/90">
                Reason: {networkStatus.reason ?? "Emergency containment"} · Authorized by{" "}
                <span className="font-mono">{networkStatus.updated_by ?? "operator"}</span> ·{" "}
                {formatMs(networkStatus.updated_at)}
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-[#F87171]">Read-Only Forensics Active</span>
        </div>
      )}

      {/* Unified Recessed Instrument Strip (4 Real Metrics in One Hardware Cutout) */}
      <HardwareKpiStrip
        items={[
          {
            label: "Network Status",
            value:
              !connected || !networkStatus
                ? "Standby"
                : networkStatus.frozen
                  ? "PAUSED (423)"
                  : "OPERATIONAL",
            hint: networkStatus?.reason
              ? `Last action: ${networkStatus.reason}`
              : connected
                ? "All audit & trust pipelines active"
                : "Awaiting local API connection",
            tone: !connected || !networkStatus ? "warning" : networkStatus.frozen ? "danger" : "healthy",
            icon: <ShieldCheck className="h-4 w-4 text-[#C7A978]" />,
          },
          {
            label: "Audit Ledger",
            value:
              !connected || !ledgerHead
                ? "Standby"
                : `${verification?.valid ? "Verified" : "Check Required"} · ${ledgerHead.sequence_number}`,
            hint: verification
              ? verification.valid
                ? `${verification.verified_count} chained records · ${shortHash(ledgerHead?.event_hash)}`
                : `Broken integrity near #${verification.first_invalid ?? "?"}`
              : "Tamper-evident hash chain verification",
            tone: !connected ? "neutral" : verification?.valid ? "healthy" : "danger",
            icon: <Database className="h-4 w-4 text-[#C7A978]" />,
          },
          {
            label: "Agents",
            value: !connected ? "Standby" : `${agents.length} registered · ${onlineAgents} online`,
            hint: connected
              ? `Probation: ${probationAgents} · Quarantined/Revoked: ${revokedOrQuarantined}`
              : "Agent directory standing by",
            tone: !connected ? "neutral" : revokedOrQuarantined > 0 ? "gold" : "healthy",
            icon: <Activity className="h-4 w-4 text-[#34D399]" />,
          },
          {
            label: "Contract Audits",
            value: !connected ? "Standby" : `${tasks.length} tasks · ${completedTasks} audited`,
            hint: connected
              ? `Active in progress: ${activeTasks} · Completed: ${completedTasks}`
              : "Contract auditing pipeline ready",
            tone: "gold",
            icon: <ShieldAlert className="h-4 w-4 text-[#C7A978]" />,
          },
        ]}
      />

      {/* Middle Row: Dimensional Chart Stage + Clean Divider-Separated Activity Stream */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <DimensionalChartStage
            title="Agent Trust & Security Collateral"
            subtitle="Live agent reputation scores alongside available collateral deposits"
            unitLabel="Trust 0–10,000 bp"
            legend={[
              { label: "Trust Score (bp)", color: "#C7A978" },
              { label: "Available Deposit", color: "#34D399" },
            ]}
            headerRight={
              <button
                type="button"
                onClick={() => onNavigate?.("trust")}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#DFC38F] hover:text-[#F1EEE8]"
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
                <CartesianGrid stroke="rgba(241,238,232,0.06)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="agent_id"
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={48}
                  stroke="#B9B7B0"
                  fontSize={12}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="trust"
                  domain={[0, 10000]}
                  stroke="#B9B7B0"
                  fontSize={12}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="stake"
                  orientation="right"
                  stroke="#34D399"
                  fontSize={12}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#14171C",
                    borderColor: "rgba(199,169,120,0.40)",
                    borderRadius: "8px",
                    color: "#F1EEE8",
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
              className="inline-flex items-center gap-1 text-xs font-medium text-[#DFC38F] hover:text-[#F1EEE8]"
            >
              Audit History
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
        >
          {!connected ? (
            <p className="py-6 text-center text-sm text-[#B9B7B0]">
              Standby — live activity feed loads once backend API connects.
            </p>
          ) : visibleEvents.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#B9B7B0]">
              No matching audit ledger activity found.
            </p>
          ) : (
            <ul className="divide-y divide-[#F1EEE8]/8">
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
                      className="flex w-full items-center justify-between gap-3 px-1.5 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <p
                          className={`truncate text-sm font-medium ${
                            isAlert ? "text-[#F87171]" : "text-[#F1EEE8]"
                          }`}
                        >
                          {describeEventType(ev.event_type)}
                        </p>
                        <p className="truncate font-mono text-xs text-[#B9B7B0]">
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

      {/* Bottom Open Aligned Agent Roster Table */}
      <HardwareBayPanel
        title={`Registered Agents (${visibleAgents.length})`}
        subtitle="Verified identities, availability, trust standing, and collateral deposits"
        headerAction={
          <button
            type="button"
            onClick={() => onNavigate?.("registry")}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#DFC38F] hover:text-[#F1EEE8]"
          >
            Manage Agents
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        }
      >
        {!connected ? (
          <p className="py-6 text-center text-sm text-[#B9B7B0]">
            Standby — registered agent directory loads once API uplink connects.
          </p>
        ) : visibleAgents.length === 0 ? (
          <p className="py-4 text-sm text-[#B9B7B0]">No agents match your current filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F1EEE8]/10 text-xs font-medium text-[#B9B7B0]">
                <tr>
                  <th className="py-2.5 pr-4">Agent Identity</th>
                  <th className="py-2.5 pr-4">Capabilities</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Presence</th>
                  <th className="py-2.5 pr-4 text-right">Trust Score</th>
                  <th className="py-2.5 pr-4 text-right">Deposit</th>
                  <th className="py-2.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EEE8]/7 text-[#F1EEE8]">
                {visibleAgents.slice(0, 8).map((agent) => (
                  <tr key={agent.agent_id} className="hover:bg-white/[0.025]">
                    <td className="py-2.5 pr-4">
                      <div className="font-mono text-xs font-semibold text-[#F1EEE8]">
                        {agent.agent_id}
                      </div>
                      <div className="text-xs text-[#B9B7B0]">{agent.owner_id}</div>
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="font-mono text-xs text-[#B9B7B0]">
                        {agent.capabilities.slice(0, 2).join(" · ")}
                        {agent.capabilities.length > 2
                          ? ` (+${agent.capabilities.length - 2})`
                          : ""}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">
                      <LifecycleBadge status={agent.status} />
                    </td>
                    <td className="py-2.5 pr-4">
                      <PresenceBadge availability={agent.availability} />
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums text-[#DFC38F]">
                      {agent.reputation} bp
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums text-[#34D399]">
                      {agent.available_stake}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        aria-label={`View details ${agent.agent_id}`}
                        onClick={() => void inspectAgent(agent)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#DFC38F] hover:text-[#F1EEE8]"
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
