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
import { shortHash, TaskStatusBadge } from "./StatusBadges";

interface DiscoveryAuctionInspectorProps {
  connected: boolean;
  tasks: TaskSpec[];
}

export function DiscoveryAuctionInspector({ connected, tasks }: DiscoveryAuctionInspectorProps) {
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [ranking, setRanking] = useState<Discovery | null>(null);
  const [bids, setBids] = useState<BidView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tasks.length > 0 && !tasks.some((t) => t.task_id === selectedTaskId)) {
      const preferred = tasks.find((t) => t.status !== "DRAFT") ?? tasks[0];
      setSelectedTaskId(preferred.task_id);
    }
  }, [tasks, selectedTaskId]);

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
    <section className="space-y-4 rounded-lg border border-slate-800 bg-[#0d131f] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Scale className="h-4 w-4 text-cyan-400" />
            Discovery Auction Inspector
          </h2>
          <p className="text-xs text-slate-400">
            Deterministic integer basis-point scoring (0..10000 bp) with explainable rejections
            and 5-level tie-breaking.
          </p>
        </div>

        <select
          aria-label="Select task for auction inspection"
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
      </div>

      {!connected ? (
        <p className="rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
          Disconnected / No Data
        </p>
      ) : error ? (
        <p className="rounded border border-rose-500/40 bg-rose-950/30 p-3 font-mono text-xs text-rose-300">
          {error}
        </p>
      ) : loading ? (
        <p className="p-4 text-xs text-slate-400">Evaluating discovery snapshot...</p>
      ) : !ranking ? (
        <div className="rounded border border-dashed border-slate-700 p-4 text-xs text-slate-400">
          <p>No discovery run recorded yet for task `{selectedTaskId || "—"}`.</p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            Submitted bids currently on record: {bids.length}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded border border-slate-800 bg-[#080d16] p-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Selected Winner</span>
                <Award className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              {ranking.selected_agent ? (
                <p className="mt-1 font-mono text-sm font-semibold text-emerald-300">
                  {ranking.selected_agent} ({ranking.selected_score} bp)
                </p>
              ) : (
                <p className="mt-1 flex items-center gap-1.5 font-mono text-xs font-semibold text-amber-300">
                  <AlertCircle className="h-3.5 w-3.5" />
                  NO ELIGIBLE AGENT SELECTED
                </p>
              )}
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                Policy: {ranking.ranking_policy_version}
              </p>
            </div>

            <div className="rounded border border-slate-800 bg-[#080d16] p-3 font-mono text-xs">
              <span className="text-[11px] text-slate-400">Candidate Pool</span>
              <p className="mt-1 text-slate-100">
                {ranking.eligible_candidate_count} eligible / {ranking.evaluated_candidate_count}{" "}
                evaluated
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Decision Hash: {shortHash(ranking.decision_hash)}
              </p>
            </div>

            <div className="rounded border border-slate-800 bg-[#080d16] p-3 text-xs">
              <span className="font-mono text-[11px] text-slate-400">Deterministic Tie-Break</span>
              <p className="mt-1 text-[11px] text-slate-300">
                1. Total Score · 2. Effective Trust · 3. Capability Fit · 4. Lowest Workload · 5.
                Lexicographical `agent_id`
              </p>
            </div>
          </div>

          {chartData.length > 0 && (
            <div className="h-64 w-full rounded border border-slate-800 bg-[#080d16] p-3">
              <p className="mb-2 font-mono text-[11px] text-slate-400">
                Eligible Candidate Component Breakdown (Basis Points)
              </p>
              <ResponsiveContainer width="100%" height="88%">
                <BarChart data={chartData}>
                  <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                  <XAxis dataKey="agent_id" stroke="#94a3b8" fontSize={11} />
                  <YAxis domain={[0, 10000]} stroke="#94a3b8" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0d131f",
                      borderColor: "#334155",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="Total" fill="#06b6d4" />
                  <Bar dataKey="Trust" fill="#10b981" />
                  <Bar dataKey="Stake" fill="#f59e0b" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded border border-slate-800 bg-[#080d16] p-3">
              <h3 className="font-mono text-xs font-semibold text-emerald-300">
                Ranked Candidates & Alternates ({ranking.ranked_candidates.length})
              </h3>
              {ranking.ranked_candidates.length === 0 ? (
                <p className="mt-2 text-xs text-amber-300">
                  All evaluated candidates failed eligibility requirements.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-1.5 pr-2">Rank</th>
                        <th className="py-1.5 pr-2">Agent</th>
                        <th className="py-1.5 pr-2">Score</th>
                        <th className="py-1.5 pr-2">Trust</th>
                        <th className="py-1.5">Load</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 text-slate-200">
                      {ranking.ranked_candidates.map((cand, idx) => (
                        <tr key={cand.agent_id}>
                          <td className="py-1.5 pr-2">
                            {idx === 0 ? (
                              <span className="text-emerald-300">#1 WINNER</span>
                            ) : (
                              `#${idx + 1} ALT`
                            )}
                          </td>
                          <td className="py-1.5 pr-2 font-semibold">{cand.agent_id}</td>
                          <td className="py-1.5 pr-2 text-cyan-300">{cand.score} bp</td>
                          <td className="py-1.5 pr-2">{cand.components.effective_trust} bp</td>
                          <td className="py-1.5">{cand.workload}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded border border-slate-800 bg-[#080d16] p-3">
              <h3 className="font-mono text-xs font-semibold text-rose-300">
                Rejected Candidates (`why_rejected`) ({ranking.rejected_candidates.length})
              </h3>
              {ranking.rejected_candidates.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">Zero candidates rejected.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {ranking.rejected_candidates.map((rej) => (
                    <div
                      key={rej.agent_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-[#0d131f] px-2.5 py-1.5 font-mono text-[11px]"
                    >
                      <span className="text-slate-200">{rej.agent_id}</span>
                      <div className="flex flex-wrap gap-1">
                        {rej.rejection_reasons.map((reason) => (
                          <span
                            key={reason}
                            className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-300"
                          >
                            {reason}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {bids.length > 0 && (
            <div className="rounded border border-slate-800 bg-[#080d16] p-3">
              <h3 className="font-mono text-xs font-semibold text-slate-300">
                Submitted Bids ({bids.length})
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-1 pr-2">Bid ID</th>
                      <th className="py-1 pr-2">Agent</th>
                      <th className="py-1 pr-2">Status</th>
                      <th className="py-1 pr-2">Stake Offered</th>
                      <th className="py-1">Sig Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {bids.map((b) => (
                      <tr key={b.bid_id}>
                        <td className="py-1 pr-2">{shortHash(b.bid_id)}</td>
                        <td className="py-1 pr-2">{b.agent_id}</td>
                        <td className="py-1 pr-2">
                          <TaskStatusBadge status={b.status} />
                        </td>
                        <td className="py-1 pr-2">{b.stake_offered}</td>
                        <td className="py-1 text-slate-400">{shortHash(b.signature_reference)}</td>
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

