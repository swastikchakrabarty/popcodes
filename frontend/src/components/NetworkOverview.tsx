"use client";

import { Activity, AlertTriangle, Database, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";

import type { StreamStatus } from "@/lib/stream";
import type {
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
  streamStatus: StreamStatus;
  malformedStreamCount: number;
  onRefresh: () => void;
}

const STREAM_BADGE: Record<StreamStatus, string> = {
  live: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  connecting: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  reconnecting: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  disconnected: "border-rose-500/40 bg-rose-500/15 text-rose-300",
};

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

  return (
    <section aria-label="Network Overview" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0d131f] px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-slate-100">
                AegisMesh Control Room
              </h1>
              <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                v1 / PHASE 1-5
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {connected && health
                ? `Connected to ${health.service} (${health.status})`
                : "Disconnected / No Data"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Telemetry
          </button>
        </div>
      </div>

      {!connected && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-3 text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div className="text-xs">
            <p className="font-semibold">Disconnected / No Data</p>
            <p className="mt-0.5 text-rose-300/90">
              {errorMessage ??
                "FastAPI backend did not respond. Start `make dev` or set AEGIS_API_ORIGIN; no synthetic fallback data is shown."}
            </p>
          </div>
        </div>
      )}

      {networkStatus?.frozen && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500 bg-rose-950/60 px-4 py-3 text-rose-100"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <p className="font-mono text-xs font-bold tracking-wider text-rose-300">
                NETWORK FROZEN BY OPERATOR GOVERNANCE (HTTP 423 ON WRITES)
              </p>
              <p className="mt-0.5 text-xs text-rose-200">
                Reason: {networkStatus.reason ?? "Emergency containment"} · By{" "}
                <span className="font-mono">{networkStatus.updated_by ?? "operator"}</span> ·{" "}
                {formatMs(networkStatus.updated_at)}
              </p>
            </div>
          </div>
          <span className="rounded border border-rose-400/50 bg-rose-900/60 px-2.5 py-1 font-mono text-[11px] text-rose-200">
            READ FORENSICS ACTIVE
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#0d131f] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Governance State</span>
            <ShieldAlert className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold text-slate-100">
            {!connected || !networkStatus
              ? "Disconnected / No Data"
              : networkStatus.frozen
                ? "FROZEN (423)"
                : "OPERATIONAL"}
          </p>
          <p className="mt-1 truncate text-xs text-slate-400">
            {networkStatus?.reason ? `Last action: ${networkStatus.reason}` : "No active incident lock"}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0d131f] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Hash-Chained Ledger</span>
            <Database className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold text-slate-100">
            {!connected || !ledgerHead
              ? "Disconnected / No Data"
              : `Seq #${ledgerHead.sequence_number}`}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {verification
              ? verification.valid
                ? `VALID (${verification.verified_count} verified) · ${shortHash(ledgerHead?.event_hash)}`
                : `BROKEN @ #${verification.first_invalid ?? "?"}`
              : "Chain unverified"}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0d131f] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Registered Agents</span>
            <Activity className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold text-slate-100">
            {!connected ? "Disconnected / No Data" : `${onlineAgents} / ${agents.length} online`}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {connected
              ? `Probation: ${probationAgents} · Quarantined/Revoked: ${revokedOrQuarantined}`
              : "Awaiting registry telemetry"}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0d131f] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Contract Tasks</span>
            <ShieldCheck className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold text-slate-100">
            {!connected ? "Disconnected / No Data" : `${tasks.length} total`}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {connected
              ? `Active: ${activeTasks} · Completed: ${completedTasks}`
              : "Awaiting task index"}
          </p>
        </div>
      </div>
    </section>
  );
}

