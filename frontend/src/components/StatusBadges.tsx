"use client";

import type { ExecutionStatus, Lifecycle, MemoStatus, Presence, TaskState } from "@/lib/types";

const LIFECYCLE_STYLES: Record<Lifecycle, string> = {
  ACTIVE: "text-[#34D399]",
  PROBATION: "text-[#DCA85A]",
  QUARANTINED: "text-[#F87171]",
  REVOKED: "text-[#F87171]",
};

const PRESENCE_STYLES: Record<Presence, string> = {
  ONLINE: "text-[#34D399]",
  BUSY: "text-[#DFC38F]",
  DRAINING: "text-[#DCA85A]",
  OFFLINE: "text-[#B9B7B0]",
};

const TASK_STYLES: Record<TaskState, string> = {
  DRAFT: "bg-white/[0.04] text-[#B9B7B0]",
  OPEN: "bg-[#C7A978]/12 text-[#DFC38F]",
  BIDDING: "bg-[#C7A978]/16 text-[#F1EEE8]",
  ASSIGNED: "bg-[#DCA85A]/15 text-[#DCA85A]",
  IN_PROGRESS: "bg-[#DCA85A]/15 text-[#DCA85A]",
  COMPLETED: "bg-[#34D399]/12 text-[#34D399]",
  FAILED: "bg-[#F87171]/15 text-[#F87171]",
  CANCELLED: "bg-white/[0.04] text-[#B9B7B0]",
  EXPIRED: "bg-[#DCA85A]/12 text-[#DCA85A]",
};

export function LifecycleBadge({ status }: { status: Lifecycle }) {
  const dot =
    status === "ACTIVE"
      ? "bg-[#34D399]"
      : status === "PROBATION"
        ? "bg-[#DCA85A]"
        : "bg-[#F87171]";
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${LIFECYCLE_STYLES[status]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {status}
    </span>
  );
}

export function PresenceBadge({ availability }: { availability: Presence }) {
  return (
    <span className={`text-xs font-medium ${PRESENCE_STYLES[availability]}`}>
      {availability}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: TaskState | string }) {
  const cls = TASK_STYLES[status as TaskState] ?? "bg-white/[0.04] text-[#B9B7B0]";
  return (
    <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${cls}`}>
      {status}
    </span>
  );
}

export function MemoStatusBadge({ status }: { status: MemoStatus | ExecutionStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center rounded bg-white/[0.04] px-2.5 py-0.5 text-xs font-medium text-[#B9B7B0]">
        No Audit Report
      </span>
    );
  }
  const style =
    status === "COMPLETE" || status === "COMPLETED"
      ? "bg-[#34D399]/12 text-[#34D399]"
      : status === "INSUFFICIENT_EVIDENCE"
        ? "bg-[#DCA85A]/15 text-[#DCA85A]"
        : "bg-[#F87171]/15 text-[#F87171]";
  return (
    <span className={`inline-flex items-center rounded px-2.5 py-0.5 text-xs font-semibold ${style}`}>
      {status === "INSUFFICIENT_EVIDENCE" ? "INSUFFICIENT_EVIDENCE" : status}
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
