"use client";

import { AlertCircle, Award, Scale, Users } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { aegisApi, ApiError } from "@/lib/api";
import type { BidView, Discovery, ExecutionView, TaskSpec, TeamPlan } from "@/lib/types";
import {
  describeRejectionReason,
  DimensionalChartStage,
  HardwareBayPanel,
} from "./HardwarePrimitives";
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
  const [latestExec, setLatestExec] = useState<ExecutionView | null>(null);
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

  const activeTask = tasks.find((t) => t.task_id === selectedTaskId) ?? null;

  useEffect(() => {
    if (!connected || !selectedTaskId) {
      setRanking(null);
      setTeamPlan(null);
      setLatestExec(null);
      setBids([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    const isLiveTask =
      activeTask && ["OPEN", "BIDDING", "ASSIGNED", "IN_PROGRESS"].includes(activeTask.status);

    void Promise.all([
      aegisApi.getTaskRanking(selectedTaskId).catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }),
      aegisApi.getTaskBids(selectedTaskId, 50, 0),
      isLiveTask ? aegisApi.getTaskTeam(selectedTaskId).catch(() => null) : Promise.resolve(null),
      !isLiveTask
        ? aegisApi
            .listTaskExecutions(selectedTaskId, 5, 0)
            .then((p) => p.items[0] ?? null)
            .catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([rankRes, bidPage, teamRes, execRes]) => {
        if (cancelled) return;
        setRanking(rankRes);
        setBids(bidPage.items);
        setTeamPlan(teamRes);
        setLatestExec(execRes);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError ? `${err.code}: ${err.message}` : "Failed to load selection results",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, selectedTaskId, activeTask]);

  const chartData = (ranking?.ranked_candidates ?? []).map((ev) => ({
    agent_id: ev.agent_id,
    Total: ev.score ?? 0,
    Trust: ev.components.effective_trust,
    Stake: ev.components.stake_sufficiency,
  }));

  const winnerEval = ranking?.selected_agent
    ? ranking.ranked_candidates.find((c) => c.agent_id === ranking.selected_agent)
    : undefined;

  return (
    <HardwareBayPanel
      title="Agent Selection Results"
      subtitle="Transparent candidate scoring, why the lead agent won, and clear rejection reasons for excluded bids"
      icon={<Scale className="h-4 w-4 text-[#DFC38F]" />}
      headerAction={
        <div className="flex items-center gap-2">
          <label htmlFor="auction-task-select" className="text-xs font-medium text-[#A1ABBC]">
            Select Task
          </label>
          <select
            id="auction-task-select"
            aria-label="Select task for auction inspection"
            value={selectedTaskId}
            onChange={(e) => setSelectedTaskId(e.target.value)}
            className="rounded-lg border border-[#C7A978]/40 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#EEF2F6]"
          >
            {visibleTasks.length === 0 ? (
              <option value="">No matching tasks</option>
            ) : (
              visibleTasks.map((task) => (
                <option key={task.task_id} value={task.task_id}>
                  {task.task_id} ({task.status})
                </option>
              ))
            )}
          </select>
        </div>
      }
    >
      {!connected ? (
        <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
          Standby — agent selection records load once API uplink connects.
        </p>
      ) : error ? (
        <p className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 p-3 font-mono text-xs text-[#FFB4AB]">
          {error}
        </p>
      ) : loading ? (
        <p className="p-4 text-sm text-[#A1ABBC]">Loading agent selection snapshot...</p>
      ) : !ranking ? (
        <div className="aegis-well p-5 text-sm text-[#A1ABBC]">
          <p>
            No selection ranking recorded yet for task{" "}
            <span className="font-mono text-[#EEF2F6]">{selectedTaskId || "—"}</span>.
          </p>
          <p className="mt-1 text-xs text-[#A1ABBC]">
            Submitted qualifying bids currently on record: {bids.length}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            <div className="aegis-well border-[#34D399]/35 p-4 lg:col-span-2">
              <div className="flex items-center justify-between text-xs text-[#A1ABBC]">
                <span className="font-semibold uppercase tracking-wider text-[#34D399]">
                  Selected Agent
                </span>
                <Award className="h-4 w-4 text-[#34D399]" />
              </div>

              {ranking.selected_agent ? (
                <>
                  <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#34D399]">
                    {ranking.selected_agent} · Score {ranking.selected_score} / 10,000 bp
                  </p>
                  <p className="mt-2 text-sm text-[#EEF2F6]">
                    <span className="font-semibold text-[#DFC38F]">Why selected: </span>
                    Ranked #1 out of {ranking.eligible_candidate_count} eligible candidate
                    {ranking.eligible_candidate_count === 1 ? "" : "s"} based on verified capability
                    match
                    {winnerEval
                      ? ` (${winnerEval.components.capability_fit} bp), trust score (${winnerEval.components.effective_trust} bp), collateral deposit (${winnerEval.components.stake_sufficiency} bp), and lowest active workload (${winnerEval.workload})`
                      : ""}
                    .
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1.5 flex items-center gap-1.5 text-base font-semibold text-[#F59E0B]">
                    <AlertCircle className="h-4 w-4" />
                    No Eligible Agent Selected
                  </p>
                  <p className="mt-1.5 text-sm text-[#A1ABBC]">
                    All evaluated candidates failed security, capability, or collateral checks and
                    were safely excluded.
                  </p>
                </>
              )}
            </div>

            <div className="aegis-well space-y-2 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-[#A1ABBC]">Eligible Pool</span>
                <span className="font-mono font-semibold tabular-nums text-[#EEF2F6]">
                  {ranking.eligible_candidate_count} / {ranking.evaluated_candidate_count} evaluated
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A1ABBC]">Active Tie-Break</span>
                <span className="text-right text-xs text-[#EEF2F6]">
                  Score -&gt; Trust -&gt; Fit -&gt; Load
                </span>
              </div>
              <details className="pt-1 font-mono text-xs text-[#A1ABBC]">
                <summary className="cursor-pointer text-[#DFC38F]">Technical policy digest</summary>
                <p className="mt-1">Policy: {ranking.ranking_policy_version}</p>
                <p>Decision Hash: {shortHash(ranking.decision_hash)}</p>
              </details>
            </div>
          </div>

          {(teamPlan || latestExec) && (
            <div className="aegis-well flex flex-wrap items-center justify-between gap-3 border-[#34D399]/30 p-3.5 text-sm">
              <div className="flex items-center gap-2 text-[#34D399]">
                <Users className="h-4 w-4" />
                <span className="font-semibold">
                  {teamPlan ? "Assigned Audit Team Plan" : "Executed Multi-Agent Team"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-[#EEF2F6]">
                <span>
                  Scout: {teamPlan ? teamPlan.scout_agent_id : latestExec?.final_scout_id}
                </span>
                <span>
                  Verifier: {teamPlan ? teamPlan.verifier_agent_id : latestExec?.verifier_id}
                </span>
                <span>
                  Synthesizer:{" "}
                  {teamPlan ? teamPlan.synthesizer_agent_id : latestExec?.synthesizer_id}
                </span>
                {(teamPlan?.backup_agent_id || latestExec?.backup_escalated) && (
                  <span className="text-[#F59E0B]">
                    Backup:{" "}
                    {teamPlan?.backup_agent_id ?? latestExec?.final_scout_id}
                  </span>
                )}
              </div>
            </div>
          )}

          {chartData.length > 0 && (
            <DimensionalChartStage
              title="Candidate Score Comparison"
              subtitle="Deterministic basis-point breakdown across eligible bidders"
              unitLabel="0–10,000 bp"
              legend={[
                { label: "Total Score", color: "#DFC38F" },
                { label: "Trust Score", color: "#34D399" },
                { label: "Collateral Sufficiency", color: "#F59E0B" },
              ]}
            >
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={chartData} margin={{ top: 14, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke="rgba(199,169,120,0.10)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="agent_id" stroke="#A1ABBC" fontSize={12} tickLine={false} />
                  <YAxis domain={[0, 10000]} stroke="#A1ABBC" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#14171C",
                      borderColor: "rgba(199,169,120,0.42)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="Total" fill="#C7A978" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="Trust" fill="#34D399" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="Stake" fill="#F59E0B" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </DimensionalChartStage>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="aegis-well p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#34D399]">
                Eligible Candidates Ranked ({ranking.ranked_candidates.length})
              </h3>
              {ranking.ranked_candidates.length === 0 ? (
                <p className="mt-2 text-sm text-[#F59E0B]">
                  No candidates passed mandatory eligibility checks.
                </p>
              ) : (
                <div className="mt-2.5 overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="border-b border-[#EEF2F6]/10 text-[#A1ABBC]">
                      <tr>
                        <th className="py-1.5 pr-2">Rank</th>
                        <th className="py-1.5 pr-2">Agent</th>
                        <th className="py-1.5 pr-2">Score</th>
                        <th className="py-1.5 pr-2">Trust</th>
                        <th className="py-1.5">Active Tasks</th>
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
                          className="cursor-pointer hover:bg-[#191C22]"
                        >
                          <td className="py-2 pr-2">
                            {idx === 0 ? (
                              <span className="font-semibold text-[#34D399]">#1 SELECTED</span>
                            ) : (
                              `#${idx + 1} ALT`
                            )}
                          </td>
                          <td className="py-2 pr-2 font-semibold">{cand.agent_id}</td>
                          <td className="py-2 pr-2 tabular-nums text-[#DFC38F]">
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
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#EF4444]">
                Why Excluded / Rejected ({ranking.rejected_candidates.length})
              </h3>
              {ranking.rejected_candidates.length === 0 ? (
                <p className="mt-2 text-sm text-[#A1ABBC]">Zero candidates excluded.</p>
              ) : (
                <div className="mt-2.5 space-y-2">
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
                      className="flex w-full flex-col gap-1.5 rounded border border-[#EEF2F6]/10 bg-[#14171C] px-3 py-2.5 text-left transition hover:border-[#EF4444]/50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#EEF2F6]">
                          {rej.agent_id}
                        </span>
                        <div className="flex flex-wrap gap-1 font-mono text-xs">
                          {rej.rejection_reasons.map((reason) => (
                            <span
                              key={reason}
                              className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 px-2 py-0.5 text-[#FFB4AB]"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-[#A1ABBC]">
                        Why rejected: {rej.rejection_reasons.map(describeRejectionReason).join("; ")}.
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {bids.length > 0 && (
            <div className="aegis-well p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A1ABBC]">
                Submitted Bids ({bids.length})
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="border-b border-[#EEF2F6]/10 text-[#A1ABBC]">
                    <tr>
                      <th className="py-1.5 pr-2">Bid Reference</th>
                      <th className="py-1.5 pr-2">Agent</th>
                      <th className="py-1.5 pr-2">Status</th>
                      <th className="py-1.5 pr-2">Collateral Offered</th>
                      <th className="py-1.5">Signature Proof</th>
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
                        <td className="py-1.5 text-[#A1ABBC]">{shortHash(b.signature_reference)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </HardwareBayPanel>
  );
}
