"use client";

import { History, Radio, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { aegisApi, ApiError } from "@/lib/api";
import type { StreamStatus } from "@/lib/stream";
import type { EventView, TaskReplayView, TaskSpec } from "@/lib/types";
import type { InspectorItem } from "./InspectorDrawer";
import { formatMs, shortHash } from "./StatusBadges";

interface ReplayAndEventFeedProps {
  connected: boolean;
  tasks: TaskSpec[];
  events: EventView[];
  streamStatus: StreamStatus;
  malformedCount: number;
  lastHeartbeatSeq: number | null;
  globalQuery?: string;
  onInspectItem?: (item: InspectorItem) => void;
}

type EventCategory = "ALL" | "AUTH" | "GOVERNANCE" | "EXECUTION" | "MARKET";

function matchesCategory(ev: EventView, category: EventCategory): boolean {
  if (category === "ALL") return true;
  if (category === "AUTH") {
    return (
      ev.event_type.includes("AUTH") ||
      ev.event_type.includes("KEY_") ||
      ev.event_type.includes("LEASE")
    );
  }
  if (category === "GOVERNANCE") {
    return (
      ev.event_type.includes("SLASH") ||
      ev.event_type.includes("DEFECT") ||
      ev.event_type.includes("KILLED") ||
      ev.event_type.includes("FROZEN") ||
      ev.event_type.includes("PROBATED") ||
      ev.event_type.includes("QUARANTINED") ||
      ev.event_type.includes("TRUST")
    );
  }
  if (category === "EXECUTION") {
    return (
      ev.event_type.includes("EXECUTION") ||
      ev.event_type.includes("AUDIT_TEAM") ||
      ev.event_type.includes("CLAIM") ||
      ev.event_type.includes("VERDICT") ||
      ev.event_type.includes("RECEIPT") ||
      ev.event_type.includes("RETRY")
    );
  }
  return (
    ev.event_type.includes("TASK") ||
    ev.event_type.includes("BID") ||
    ev.event_type.includes("DISCOVERY")
  );
}

export function ReplayAndEventFeed({
  connected,
  tasks,
  events,
  streamStatus,
  malformedCount,
  lastHeartbeatSeq,
  globalQuery = "",
  onInspectItem,
}: ReplayAndEventFeedProps) {
  const [category, setCategory] = useState<EventCategory>("ALL");
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [replay, setReplay] = useState<TaskReplayView | null>(null);
  const [traceEvents, setTraceEvents] = useState<EventView[]>([]);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);

  useEffect(() => {
    if (tasks.length > 0 && !tasks.some((t) => t.task_id === selectedTaskId)) {
      const preferred = tasks.find((t) => t.task_id === "audit_p4") ?? tasks[0];
      setSelectedTaskId(preferred.task_id);
    }
  }, [tasks, selectedTaskId]);

  async function runReplay(taskId: string) {
    if (!connected || !taskId) return;
    setLoadingReplay(true);
    setReplayError(null);
    try {
      const [replayData, tracePage] = await Promise.all([
        aegisApi.replayTaskTrace(taskId),
        aegisApi.getTaskTrace(taskId, 100, 0),
      ]);
      setReplay(replayData);
      setTraceEvents(tracePage.items);
    } catch (err) {
      setReplay(null);
      setTraceEvents([]);
      setReplayError(err instanceof ApiError ? `${err.code}: ${err.message}` : "Replay failed");
    } finally {
      setLoadingReplay(false);
    }
  }

  useEffect(() => {
    if (connected && selectedTaskId) {
      void runReplay(selectedTaskId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, selectedTaskId]);

  const q = globalQuery.trim().toLowerCase();
  const filteredEvents = events.filter((ev) => {
    if (!matchesCategory(ev, category)) return false;
    if (!q) return true;
    return (
      ev.event_type.toLowerCase().includes(q) ||
      (ev.actor_id ?? "").toLowerCase().includes(q) ||
      (ev.task_id ?? "").toLowerCase().includes(q) ||
      ev.event_hash.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <section className="aegis-bay p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6]/10 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold text-[#EEF2F6]">
              <History className="h-4 w-4 text-[#C7A978]" />
              Historical Task Replay (`/trace/{"{task_id}"}/replay`)
            </h2>
            <p className="text-sm text-[#9AA4B2]">
              Re-verifies hash chain from genesis, TaskHistory transitions, Discovery snapshots, and
              all co-task receipts cleanly even while network freeze is active.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Select task to replay"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="rounded-lg border border-[#C7A978]/35 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#EEF2F6]"
            >
              {tasks.length === 0 ? (
                <option value="">No tasks available</option>
              ) : (
                tasks.map((task) => (
                  <option key={task.task_id} value={task.task_id}>
                    {task.task_id} [{task.status}]
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={!connected || !selectedTaskId || loadingReplay}
              onClick={() => void runReplay(selectedTaskId)}
              className="rounded-lg border border-[#E4C491]/70 bg-[#C7A978] px-3 py-1.5 font-mono text-xs font-semibold text-[#0B0D10] hover:bg-[#E4C491] disabled:opacity-40"
            >
              {loadingReplay ? "Replaying..." : "Verify & Replay"}
            </button>
          </div>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/15 bg-[#0B0D10] p-6 text-center text-sm text-[#9AA4B2]">
            Standby mode · Hash-Chained Ledger awaits backend uplink.
          </p>
        ) : replayError ? (
          <p className="mt-3 rounded border border-[#EF4444]/45 bg-[#93000A]/30 p-3 font-mono text-xs text-[#FFB4AB]">
            {replayError}
          </p>
        ) : replay ? (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 font-mono text-xs md:grid-cols-4">
              <div className="aegis-well p-3.5">
                <span className="text-[#9AA4B2]">Ledger Chain</span>
                <p
                  className={
                    replay.chain_valid
                      ? "mt-1 text-base font-semibold tabular-nums text-[#34D399]"
                      : "mt-1 text-base font-semibold text-[#EF4444]"
                  }
                >
                  {replay.chain_valid ? `VALID (${replay.verified_event_count})` : "CORRUPT"}
                </p>
              </div>
              <div className="aegis-well p-3.5">
                <span className="text-[#9AA4B2]">Discovery Replay</span>
                <p
                  className={
                    replay.discovery_replays_valid
                      ? "mt-1 text-base font-semibold text-[#34D399]"
                      : "mt-1 text-base font-semibold text-[#EF4444]"
                  }
                >
                  {replay.discovery_replays_valid ? "VERIFIED" : "MISMATCH"}
                </p>
              </div>
              <div className="aegis-well p-3.5">
                <span className="text-[#9AA4B2]">Receipt Proofs</span>
                <p
                  className={
                    replay.receipt_verifications_valid
                      ? "mt-1 text-base font-semibold text-[#34D399]"
                      : "mt-1 text-base font-semibold text-[#EF4444]"
                  }
                >
                  {replay.receipt_verifications_valid ? "VERIFIED" : "FORGED"}
                </p>
              </div>
              <div className="aegis-well p-3.5">
                <span className="text-[#9AA4B2]">Deterministic Replay Hash</span>
                <p className="mt-1 text-base font-semibold text-[#E4C491]">
                  {shortHash(replay.replay_hash)}
                </p>
              </div>
            </div>

            <div className="aegis-well p-3.5">
              <p className="font-mono text-xs text-[#9AA4B2]">State Machine Timeline</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs">
                {replay.status_timeline.map((step, i) => (
                  <span key={`${step}-${i}`} className="flex items-center gap-2">
                    <span className="rounded border border-[#C7A978]/45 bg-[#C7A978]/12 px-2.5 py-0.5 text-[#E4C491]">
                      {step}
                    </span>
                    {i < replay.status_timeline.length - 1 && (
                      <span className="text-[#9AA4B2]">-&gt;</span>
                    )}
                  </span>
                ))}
              </div>
            </div>

            <div className="aegis-well overflow-x-auto p-3.5">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#EEF2F6]/10 text-[#9AA4B2]">
                  <tr>
                    <th className="py-1.5 pr-2">Seq</th>
                    <th className="py-1.5 pr-2">Event Type</th>
                    <th className="py-1.5 pr-2">Actor</th>
                    <th className="py-1.5 pr-2">Payload Hash</th>
                    <th className="py-1.5">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]/8 text-[#EEF2F6]">
                  {traceEvents.map((ev) => (
                    <tr
                      key={ev.sequence_number}
                      onClick={() => onInspectItem?.({ kind: "event", event: ev })}
                      className="cursor-pointer transition-colors hover:bg-[#1F242B]"
                    >
                      <td className="py-2 pr-2 tabular-nums text-[#E4C491]">
                        #{ev.sequence_number}
                      </td>
                      <td className="py-2 pr-2 font-semibold">{ev.event_type}</td>
                      <td className="py-2 pr-2">{ev.actor_id ?? "—"}</td>
                      <td className="py-2 pr-2 text-[#9AA4B2]">{shortHash(ev.payload_hash)}</td>
                      <td className="py-2 tabular-nums text-[#9AA4B2]">
                        {formatMs(ev.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-[#9AA4B2]">Select a task to replay.</p>
        )}
      </section>

      <section className="aegis-bay p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6]/10 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold text-[#EEF2F6]">
              <Radio className="h-4 w-4 text-[#34D399]" />
              Security Event Feed (SSE `/api/v1/ledger/stream`)
            </h2>
            <p className="text-sm text-[#9AA4B2]">
              Stream state: <span className="font-mono">{streamStatus.toUpperCase()}</span>
              {lastHeartbeatSeq !== null ? ` · heartbeat seq #${lastHeartbeatSeq}` : ""}
              {malformedCount > 0 ? ` · ${malformedCount} malformed frames dropped` : ""}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 font-mono text-xs">
            {(["ALL", "AUTH", "GOVERNANCE", "EXECUTION", "MARKET"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded border px-2.5 py-1 transition ${
                  category === cat
                    ? "border-[#C7A978]/65 bg-[#C7A978]/15 text-[#E4C491]"
                    : "border-[#EEF2F6]/12 bg-[#0B0D10] text-[#9AA4B2] hover:text-[#EEF2F6]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/15 bg-[#0B0D10] p-6 text-center text-sm text-[#9AA4B2]">
            Standby mode · Live SSE security stream awaits backend uplink.
          </p>
        ) : filteredEvents.length === 0 ? (
          <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/15 p-6 text-center text-sm text-[#9AA4B2]">
            No matching ledger events in stream window yet.
          </p>
        ) : (
          <ul className="mt-3 max-h-96 space-y-1.5 overflow-y-auto font-mono text-xs">
            {filteredEvents.map((ev) => {
              const severe =
                ev.event_type.includes("REJECTED") ||
                ev.event_type.includes("SLASHED") ||
                ev.event_type.includes("DEFECT") ||
                ev.event_type.includes("KILLED") ||
                ev.event_type.includes("FROZEN") ||
                ev.event_type.includes("REVOKED");
              return (
                <li key={ev.sequence_number}>
                  <button
                    type="button"
                    onClick={() => onInspectItem?.({ kind: "event", event: ev })}
                    className={`flex w-full flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-left transition ${
                      severe
                        ? "border-[#EF4444]/45 bg-[#93000A]/25 text-[#FFB4AB] hover:border-[#EF4444]"
                        : "border-[#EEF2F6]/10 bg-[#0B0D10] text-[#EEF2F6] hover:border-[#C7A978]/50"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#9AA4B2]" />
                      <span className="tabular-nums text-[#E4C491]">#{ev.sequence_number}</span>
                      <span className="font-semibold">{ev.event_type}</span>
                      {ev.actor_id && <span className="text-[#9AA4B2]">actor={ev.actor_id}</span>}
                      {ev.task_id && <span className="text-[#9AA4B2]">task={ev.task_id}</span>}
                    </div>
                    <span className="tabular-nums text-[#9AA4B2]">
                      {shortHash(ev.event_hash)} · {formatMs(ev.timestamp)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
