"use client";

import type { ExecutionStatus, Lifecycle, MemoStatus, Presence, TaskState } from "@/lib/types";

const LIFECYCLE_STYLES: Record<Lifecycle, string> = {
  ACTIVE: "border-[#34d399]/45 bg-[#34d399]/10 text-[#6ee7b7]",
  PROBATION: "border-[#fbbf24]/45 bg-[#fbbf24]/10 text-[#fde68a]",
  QUARANTINED: "border-[#f97316]/55 bg-[#f97316]/15 text-[#fdba74]",
  REVOKED: "border-[#f87171]/50 bg-[#93000a]/35 text-[#fecaca]",
};

const PRESENCE_STYLES: Record<Presence, string> = {
  ONLINE: "border-[#f5b971]/45 bg-[#f5b971]/12 text-[#ffddb8]",
  BUSY: "border-[#d99242]/50 bg-[#d99242]/15 text-[#f5b971]",
  DRAINING: "border-[#fbbf24]/45 bg-[#fbbf24]/10 text-[#fde68a]",
  OFFLINE: "border-[rgba(255,232,198,0.14)] bg-[#1d1b19]/80 text-[#9f8e7e]",
};

const TASK_STYLES: Record<TaskState, string> = {
  DRAFT: "border-[rgba(255,232,198,0.14)] bg-[#1d1b19] text-[#d7c3b2]",
  OPEN: "border-[#f5b971]/40 bg-[#f5b971]/10 text-[#ffddb8]",
  BIDDING: "border-[#d99242]/50 bg-[#d99242]/15 text-[#f5b971]",
  ASSIGNED: "border-[#fbbf24]/45 bg-[#fbbf24]/12 text-[#fde68a]",
  IN_PROGRESS: "border-[#fbbf24]/55 bg-[#fbbf24]/15 text-[#fbbf24]",
  COMPLETED: "border-[#34d399]/45 bg-[#34d399]/10 text-[#6ee7b7]",
  FAILED: "border-[#f87171]/50 bg-[#93000a]/35 text-[#fecaca]",
  CANCELLED: "border-[rgba(255,232,198,0.12)] bg-[#141210] text-[#9f8e7e]",
  EXPIRED: "border-orange-500/45 bg-orange-500/12 text-orange-300",
};

export function LifecycleBadge({ status }: { status: Lifecycle }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${LIFECYCLE_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function PresenceBadge({ availability }: { availability: Presence }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${PRESENCE_STYLES[availability]}`}
    >
      {availability}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: TaskState | string }) {
  const cls =
    TASK_STYLES[status as TaskState] ??
    "border-[rgba(255,232,198,0.14)] bg-[#1d1b19] text-[#d7c3b2]";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${cls}`}>
      {status}
    </span>
  );
}

export function MemoStatusBadge({ status }: { status: MemoStatus | ExecutionStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center rounded-full border border-[rgba(255,232,198,0.12)] bg-[#141210] px-2.5 py-0.5 font-mono text-[11px] text-[#9f8e7e]">
        NO MEMO
      </span>
    );
  }
  const style =
    status === "COMPLETE" || status === "COMPLETED"
      ? "border-[#34d399]/45 bg-[#34d399]/10 text-[#6ee7b7]"
      : status === "INSUFFICIENT_EVIDENCE"
        ? "border-[#fbbf24]/60 bg-[#fbbf24]/15 text-[#fde68a]"
        : "border-[#f87171]/50 bg-[#93000a]/35 text-[#fecaca]";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${style}`}>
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
