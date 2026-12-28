"use client";

import { AlertCircle, Award, Scale, Users } from "lucide-react";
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
import type { BidView, Discovery, TaskSpec, TeamPlan } from "@/lib/types";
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
  const [teamPlan, setTeamPlan] = useState<TeamPlan | null>(null);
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
      const preferred =
        pool.find((t) => t.task_id === "audit_p4") ??
        pool.find((t) => t.status !== "DRAFT") ??
        pool[0];
      setSelectedTaskId(preferred.task_id);
    }
  }, [tasks, visibleTasks, selectedTaskId]);

  useEffect(() => {
    if (!connected || !selectedTaskId) {
      setRanking(null);
      setTeamPlan(null);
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
      aegisApi.getTaskTeam(selectedTaskId).catch(() => null),
    ])
      .then(([rankRes, bidPage, teamRes]) => {
        if (cancelled) return;
        setRanking(rankRes);
        setBids(bidPage.items);
        setTeamPlan(teamRes);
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
    <section className="aegis-bay space-y-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6]/10 pb-3">
        <div>
          <h2 className="font-display flex items-center gap-2 text-lg font-semibold text-[#EEF2F6]">
            <Scale className="h-4 w-4 text-[#C7A978]" />
            Discovery Auction Inspector
          </h2>
          <p className="text-sm text-[#9AA4B2]">
            Deterministic integer basis-point scoring (`0..10000 bp`), independent team role plan,
            5-level tie-breaking, and machine-readable rejections.
          </p>
        </div>

        <select
          aria-label="Select task for auction inspection"
          value={selectedTaskId}
          onChange={(e) => setSelectedTaskId(e.target.value)}
          className="rounded-lg border border-[#C7A978]/35 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#EEF2F6]"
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
        <p className="rounded border border-dashed border-[#EEF2F6]/15 bg-[#0B0D10] p-6 text-center text-sm text-[#9AA4B2]">
          Standby mode · Discovery Arena awaits backend uplink.
        </p>
      ) : error ? (
        <p className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 p-3 font-mono text-xs text-[#FFB4AB]">
          {error}
        </p>
      ) : loading ? (
        <p className="p-4 text-sm text-[#9AA4B2]">Evaluating discovery snapshot...</p>
      ) : !ranking ? (
        <div className="rounded border border-dashed border-[#EEF2F6]/15 p-4 text-sm text-[#9AA4B2]">
          <p>No discovery run recorded yet for task `{selectedTaskId || "—"}`.</p>
          <p className="mt-1 font-mono text-xs text-[#9AA4B2]">
            Submitted bids currently on record: {bids.length}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="aegis-well p-4">
              <div className="flex items-center justify-between text-xs text-[#9AA4B2]">
                <span>Selected Winner</span>
                <Award className="h-4 w-4 text-[#34D399]" />
              </div>
              {ranking.selected_agent ? (
                <p className="mt-1.5 font-mono text-base font-semibold tabular-nums text-[#34D399]">
                  {ranking.selected_agent} ({ranking.selected_score} bp)
                </p>
              ) : (
                <p className="mt-1.5 flex items-center gap-1.5 font-mono text-sm font-semibold text-[#F59E0B]">
                  <AlertCircle className="h-4 w-4" />
                  NO ELIGIBLE AGENT SELECTED
                </p>
              )}
              <p className="mt-1 font-mono text-xs text-[#9AA4B2]">
                Policy: {ranking.ranking_policy_version}
              </p>
            </div>

            <div className="aegis-well p-4 font-mono text-xs">
              <span className="text-[#9AA4B2]">Candidate Pool</span>
              <p className="mt-1.5 text-base font-semibold tabular-nums text-[#EEF2F6]">
                {ranking.eligible_candidate_count} eligible / {ranking.evaluated_candidate_count}{" "}
                evaluated
              </p>
              <p className="mt-1 text-[#9AA4B2]">
                Decision Hash: {shortHash(ranking.decision_hash)}
              </p>
            </div>

            <div className="aegis-well p-4 text-xs">
              <span className="font-mono text-[#9AA4B2]">Deterministic Tie-Break</span>
              <p className="mt-1.5 text-sm text-[#EEF2F6]">
                1. Total Score · 2. Effective Trust · 3. Capability Fit · 4. Lowest Workload · 5.
                Lexicographical `agent_id`
              </p>
            </div>
          </div>

          {teamPlan && (
            <div className="aegis-well flex flex-wrap items-center justify-between gap-3 border-[#34D399]/30 p-3.5 font-mono text-xs">
              <div className="flex items-center gap-2 text-[#34D399]">
                <Users className="h-4 w-4" />
                <span className="font-semibold">Autonomous Team Plan (`GET /team`)</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[#EEF2F6]">
                <span>Scout: {teamPlan.scout_agent_id}</span>
                <span>Verifier: {teamPlan.verifier_agent_id}</span>
                <span>Synthesizer: {teamPlan.synthesizer_agent_id}</span>
                {teamPlan.backup_agent_id && (
                  <span className="text-[#F59E0B]">Backup: {teamPlan.backup_agent_id}</span>
                )}
              </div>
            </div>
          )}

          {chartData.length > 0 && (
            <div className="aegis-well h-64 w-full p-3.5">
              <p className="mb-2 font-mono text-xs text-[#9AA4B2]">
                Eligible Candidate Component Breakdown (Basis Points)
              </p>
              <ResponsiveContainer width="100%" height="88%">
                <BarChart data={chartData}>
                  <CartesianGrid stroke="rgba(238,242,246,0.08)" strokeDasharray="3 3" />
                  <XAxis dataKey="agent_id" stroke="#9AA4B2" fontSize={12} />
                  <YAxis domain={[0, 10000]} stroke="#9AA4B2" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#171B20",
                      borderColor: "rgba(199,169,120,0.35)",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="Total" fill="#C7A978" />
                  <Bar dataKey="Trust" fill="#34D399" />
                  <Bar dataKey="Stake" fill="#F59E0B" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="aegis-well p-4">
              <h3 className="font-mono text-xs font-semibold text-[#34D399]">
                Ranked Candidates &amp; Alternates ({ranking.ranked_candidates.length})
              </h3>
              {ranking.ranked_candidates.length === 0 ? (
                <p className="mt-2 text-sm text-[#F59E0B]">
                  All evaluated candidates failed eligibility requirements.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="border-b border-[#EEF2F6]/10 text-[#9AA4B2]">
                      <tr>
                        <th className="py-1.5 pr-2">Rank</th>
                        <th className="py-1.5 pr-2">Agent</th>
                        <th className="py-1.5 pr-2">Score</th>
                        <th className="py-1.5 pr-2">Trust</th>
                        <th className="py-1.5">Load</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F6]/8 text-[#EEF2F6]">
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
                          className="cursor-pointer transition-colors hover:bg-[#1F242B]"
                        >
                          <td className="py-2 pr-2">
                            {idx === 0 ? (
                              <span className="text-[#34D399]">#1 WINNER</span>
                            ) : (
                              `#${idx + 1} ALT`
                            )}
                          </td>
                          <td className="py-2 pr-2 font-semibold">{cand.agent_id}</td>
                          <td className="py-2 pr-2 tabular-nums text-[#E4C491]">
                            {cand.score} bp
                          </td>
                          <td className="py-2 pr-2 tabular-nums">
                            {cand.components.effective_trust} bp
                          </td>
                          <td className="py-2 tabular-nums">{cand.workload}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="aegis-well p-4">
              <h3 className="font-mono text-xs font-semibold text-[#EF4444]">
                Rejected Candidates (`why_rejected`) ({ranking.rejected_candidates.length})
              </h3>
              {ranking.rejected_candidates.length === 0 ? (
                <p className="mt-2 text-sm text-[#9AA4B2]">Zero candidates rejected.</p>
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
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded border border-[#EEF2F6]/10 bg-[#171B20] px-3 py-2 text-left font-mono text-xs transition hover:border-[#EF4444]/50"
                    >
                      <span className="text-[#EEF2F6]">{rej.agent_id}</span>
                      <div className="flex flex-wrap gap-1">
                        {rej.rejection_reasons.map((reason) => (
                          <span
                            key={reason}
                            className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 px-2 py-0.5 text-xs text-[#FFB4AB]"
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
            <div className="aegis-well p-4">
              <h3 className="font-mono text-xs font-semibold text-[#9AA4B2]">
                Submitted Bids ({bids.length})
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="border-b border-[#EEF2F6]/10 text-[#9AA4B2]">
                    <tr>
                      <th className="py-1.5 pr-2">Bid ID</th>
                      <th className="py-1.5 pr-2">Agent</th>
                      <th className="py-1.5 pr-2">Status</th>
                      <th className="py-1.5 pr-2">Stake Offered</th>
                      <th className="py-1.5">Sig Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F6]/8 text-[#EEF2F6]">
                    {bids.map((b) => (
                      <tr key={b.bid_id}>
                        <td className="py-1.5 pr-2">{shortHash(b.bid_id)}</td>
                        <td className="py-1.5 pr-2">{b.agent_id}</td>
                        <td className="py-1.5 pr-2">
                          <TaskStatusBadge status={b.status} />
                        </td>
                        <td className="py-1.5 pr-2 tabular-nums">{b.stake_offered}</td>
                        <td className="py-1.5 text-[#9AA4B2]">{shortHash(b.signature_reference)}</td>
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
