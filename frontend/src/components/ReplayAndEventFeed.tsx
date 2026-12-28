"use client";

import { History, Radio, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { aegisApi, ApiError } from "@/lib/api";
import type { StreamStatus } from "@/lib/stream";
import type { EventView, TaskReplayView, TaskSpec } from "@/lib/types";
import {
  describeEventType,
  HardwareBayPanel,
  HardwareKpiPocket,
} from "./HardwarePrimitives";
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

const CATEGORY_LABELS: { id: EventCategory; label: string }[] = [
  { id: "ALL", label: "All Events" },
  { id: "AUTH", label: "Identity & Access" },
  { id: "GOVERNANCE", label: "Trust & Penalties" },
  { id: "EXECUTION", label: "Audits & Handoffs" },
  { id: "MARKET", label: "Tasks & Selection" },
];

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
      setReplayError(
        err instanceof ApiError ? `${err.code}: ${err.message}` : "Audit verification failed",
      );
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
      describeEventType(ev.event_type).toLowerCase().includes(q) ||
      (ev.actor_id ?? "").toLowerCase().includes(q) ||
      (ev.task_id ?? "").toLowerCase().includes(q) ||
      ev.event_hash.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <HardwareBayPanel
        title="Audit History Verification"
        subtitle="Re-verifies tamper-evident ledger continuity, candidate selection determinism, and co-task receipts from genesis"
        icon={<History className="h-4 w-4 text-[#DFC38F]" />}
        headerAction={
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="replay-task-select" className="text-xs font-medium text-[#A1ABBC]">
              Select Audit Task
            </label>
            <select
              id="replay-task-select"
              aria-label="Select task to replay"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="rounded-lg border border-[#C7A978]/40 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#EEF2F6]"
            >
              {tasks.length === 0 ? (
                <option value="">No tasks available</option>
              ) : (
                tasks.map((task) => (
                  <option key={task.task_id} value={task.task_id}>
                    {task.task_id} ({task.status})
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={!connected || !selectedTaskId || loadingReplay}
              onClick={() => void runReplay(selectedTaskId)}
              className="aegis-gold-pad rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
            >
              {loadingReplay ? "Verifying..." : "Verify Audit History"}
            </button>
          </div>
        }
      >
        {!connected ? (
          <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
            Standby — audit verification awaits backend API connection.
          </p>
        ) : replayError ? (
          <p className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 p-3 font-mono text-xs text-[#FFB4AB]">
            {replayError}
          </p>
        ) : replay ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <HardwareKpiPocket
                label="Audit Ledger Integrity"
                value={
                  replay.chain_valid
                    ? `Verified (${replay.verified_event_count})`
                    : "Tamper Alert"
                }
                hint="Sequential cryptographic chain check from record #1"
                tone={replay.chain_valid ? "healthy" : "danger"}
              />
              <HardwareKpiPocket
                label="Selection Replay"
                value={replay.discovery_replays_valid ? "Verified Match" : "Mismatch Detected"}
                hint="Independent deterministic agent ranking recomputation"
                tone={replay.discovery_replays_valid ? "healthy" : "danger"}
              />
              <HardwareKpiPocket
                label="Handoff Receipt Proofs"
                value={replay.receipt_verifications_valid ? "Verified" : "Forged"}
                hint="Co-task deliverables & signature integrity check"
                tone={replay.receipt_verifications_valid ? "healthy" : "danger"}
              />
              <HardwareKpiPocket
                label="Deterministic Replay Hash"
                value={shortHash(replay.replay_hash)}
                hint={`Current status: ${replay.task_status}`}
                tone="gold"
              />
            </div>

            <div className="aegis-well p-4">
              <p className="text-xs font-medium text-[#A1ABBC]">Task Lifecycle Progression</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-xs">
                {replay.status_timeline.map((step, i) => (
                  <span key={`${step}-${i}`} className="flex items-center gap-2">
                    <span className="rounded border border-[#C7A978]/45 bg-[#C7A978]/14 px-2.5 py-0.5 text-[#DFC38F]">
                      {step}
                    </span>
                    {i < replay.status_timeline.length - 1 && (
                      <span className="text-[#A1ABBC]">-&gt;</span>
                    )}
                  </span>
                ))}
              </div>
              <details className="mt-3 font-mono text-xs text-[#A1ABBC]">
                <summary className="cursor-pointer text-[#C7A978]">
                  Technical replay hash &amp; verified receipts ({replay.receipt_ids.length})
                </summary>
                <p className="mt-1.5 break-all text-[#DFC38F]">
                  replay_hash: {replay.replay_hash}
                </p>
                {replay.receipt_ids.length > 0 && (
                  <p className="mt-1 break-all">
                    receipts: {replay.receipt_ids.join(", ")}
                  </p>
                )}
              </details>
            </div>

            <div className="aegis-well overflow-x-auto p-3.5">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#C7A978]/15 bg-[#14171C] text-xs font-medium text-[#A1ABBC]">
                  <tr>
                    <th className="px-3 py-2">Seq</th>
                    <th className="px-3 py-2">Activity</th>
                    <th className="px-3 py-2">Actor</th>
                    <th className="px-3 py-2">Payload Digest</th>
                    <th className="px-3 py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]/8 text-[#EEF2F6]">
                  {traceEvents.map((ev) => (
                    <tr
                      key={ev.sequence_number}
                      onClick={() => onInspectItem?.({ kind: "event", event: ev })}
                      className="cursor-pointer hover:bg-[#191C22]"
                    >
                      <td className="px-3 py-2 font-mono text-xs tabular-nums text-[#DFC38F]">
                        #{ev.sequence_number}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#EEF2F6]">
                          {describeEventType(ev.event_type)}
                        </div>
                        <div className="font-mono text-xs text-[#A1ABBC]">{ev.event_type}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{ev.actor_id ?? "system"}</td>
                      <td className="px-3 py-2 font-mono text-xs text-[#A1ABBC]">
                        {shortHash(ev.payload_hash)}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs tabular-nums text-[#A1ABBC]">
                        {formatMs(ev.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="p-4 text-sm text-[#A1ABBC]">Select a task to verify its audit trail.</p>
        )}
      </HardwareBayPanel>

      <HardwareBayPanel
        title="Live Activity & Security Feed"
        subtitle={
          connected
            ? `Status: ${streamStatus === "live" ? "Connected" : streamStatus}${
                lastHeartbeatSeq !== null ? ` · last stream heartbeat #${lastHeartbeatSeq}` : ""
              }${malformedCount > 0 ? ` · ${malformedCount} invalid frames filtered` : ""}`
            : "Disconnected — live feed awaits API uplink"
        }
        icon={<Radio className="h-4 w-4 text-[#34D399]" />}
        headerAction={
          <div className="flex flex-wrap gap-1.5 text-xs">
            {CATEGORY_LABELS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`rounded border px-2.5 py-1 transition ${
                  category === cat.id
                    ? "border-[#DFC38F]/70 bg-[#C7A978]/18 font-medium text-[#DFC38F]"
                    : "border-[#EEF2F6]/12 bg-[#0B0D10] text-[#A1ABBC] hover:text-[#EEF2F6]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        }
      >
        {!connected ? (
          <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
            Standby — live security activity stream awaits backend uplink.
          </p>
        ) : filteredEvents.length === 0 ? (
          <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
            No matching audit events recorded in this stream window yet.
          </p>
        ) : (
          <ul className="max-h-96 space-y-2 overflow-y-auto">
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
                    className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition ${
                      severe
                        ? "border-[#EF4444]/45 bg-[#93000A]/25 text-[#FFB4AB] hover:border-[#EF4444]"
                        : "border-[#C7A978]/18 bg-[#0B0D10] text-[#EEF2F6] hover:border-[#DFC38F]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <ShieldCheck className="h-4 w-4 text-[#C7A978]" />
                      <span className="font-mono text-xs tabular-nums text-[#DFC38F]">
                        #{ev.sequence_number}
                      </span>
                      <span className="text-sm font-medium">{describeEventType(ev.event_type)}</span>
                      <span className="font-mono text-xs text-[#A1ABBC]">
                        {ev.actor_id ?? "system"}
                        {ev.task_id ? ` · ${ev.task_id}` : ""}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[#A1ABBC]">
                      {shortHash(ev.event_hash)} · {formatMs(ev.timestamp)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </HardwareBayPanel>
    </div>
  );
}
