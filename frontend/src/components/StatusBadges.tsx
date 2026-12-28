"use client";

import type { ExecutionStatus, Lifecycle, MemoStatus, Presence, TaskState } from "@/lib/types";

const LIFECYCLE_STYLES: Record<Lifecycle, string> = {
  ACTIVE: "border-[#34D399]/45 bg-[#34D399]/10 text-[#34D399]",
  PROBATION: "border-[#F59E0B]/50 bg-[#F59E0B]/10 text-[#F59E0B]",
  QUARANTINED: "border-[#EF4444]/45 bg-[#EF4444]/10 text-[#FCA5A5]",
  REVOKED: "border-[#EF4444]/60 bg-[#93000A]/35 text-[#FFB4AB]",
};

const PRESENCE_STYLES: Record<Presence, string> = {
  ONLINE: "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]",
  BUSY: "border-[#C7A978]/50 bg-[#C7A978]/12 text-[#E4C491]",
  DRAINING: "border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[#FFBC66]",
  OFFLINE: "border-[#EEF2F6]/12 bg-[#0B0D10] text-[#9AA4B2]",
};

const TASK_STYLES: Record<TaskState, string> = {
  DRAFT: "border-[#EEF2F6]/15 bg-[#1F242B] text-[#9AA4B2]",
  OPEN: "border-[#C7A978]/45 bg-[#C7A978]/10 text-[#E4C491]",
  BIDDING: "border-[#C7A978]/60 bg-[#C7A978]/15 text-[#FFDEA9]",
  ASSIGNED: "border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#FFBC66]",
  IN_PROGRESS: "border-[#F59E0B]/55 bg-[#F59E0B]/15 text-[#F59E0B]",
  COMPLETED: "border-[#34D399]/45 bg-[#34D399]/10 text-[#34D399]",
  FAILED: "border-[#EF4444]/50 bg-[#93000A]/35 text-[#FFB4AB]",
  CANCELLED: "border-[#EEF2F6]/12 bg-[#0B0D10] text-[#9AA4B2]",
  EXPIRED: "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FFBC66]",
};

export function LifecycleBadge({ status }: { status: Lifecycle }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs font-medium ${LIFECYCLE_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function PresenceBadge({ availability }: { availability: Presence }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs font-medium ${PRESENCE_STYLES[availability]}`}
    >
      {availability}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: TaskState | string }) {
  const cls = TASK_STYLES[status as TaskState] ?? "border-[#EEF2F6]/15 bg-[#1F242B] text-[#9AA4B2]";
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs ${cls}`}>
      {status}
    </span>
  );
}

export function MemoStatusBadge({ status }: { status: MemoStatus | ExecutionStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center rounded border border-[#EEF2F6]/12 bg-[#0B0D10] px-2 py-0.5 font-mono text-xs text-[#9AA4B2]">
        NO MEMO
      </span>
    );
  }
  const style =
    status === "COMPLETE" || status === "COMPLETED"
      ? "border-[#34D399]/45 bg-[#34D399]/10 text-[#34D399]"
      : status === "INSUFFICIENT_EVIDENCE"
        ? "border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#FFBC66]"
        : "border-[#EF4444]/50 bg-[#93000A]/35 text-[#FFB4AB]";
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs font-semibold ${style}`}>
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
