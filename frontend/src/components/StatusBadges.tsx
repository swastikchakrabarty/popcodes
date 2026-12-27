"use client";

import type { ExecutionStatus, Lifecycle, MemoStatus, Presence, TaskState } from "@/lib/types";

const LIFECYCLE_STYLES: Record<Lifecycle, string> = {
  ACTIVE: "border-[#4edea3]/45 bg-[#4edea3]/10 text-[#4edea3]",
  PROBATION: "border-[#ffb95f]/45 bg-[#ffb95f]/10 text-[#ffb95f]",
  QUARANTINED: "border-[#f97316]/55 bg-[#f97316]/15 text-[#fdba74]",
  REVOKED: "border-[#ffb4ab]/50 bg-[#93000a]/35 text-[#ffb4ab]",
};

const PRESENCE_STYLES: Record<Presence, string> = {
  ONLINE: "border-[#2fd9f4]/45 bg-[#2fd9f4]/10 text-[#2fd9f4]",
  BUSY: "border-indigo-400/45 bg-indigo-500/15 text-indigo-300",
  DRAINING: "border-[#ffb95f]/45 bg-[#ffb95f]/10 text-[#ffddb8]",
  OFFLINE: "border-[#3d494c]/70 bg-[#1a202b] text-[#869397]",
};

const TASK_STYLES: Record<TaskState, string> = {
  DRAFT: "border-[#3d494c] bg-[#1a202b] text-[#bcc9cd]",
  OPEN: "border-sky-400/45 bg-sky-500/10 text-sky-300",
  BIDDING: "border-[#2fd9f4]/45 bg-[#2fd9f4]/10 text-[#a2eeff]",
  ASSIGNED: "border-indigo-400/45 bg-indigo-500/10 text-indigo-300",
  IN_PROGRESS: "border-[#ffb95f]/45 bg-[#ffb95f]/10 text-[#ffb95f]",
  COMPLETED: "border-[#4edea3]/45 bg-[#4edea3]/10 text-[#4edea3]",
  FAILED: "border-[#ffb4ab]/50 bg-[#93000a]/35 text-[#ffb4ab]",
  CANCELLED: "border-[#3d494c]/70 bg-[#161c27] text-[#869397]",
  EXPIRED: "border-orange-500/45 bg-orange-500/10 text-orange-300",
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
  const cls = TASK_STYLES[status as TaskState] ?? "border-[#3d494c] bg-[#1a202b] text-[#bcc9cd]";
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] ${cls}`}>
      {status}
    </span>
  );
}

export function MemoStatusBadge({ status }: { status: MemoStatus | ExecutionStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center rounded border border-[#3d494c] bg-[#161c27] px-2 py-0.5 font-mono text-[11px] text-[#869397]">
        NO MEMO
      </span>
    );
  }
  const style =
    status === "COMPLETE" || status === "COMPLETED"
      ? "border-[#4edea3]/45 bg-[#4edea3]/10 text-[#4edea3]"
      : status === "INSUFFICIENT_EVIDENCE"
        ? "border-[#ffb95f]/60 bg-[#ffb95f]/15 text-[#ffb95f]"
        : "border-[#ffb4ab]/50 bg-[#93000a]/35 text-[#ffb4ab]";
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
