"use client";

import { AlertCircle, Award, Scale } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { aegisApi, ApiError } from "@/lib/api";
import type { BidView, Discovery, TaskSpec } from "@/lib/types";
import type { InspectorItem } from "./InspectorDrawer";
import { shortHash, TaskStatusBadge } from "./StatusBadges";

interface DiscoveryAuctionInspectorProps {
  connected: boolean;
  tasks: TaskSpec[];
  globalQuery?: string;
  onInspectItem?: (item: InspectorItem) => void;
}

export function DiscoveryAuctionInspector({
  connected,
  tasks,
  globalQuery = "",
  onInspectItem,
}: DiscoveryAuctionInspectorProps) {
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [ranking, setRanking] = useState<Discovery | null>(null);
  const [bids, setBids] = useState<BidView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const q = globalQuery.trim().toLowerCase();
  const visibleTasks = q
    ? tasks.filter(
        (t) =>
          t.task_id.toLowerCase().includes(q) ||
          t.title.toLowerCase().includes(q) ||
          t.status.toLowerCase().includes(q),
      )
    : tasks;

  useEffect(() => {
    const pool = visibleTasks.length > 0 ? visibleTasks : tasks;
    if (pool.length > 0 && !pool.some((t) => t.task_id === selectedTaskId)) {
      const preferred = pool.find((t) => t.status !== "DRAFT") ?? pool[0];
      setSelectedTaskId(preferred.task_id);
    }
  }, [tasks, visibleTasks, selectedTaskId]);

  useEffect(() => {
    if (!connected || !selectedTaskId) {
      setRanking(null);
      setBids([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void Promise.all([
      aegisApi.getTaskRanking(selectedTaskId).catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }),
      aegisApi.getTaskBids(selectedTaskId, 50, 0),
    ])
      .then(([rankRes, bidPage]) => {
        if (cancelled) return;
        setRanking(rankRes);
        setBids(bidPage.items);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError ? `${err.code}: ${err.message}` : "Failed to load discovery auction",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, selectedTaskId]);

  const chartData = (ranking?.ranked_candidates ?? []).map((ev) => ({
    agent_id: ev.agent_id,
    Total: ev.score ?? 0,
    Capability: ev.components.capability_fit,
    Trust: ev.components.effective_trust,
    Capacity: ev.components.available_capacity,
    Stake: ev.components.stake_sufficiency,
    Reliability: ev.components.historical_reliability,
  }));

  return (
    <section className="aegis-glass space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(255,232,198,0.10)] pb-3">
        <div>
          <h2 className="font-display flex items-center gap-2 text-sm font-semibold text-[#e8e1dd]">
            <Scale className="h-4 w-4 text-[#f5b971]" />
            Discovery Auction Inspector
          </h2>
          <p className="text-xs text-[#9f8e7e]">
            Deterministic integer basis-point scoring (0..10000 bp) with explainable rejections
            and 5-level tie-breaking. Click any candidate row for breakdown details.
          </p>
        </div>

        <select
          aria-label="Select task for auction inspection"
          value={selectedTaskId}
          onChange={(e) => setSelectedTaskId(e.target.value)}
          className="rounded-xl border border-[rgba(255,232,198,0.14)] bg-[#141210]/85 px-3 py-1.5 font-mono text-xs text-[#e8e1dd]"
        >
          {visibleTasks.length === 0 ? (
            <option value="">No matching tasks</option>
          ) : (
            visibleTasks.map((task) => (
              <option key={task.task_id} value={task.task_id}>
                {task.task_id} [{task.status}]
              </option>
            ))
          )}
        </select>
      </div>

      {!connected ? (
        <p className="rounded-xl border border-dashed border-[rgba(255,232,198,0.14)] bg-[#141210]/50 p-6 text-center text-xs text-[#9f8e7e]">
          Standby mode · Discovery Arena awaits backend uplink.
        </p>
      ) : error ? (
        <p className="rounded-xl border border-[#f87171]/45 bg-[#3a1614]/60 p-3 font-mono text-xs text-[#fecaca]">
          {error}
        </p>
      ) : loading ? (
        <p className="p-4 text-xs text-[#9f8e7e]">Evaluating discovery snapshot...</p>
      ) : !ranking ? (
        <div className="rounded-xl border border-dashed border-[rgba(255,232,198,0.14)] p-4 text-xs text-[#9f8e7e]">
          <p>No discovery run recorded yet for task `{selectedTaskId || "—"}`.</p>
          <p className="mt-1 font-mono text-[11px] text-[#9f8e7e]">
            Submitted bids currently on record: {bids.length}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="aegis-glass-subtle p-3.5">
              <div className="flex items-center justify-between text-[11px] text-[#9f8e7e]">
                <span>Selected Winner</span>
                <Award className="h-3.5 w-3.5 text-[#34d399]" />
              </div>
              {ranking.selected_agent ? (
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#34d399]">
                  {ranking.selected_agent} ({ranking.selected_score} bp)
                </p>
              ) : (
                <p className="mt-1 flex items-center gap-1.5 font-mono text-xs font-semibold text-[#fbbf24]">
                  <AlertCircle className="h-3.5 w-3.5" />
                  NO ELIGIBLE AGENT SELECTED
                </p>
              )}
              <p className="mt-1 font-mono text-[11px] text-[#9f8e7e]">
                Policy: {ranking.ranking_policy_version}
              </p>
            </div>

            <div className="aegis-glass-subtle p-3.5 font-mono text-xs">
              <span className="text-[11px] text-[#9f8e7e]">Candidate Pool</span>
              <p className="mt-1 tabular-nums text-[#e8e1dd]">
                {ranking.eligible_candidate_count} eligible / {ranking.evaluated_candidate_count}{" "}
                evaluated
              </p>
              <p className="mt-1 text-[11px] text-[#9f8e7e]">
                Decision Hash: {shortHash(ranking.decision_hash)}
              </p>
            </div>

            <div className="aegis-glass-subtle p-3.5 text-xs">
              <span className="font-mono text-[11px] text-[#9f8e7e]">Deterministic Tie-Break</span>
              <p className="mt-1 text-[11px] text-[#d7c3b2]">
                1. Total Score · 2. Effective Trust · 3. Capability Fit · 4. Lowest Workload · 5.
                Lexicographical `agent_id`
              </p>
            </div>
          </div>

          {chartData.length > 0 && (
            <div className="aegis-glass-subtle h-64 w-full p-3.5">
              <p className="mb-2 font-mono text-[11px] text-[#9f8e7e]">
                Eligible Candidate Component Breakdown (Basis Points)
              </p>
              <ResponsiveContainer width="100%" height="88%">
                <BarChart data={chartData}>
                  <CartesianGrid stroke="rgba(255,232,198,0.08)" strokeDasharray="3 3" />
                  <XAxis dataKey="agent_id" stroke="#9f8e7e" fontSize={11} />
                  <YAxis domain={[0, 10000]} stroke="#9f8e7e" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#1d1b19",
                      borderColor: "rgba(255,232,198,0.16)",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="Total" fill="#f5b971" />
                  <Bar dataKey="Trust" fill="#34d399" />
                  <Bar dataKey="Stake" fill="#fbbf24" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="aegis-glass-subtle p-3.5">
              <h3 className="font-mono text-xs font-semibold text-[#34d399]">
                Ranked Candidates &amp; Alternates ({ranking.ranked_candidates.length})
              </h3>
              {ranking.ranked_candidates.length === 0 ? (
                <p className="mt-2 text-xs text-[#fbbf24]">
                  All evaluated candidates failed eligibility requirements.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="border-b border-[rgba(255,232,198,0.10)] text-[#9f8e7e]">
                      <tr>
                        <th className="py-1.5 pr-2">Rank</th>
                        <th className="py-1.5 pr-2">Agent</th>
                        <th className="py-1.5 pr-2">Score</th>
                        <th className="py-1.5 pr-2">Trust</th>
                        <th className="py-1.5">Load</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(255,232,198,0.07)] text-[#e8e1dd]">
                      {ranking.ranked_candidates.map((cand, idx) => (
                        <tr
                          key={cand.agent_id}
                          onClick={() =>
                            onInspectItem?.({
                              kind: "candidate",
                              evaluation: cand,
                              taskId: selectedTaskId,
                            })
                          }
                          className="cursor-pointer transition-colors hover:bg-[#1d1b19]"
                        >
                          <td className="py-1.5 pr-2">
                            {idx === 0 ? (
                              <span className="text-[#34d399]">#1 WINNER</span>
                            ) : (
                              `#${idx + 1} ALT`
                            )}
                          </td>
                          <td className="py-1.5 pr-2 font-semibold">{cand.agent_id}</td>
                          <td className="py-1.5 pr-2 tabular-nums text-[#f5b971]">
                            {cand.score} bp
                          </td>
                          <td className="py-1.5 pr-2 tabular-nums">
                            {cand.components.effective_trust} bp
                          </td>
                          <td className="py-1.5 tabular-nums">{cand.workload}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="aegis-glass-subtle p-3.5">
              <h3 className="font-mono text-xs font-semibold text-[#f87171]">
                Rejected Candidates (`why_rejected`) ({ranking.rejected_candidates.length})
              </h3>
              {ranking.rejected_candidates.length === 0 ? (
                <p className="mt-2 text-xs text-[#9f8e7e]">Zero candidates rejected.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {ranking.rejected_candidates.map((rej) => (
                    <button
                      type="button"
                      key={rej.agent_id}
                      onClick={() =>
                        onInspectItem?.({
                          kind: "candidate",
                          evaluation: rej,
                          taskId: selectedTaskId,
                        })
                      }
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(255,232,198,0.08)] bg-[#0b0a09]/80 px-2.5 py-1.5 text-left font-mono text-[11px] transition hover:border-[#f87171]/50"
                    >
                      <span className="text-[#e8e1dd]">{rej.agent_id}</span>
                      <div className="flex flex-wrap gap-1">
                        {rej.rejection_reasons.map((reason) => (
                          <span
                            key={reason}
                            className="rounded-full border border-[#f87171]/45 bg-[#93000a]/30 px-2 py-0.5 text-[10px] text-[#fecaca]"
                          >
                            {reason}
                          </span>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {bids.length > 0 && (
            <div className="aegis-glass-subtle p-3.5">
              <h3 className="font-mono text-xs font-semibold text-[#d7c3b2]">
                Submitted Bids ({bids.length})
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="border-b border-[rgba(255,232,198,0.10)] text-[#9f8e7e]">
                    <tr>
                      <th className="py-1 pr-2">Bid ID</th>
                      <th className="py-1 pr-2">Agent</th>
                      <th className="py-1 pr-2">Status</th>
                      <th className="py-1 pr-2">Stake Offered</th>
                      <th className="py-1">Sig Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[rgba(255,232,198,0.07)] text-[#e8e1dd]">
                    {bids.map((b) => (
                      <tr key={b.bid_id}>
                        <td className="py-1 pr-2">{shortHash(b.bid_id)}</td>
                        <td className="py-1 pr-2">{b.agent_id}</td>
                        <td className="py-1 pr-2">
                          <TaskStatusBadge status={b.status} />
                        </td>
                        <td className="py-1 pr-2 tabular-nums">{b.stake_offered}</td>
                        <td className="py-1 text-[#9f8e7e]">{shortHash(b.signature_reference)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
