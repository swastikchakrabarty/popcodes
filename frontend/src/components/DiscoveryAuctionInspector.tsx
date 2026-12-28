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
    <div className="space-y-5">
      {/* Main Unified Agent Selection Summary */}
      <HardwareBayPanel
        title="Agent Selection Results"
        subtitle="Transparent candidate scoring, why the lead agent won, and clear rejection reasons for excluded bids"
        icon={<Scale className="h-4 w-4 text-[#C7A978]" />}
        headerAction={
          <div className="flex items-center gap-2.5">
            <label htmlFor="auction-task-select" className="text-xs font-medium text-[#B9B7B0]">
              Select Task
            </label>
            <select
              id="auction-task-select"
              aria-label="Select task for auction inspection"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="rounded-lg border border-[#F1EEE8]/14 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#F1EEE8]"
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
          <p className="py-6 text-center text-sm text-[#B9B7B0]">
            Standby — agent selection records load once API uplink connects.
          </p>
        ) : error ? (
          <p className="rounded border border-[#F87171]/45 bg-[#93000A]/30 p-3 font-mono text-xs text-[#F87171]">
            {error}
          </p>
        ) : loading ? (
          <p className="py-4 text-sm text-[#B9B7B0]">Loading agent selection snapshot...</p>
        ) : !ranking ? (
          <div className="py-4 text-sm text-[#B9B7B0]">
            <p>
              No selection ranking recorded yet for task{" "}
              <span className="font-mono text-[#F1EEE8]">{selectedTaskId || "—"}</span>.
            </p>
            <p className="mt-1 text-xs text-[#B9B7B0]">
              Submitted qualifying bids currently on record: {bids.length}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Selected Agent Feature Summary (Single surface split with vertical divider) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#34D399]">
                  <Award className="h-4 w-4 text-[#34D399]" />
                  Selected Agent
                </div>

                {ranking.selected_agent ? (
                  <>
                    <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#F1EEE8]">
                      {ranking.selected_agent}{" "}
                      <span className="text-base text-[#34D399]">
                        · Score {ranking.selected_score} / 10,000 bp
                      </span>
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-[#F1EEE8]">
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
                    <p className="mt-1.5 flex items-center gap-1.5 text-base font-semibold text-[#DCA85A]">
                      <AlertCircle className="h-4 w-4" />
                      No Eligible Agent Selected
                    </p>
                    <p className="mt-1.5 text-sm text-[#B9B7B0]">
                      All evaluated candidates failed security, capability, or collateral checks and
                      were safely excluded.
                    </p>
                  </>
                )}
              </div>

              <div className="space-y-2 border-t border-[#F1EEE8]/10 pt-3 text-sm lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                <div className="flex justify-between">
                  <span className="text-[#B9B7B0]">Eligible Pool</span>
                  <span className="font-mono font-semibold tabular-nums text-[#F1EEE8]">
                    {ranking.eligible_candidate_count} / {ranking.evaluated_candidate_count} evaluated
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#B9B7B0]">Tie-Break Order</span>
                  <span className="text-xs text-[#F1EEE8]">Score -&gt; Trust -&gt; Fit -&gt; Load</span>
                </div>
                {(teamPlan || latestExec) && (
                  <div className="border-t border-[#F1EEE8]/8 pt-2 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-[#34D399]">
                      <Users className="h-3.5 w-3.5" />
                      {teamPlan ? "Assigned Team" : "Executed Team"}
                    </div>
                    <p className="mt-1 font-mono text-[#B9B7B0]">
                      Scout: {teamPlan ? teamPlan.scout_agent_id : latestExec?.final_scout_id} ·
                      Verifier: {teamPlan ? teamPlan.verifier_agent_id : latestExec?.verifier_id} ·
                      Synth: {teamPlan ? teamPlan.synthesizer_agent_id : latestExec?.synthesizer_id}
                    </p>
                  </div>
                )}
                <details className="pt-1 font-mono text-xs text-[#B9B7B0]">
                  <summary className="cursor-pointer text-[#C7A978]">Technical policy digest</summary>
                  <p className="mt-1">Policy: {ranking.ranking_policy_version}</p>
                  <p>Decision Hash: {shortHash(ranking.decision_hash)}</p>
                </details>
              </div>
            </div>
          </div>
        )}
      </HardwareBayPanel>

      {/* Raised Dimensional Chart */}
      {connected && ranking && chartData.length > 0 && (
        <DimensionalChartStage
          title="Candidate Score Comparison"
          subtitle="Deterministic basis-point breakdown across eligible bidders"
          unitLabel="0–10,000 bp"
          legend={[
            { label: "Total Score", color: "#C7A978" },
            { label: "Trust Score", color: "#34D399" },
            { label: "Collateral Sufficiency", color: "#DCA85A" },
          ]}
        >
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={chartData} margin={{ top: 14, right: 12, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="rgba(241,238,232,0.06)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="agent_id" stroke="#B9B7B0" fontSize={12} tickLine={false} />
              <YAxis domain={[0, 10000]} stroke="#B9B7B0" fontSize={12} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#14171C",
                  borderColor: "rgba(199,169,120,0.40)",
                  borderRadius: "8px",
                  color: "#F1EEE8",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="Total" fill="#C7A978" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="Trust" fill="#34D399" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="Stake" fill="#DCA85A" radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </DimensionalChartStage>
      )}

      {/* Open Ranked Candidates & Excluded Lists */}
      {connected && ranking && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <HardwareBayPanel
            title={`Eligible Candidates Ranked (${ranking.ranked_candidates.length})`}
            subtitle="Click any row to inspect factor weights and capacity details"
          >
            {ranking.ranked_candidates.length === 0 ? (
              <p className="text-sm text-[#DCA85A]">
                No candidates passed mandatory eligibility checks.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="border-b border-[#F1EEE8]/10 text-[#B9B7B0]">
                    <tr>
                      <th className="py-2 pr-3">Rank</th>
                      <th className="py-2 pr-3">Agent</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Trust</th>
                      <th className="py-2">Active Tasks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1EEE8]/7 text-[#F1EEE8]">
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
                        className="cursor-pointer hover:bg-white/[0.025]"
                      >
                        <td className="py-2.5 pr-3">
                          {idx === 0 ? (
                            <span className="font-semibold text-[#34D399]">#1 SELECTED</span>
                          ) : (
                            `#${idx + 1} ALT`
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold">{cand.agent_id}</td>
                        <td className="py-2.5 pr-3 tabular-nums text-[#DFC38F]">
                          {cand.score} bp
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">
                          {cand.components.effective_trust} bp
                        </td>
                        <td className="py-2.5 tabular-nums">{cand.workload}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </HardwareBayPanel>

          <HardwareBayPanel
            title={`Why Excluded / Rejected (${ranking.rejected_candidates.length})`}
            subtitle="Plain-language disqualifications paired with exact machine policy codes"
          >
            {ranking.rejected_candidates.length === 0 ? (
              <p className="text-sm text-[#B9B7B0]">Zero candidates excluded.</p>
            ) : (
              <ul className="divide-y divide-[#F1EEE8]/7">
                {ranking.rejected_candidates.map((rej) => (
                  <li key={rej.agent_id}>
                    <button
                      type="button"
                      onClick={() =>
                        onInspectItem?.({
                          kind: "candidate",
                          evaluation: rej,
                          taskId: selectedTaskId,
                        })
                      }
                      className="flex w-full flex-col gap-1 px-1.5 py-2.5 text-left transition-colors hover:bg-white/[0.025]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#F1EEE8]">
                          {rej.agent_id}
                        </span>
                        <span className="font-mono text-xs text-[#F87171]">
                          {rej.rejection_reasons.join(" · ")}
                        </span>
                      </div>
                      <p className="text-xs text-[#B9B7B0]">
                        Why rejected: {rej.rejection_reasons.map(describeRejectionReason).join("; ")}.
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </HardwareBayPanel>
        </div>
      )}

      {connected && bids.length > 0 && (
        <HardwareBayPanel
          title={`Submitted Bids (${bids.length})`}
          subtitle="Signed marketplace bids tied to this task's immutable specification hash"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#F1EEE8]/10 text-[#B9B7B0]">
                <tr>
                  <th className="py-2 pr-4">Bid Reference</th>
                  <th className="py-2 pr-4">Agent</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Collateral Offered</th>
                  <th className="py-2">Signature Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EEE8]/7 text-[#F1EEE8]">
                {bids.map((b) => (
                  <tr key={b.bid_id}>
                    <td className="py-2.5 pr-4">{shortHash(b.bid_id)}</td>
                    <td className="py-2.5 pr-4">{b.agent_id}</td>
                    <td className="py-2.5 pr-4">
                      <TaskStatusBadge status={b.status} />
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums">{b.stake_offered}</td>
                    <td className="py-2.5 text-[#B9B7B0]">{shortHash(b.signature_reference)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </HardwareBayPanel>
      )}
    </div>
  );
}
