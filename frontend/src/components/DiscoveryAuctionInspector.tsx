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
    <section className="aegis-panel space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#3d494c]/55 pb-3">
        <div>
          <h2 className="font-display flex items-center gap-2 text-sm font-semibold text-[#dde2f2]">
            <Scale className="h-4 w-4 text-[#2fd9f4]" />
            Discovery Auction Inspector
          </h2>
          <p className="text-xs text-[#869397]">
            Deterministic integer basis-point scoring (0..10000 bp) with explainable rejections
            and 5-level tie-breaking. Click any candidate row for breakdown details.
          </p>
        </div>

        <select
          aria-label="Select task for auction inspection"
          value={selectedTaskId}
          onChange={(e) => setSelectedTaskId(e.target.value)}
          className="rounded border border-[#3d494c]/70 bg-[#080e19] px-3 py-1.5 font-mono text-xs text-[#dde2f2]"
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
        <p className="rounded border border-dashed border-[#3d494c]/60 p-6 text-center text-xs text-[#869397]">
          Disconnected / No Data
        </p>
      ) : error ? (
        <p className="rounded border border-[#ffb4ab]/45 bg-[#93000a]/25 p-3 font-mono text-xs text-[#ffb4ab]">
          {error}
        </p>
      ) : loading ? (
        <p className="p-4 text-xs text-[#869397]">Evaluating discovery snapshot...</p>
      ) : !ranking ? (
        <div className="rounded border border-dashed border-[#3d494c]/60 p-4 text-xs text-[#869397]">
          <p>No discovery run recorded yet for task `{selectedTaskId || "—"}`.</p>
          <p className="mt-1 font-mono text-[11px] text-[#869397]">
            Submitted bids currently on record: {bids.length}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3">
              <div className="flex items-center justify-between text-[11px] text-[#869397]">
                <span>Selected Winner</span>
                <Award className="h-3.5 w-3.5 text-[#4edea3]" />
              </div>
              {ranking.selected_agent ? (
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#4edea3]">
                  {ranking.selected_agent} ({ranking.selected_score} bp)
                </p>
              ) : (
                <p className="mt-1 flex items-center gap-1.5 font-mono text-xs font-semibold text-[#ffb95f]">
                  <AlertCircle className="h-3.5 w-3.5" />
                  NO ELIGIBLE AGENT SELECTED
                </p>
              )}
              <p className="mt-1 font-mono text-[11px] text-[#869397]">
                Policy: {ranking.ranking_policy_version}
              </p>
            </div>

            <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3 font-mono text-xs">
              <span className="text-[11px] text-[#869397]">Candidate Pool</span>
              <p className="mt-1 tabular-nums text-[#dde2f2]">
                {ranking.eligible_candidate_count} eligible / {ranking.evaluated_candidate_count}{" "}
                evaluated
              </p>
              <p className="mt-1 text-[11px] text-[#869397]">
                Decision Hash: {shortHash(ranking.decision_hash)}
              </p>
            </div>

            <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3 text-xs">
              <span className="font-mono text-[11px] text-[#869397]">Deterministic Tie-Break</span>
              <p className="mt-1 text-[11px] text-[#bcc9cd]">
                1. Total Score · 2. Effective Trust · 3. Capability Fit · 4. Lowest Workload · 5.
                Lexicographical `agent_id`
              </p>
            </div>
          </div>

          {chartData.length > 0 && (
            <div className="h-64 w-full rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3">
              <p className="mb-2 font-mono text-[11px] text-[#869397]">
                Eligible Candidate Component Breakdown (Basis Points)
              </p>
              <ResponsiveContainer width="100%" height="88%">
                <BarChart data={chartData}>
                  <CartesianGrid stroke="#242a36" strokeDasharray="3 3" />
                  <XAxis dataKey="agent_id" stroke="#869397" fontSize={11} />
                  <YAxis domain={[0, 10000]} stroke="#869397" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0d131f",
                      borderColor: "#3d494c",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="Total" fill="#2fd9f4" />
                  <Bar dataKey="Trust" fill="#4edea3" />
                  <Bar dataKey="Stake" fill="#ffb95f" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3">
              <h3 className="font-mono text-xs font-semibold text-[#4edea3]">
                Ranked Candidates &amp; Alternates ({ranking.ranked_candidates.length})
              </h3>
              {ranking.ranked_candidates.length === 0 ? (
                <p className="mt-2 text-xs text-[#ffb95f]">
                  All evaluated candidates failed eligibility requirements.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="border-b border-[#3d494c]/55 text-[#869397]">
                      <tr>
                        <th className="py-1.5 pr-2">Rank</th>
                        <th className="py-1.5 pr-2">Agent</th>
                        <th className="py-1.5 pr-2">Score</th>
                        <th className="py-1.5 pr-2">Trust</th>
                        <th className="py-1.5">Load</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#3d494c]/40 text-[#dde2f2]">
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
                          className="cursor-pointer transition-colors hover:bg-[#1a202b]"
                        >
                          <td className="py-1.5 pr-2">
                            {idx === 0 ? (
                              <span className="text-[#4edea3]">#1 WINNER</span>
                            ) : (
                              `#${idx + 1} ALT`
                            )}
                          </td>
                          <td className="py-1.5 pr-2 font-semibold">{cand.agent_id}</td>
                          <td className="py-1.5 pr-2 tabular-nums text-[#2fd9f4]">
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

            <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3">
              <h3 className="font-mono text-xs font-semibold text-[#ffb4ab]">
                Rejected Candidates (`why_rejected`) ({ranking.rejected_candidates.length})
              </h3>
              {ranking.rejected_candidates.length === 0 ? (
                <p className="mt-2 text-xs text-[#869397]">Zero candidates rejected.</p>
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
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded border border-[#3d494c]/55 bg-[#161c27] px-2.5 py-1.5 text-left font-mono text-[11px] transition hover:border-[#ffb4ab]/50"
                    >
                      <span className="text-[#dde2f2]">{rej.agent_id}</span>
                      <div className="flex flex-wrap gap-1">
                        {rej.rejection_reasons.map((reason) => (
                          <span
                            key={reason}
                            className="rounded border border-[#ffb4ab]/45 bg-[#93000a]/30 px-1.5 py-0.5 text-[10px] text-[#ffb4ab]"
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
            <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3">
              <h3 className="font-mono text-xs font-semibold text-[#bcc9cd]">
                Submitted Bids ({bids.length})
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="border-b border-[#3d494c]/55 text-[#869397]">
                    <tr>
                      <th className="py-1 pr-2">Bid ID</th>
                      <th className="py-1 pr-2">Agent</th>
                      <th className="py-1 pr-2">Status</th>
                      <th className="py-1 pr-2">Stake Offered</th>
                      <th className="py-1">Sig Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#3d494c]/40 text-[#dde2f2]">
                    {bids.map((b) => (
                      <tr key={b.bid_id}>
                        <td className="py-1 pr-2">{shortHash(b.bid_id)}</td>
                        <td className="py-1 pr-2">{b.agent_id}</td>
                        <td className="py-1 pr-2">
                          <TaskStatusBadge status={b.status} />
                        </td>
                        <td className="py-1 pr-2 tabular-nums">{b.stake_offered}</td>
                        <td className="py-1 text-[#869397]">{shortHash(b.signature_reference)}</td>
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
