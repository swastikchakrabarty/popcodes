"use client";

import { History, Radio, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { aegisApi, ApiError } from "@/lib/api";
import type { StreamStatus } from "@/lib/stream";
import type { EventView, TaskReplayView, TaskSpec } from "@/lib/types";
import { formatMs, shortHash } from "./StatusBadges";

interface ReplayAndEventFeedProps {
  connected: boolean;
  tasks: TaskSpec[];
  events: EventView[];
  streamStatus: StreamStatus;
  malformedCount: number;
  lastHeartbeatSeq: number | null;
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
}: ReplayAndEventFeedProps) {
  const [category, setCategory] = useState<EventCategory>("ALL");
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [replay, setReplay] = useState<TaskReplayView | null>(null);
  const [traceEvents, setTraceEvents] = useState<EventView[]>([]);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);

  useEffect(() => {
    if (tasks.length > 0 && !tasks.some((t) => t.task_id === selectedTaskId)) {
      setSelectedTaskId(tasks[0].task_id);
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

  const filteredEvents = events.filter((ev) => matchesCategory(ev, category));

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800 bg-[#0d131f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <History className="h-4 w-4 text-cyan-400" />
              Historical Task Replay (`/trace/{"{task_id}"}/replay`)
            </h2>
            <p className="text-xs text-slate-400">
              Re-verifies hash chain from genesis, TaskHistory transitions, Discovery snapshots, and
              all co-task receipts cleanly even while network freeze is active.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Select task to replay"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-3 py-1.5 font-mono text-xs text-slate-200"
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
              className="rounded border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-cyan-200 disabled:opacity-40"
            >
              {loadingReplay ? "Replaying..." : "Verify & Replay"}
            </button>
          </div>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            Disconnected / No Data
          </p>
        ) : replayError ? (
          <p className="mt-3 rounded border border-rose-500/40 bg-rose-950/30 p-3 font-mono text-xs text-rose-300">
            {replayError}
          </p>
        ) : replay ? (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4 font-mono text-xs">
              <div className="rounded border border-slate-800 bg-[#080d16] p-3">
                <span className="text-[11px] text-slate-400">Ledger Chain</span>
                <p className={replay.chain_valid ? "mt-1 text-emerald-300" : "mt-1 text-rose-400"}>
                  {replay.chain_valid ? `VALID (${replay.verified_event_count})` : "CORRUPT"}
                </p>
              </div>
              <div className="rounded border border-slate-800 bg-[#080d16] p-3">
                <span className="text-[11px] text-slate-400">Discovery Replay</span>
                <p
                  className={
                    replay.discovery_replays_valid ? "mt-1 text-emerald-300" : "mt-1 text-rose-400"
                  }
                >
                  {replay.discovery_replays_valid ? "VERIFIED" : "MISMATCH"}
                </p>
              </div>
              <div className="rounded border border-slate-800 bg-[#080d16] p-3">
                <span className="text-[11px] text-slate-400">Receipt Proofs</span>
                <p
                  className={
                    replay.receipt_verifications_valid
                      ? "mt-1 text-emerald-300"
                      : "mt-1 text-rose-400"
                  }
                >
                  {replay.receipt_verifications_valid ? "VERIFIED" : "FORGED"}
                </p>
              </div>
              <div className="rounded border border-slate-800 bg-[#080d16] p-3">
                <span className="text-[11px] text-slate-400">Deterministic Replay Hash</span>
                <p className="mt-1 text-cyan-300">{shortHash(replay.replay_hash)}</p>
              </div>
            </div>

            <div className="rounded border border-slate-800 bg-[#080d16] p-3">
              <p className="font-mono text-[11px] text-slate-400">State Machine Timeline</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs">
                {replay.status_timeline.map((step, i) => (
                  <span key={`${step}-${i}`} className="flex items-center gap-2">
                    <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-cyan-200">
                      {step}
                    </span>
                    {i < replay.status_timeline.length - 1 && (
                      <span className="text-slate-500">-&gt;</span>
                    )}
                  </span>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded border border-slate-800 bg-[#080d16] p-3">
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-1.5 pr-2">Seq</th>
                    <th className="py-1.5 pr-2">Event Type</th>
                    <th className="py-1.5 pr-2">Actor</th>
                    <th className="py-1.5 pr-2">Payload Hash</th>
                    <th className="py-1.5">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-200">
                  {traceEvents.map((ev) => (
                    <tr key={ev.sequence_number}>
                      <td className="py-1.5 pr-2 text-cyan-300">#{ev.sequence_number}</td>
                      <td className="py-1.5 pr-2 font-semibold">{ev.event_type}</td>
                      <td className="py-1.5 pr-2">{ev.actor_id ?? "—"}</td>
                      <td className="py-1.5 pr-2 text-slate-400">{shortHash(ev.payload_hash)}</td>
                      <td className="py-1.5 text-slate-400">{formatMs(ev.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-400">Select a task to replay.</p>
        )}
      </section>

      <section className="rounded-lg border border-slate-800 bg-[#0d131f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Radio className="h-4 w-4 text-emerald-400" />
              Security Event Feed (SSE `/api/v1/ledger/stream`)
            </h2>
            <p className="text-xs text-slate-400">
              Stream state: <span className="font-mono">{streamStatus.toUpperCase()}</span>
              {lastHeartbeatSeq !== null ? ` · heartbeat seq #${lastHeartbeatSeq}` : ""}
              {malformedCount > 0 ? ` · ${malformedCount} malformed frames dropped` : ""}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
            {(["ALL", "AUTH", "GOVERNANCE", "EXECUTION", "MARKET"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded border px-2.5 py-1 ${
                  category === cat
                    ? "border-cyan-500 bg-cyan-500/15 text-cyan-200"
                    : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            Disconnected / No Data
          </p>
        ) : filteredEvents.length === 0 ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            No matching ledger events in stream window yet.
          </p>
        ) : (
          <ul className="mt-3 max-h-96 space-y-1.5 overflow-y-auto font-mono text-[11px]">
            {filteredEvents.map((ev) => {
              const severe =
                ev.event_type.includes("REJECTED") ||
                ev.event_type.includes("SLASHED") ||
                ev.event_type.includes("KILLED") ||
                ev.event_type.includes("FROZEN") ||
                ev.event_type.includes("REVOKED");
              return (
                <li
                  key={ev.sequence_number}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 ${
                    severe
                      ? "border-rose-500/40 bg-rose-950/20 text-rose-200"
                      : "border-slate-800 bg-[#080d16] text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
                    <span className="text-cyan-300">#{ev.sequence_number}</span>
                    <span className="font-semibold">{ev.event_type}</span>
                    {ev.actor_id && <span className="text-slate-400">actor={ev.actor_id}</span>}
                    {ev.task_id && <span className="text-slate-400">task={ev.task_id}</span>}
                  </div>
                  <span className="text-slate-500">
                    {shortHash(ev.event_hash)} · {formatMs(ev.timestamp)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

