"use client";

import type { ExecutionStatus, Lifecycle, MemoStatus, Presence, TaskState } from "@/lib/types";

const LIFECYCLE_STYLES: Record<Lifecycle, string> = {
  ACTIVE: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  PROBATION: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  QUARANTINED: "border-orange-500/50 bg-orange-500/15 text-orange-300",
  REVOKED: "border-rose-500/50 bg-rose-500/15 text-rose-300",
};

const PRESENCE_STYLES: Record<Presence, string> = {
  ONLINE: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  BUSY: "border-indigo-500/40 bg-indigo-500/10 text-indigo-300",
  DRAINING: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  OFFLINE: "border-slate-600/50 bg-slate-800/70 text-slate-400",
};

const TASK_STYLES: Record<TaskState, string> = {
  DRAFT: "border-slate-600 bg-slate-800/60 text-slate-300",
  OPEN: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  BIDDING: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  ASSIGNED: "border-indigo-500/40 bg-indigo-500/10 text-indigo-300",
  IN_PROGRESS: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  COMPLETED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  FAILED: "border-rose-500/50 bg-rose-500/15 text-rose-300",
  CANCELLED: "border-slate-500/50 bg-slate-800/60 text-slate-400",
  EXPIRED: "border-orange-500/40 bg-orange-500/10 text-orange-300",
};

export function LifecycleBadge({ status }: { status: Lifecycle }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${LIFECYCLE_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function PresenceBadge({ availability }: { availability: Presence }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${PRESENCE_STYLES[availability]}`}
    >
      {availability}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: TaskState | string }) {
  const cls = TASK_STYLES[status as TaskState] ?? "border-slate-600 bg-slate-800 text-slate-300";
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] ${cls}`}>
      {status}
    </span>
  );
}

export function MemoStatusBadge({ status }: { status: MemoStatus | ExecutionStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-400">
        NO MEMO
      </span>
    );
  }
  const style =
    status === "COMPLETE" || status === "COMPLETED"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
      : status === "INSUFFICIENT_EVIDENCE"
        ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
        : "border-rose-500/50 bg-rose-500/15 text-rose-300";
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${style}`}>
      {status}
    </span>
  );
}

export function shortHash(value: string | null | undefined): string {
  if (!value) return "—";
  if (value.length <= 16) return value;
  return `${value.slice(0, 8)}...${value.slice(-6)}`;
}

export function formatMs(ts: number | null | undefined): string {
  if (ts === null || ts === undefined) return "—";
  try {
    return new Date(ts).toISOString().replace("T", " ").slice(0, 19) + " UTC";
  } catch {
    return String(ts);
  }
}

