"use client";

import { Background, Controls, type Edge, type Node, ReactFlow } from "@xyflow/react";
import { Lock, Network, RefreshCw, ShieldAlert, Skull, Unlock } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { aegisApi, ApiError } from "@/lib/api";
import { signOperatorEnvelope } from "@/lib/crypto";
import type {
  AgentView,
  Listing,
  NetworkStatusView,
  ReputationHistoryView,
  ReviewEdgeView,
  SlashEventView,
} from "@/lib/types";
import { formatMs, LifecycleBadge, shortHash } from "./StatusBadges";

interface TrustAndGovernanceProps {
  connected: boolean;
  agents: Listing[];
  networkStatus: NetworkStatusView | null;
  onMutated: () => void;
}

export function buildTrustGraph(
  agents: Listing[],
  reviews: ReviewEdgeView[],
): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = agents.map((agent, i) => ({
    id: agent.agent_id,
    position: {
      x: 40 + (i % 3) * 260,
      y: 35 + Math.floor(i / 3) * 115,
    },
    data: {
      label: `${agent.agent_id} (${agent.reputation} bp · ${agent.status})`,
    },
    style: {
      background: "#121b2b",
      color: agent.status === "REVOKED" ? "#fda4af" : "#e2e8f0",
      border:
        agent.status === "REVOKED"
          ? "1px solid #ef4444"
          : agent.reputation > 0
            ? "1px solid #10b981"
            : "1px solid #475569",
      borderRadius: 8,
      fontSize: 11,
      width: 220,
    },
  }));

  const edges: Edge[] = reviews.slice(0, 32).map((rev) => {
    const isUnverified = rev.rejection_reason === "UNVERIFIED_PAIR";
    const isSelfCluster = rev.self_cluster_penalized;
    const stroke = rev.verified ? "#10b981" : isSelfCluster ? "#f59e0b" : "#ef4444";
    return {
      id: rev.edge_id,
      source: rev.reviewer_id,
      target: rev.subject_id,
      label: rev.verified
        ? `w=${rev.effective_weight_bp} bp`
        : rev.rejection_reason ?? (isUnverified ? "UNVERIFIED_PAIR (0 bp)" : "REJECTED (0 bp)"),
      style: {
        stroke,
        strokeDasharray: rev.verified ? undefined : "5 4",
      },
      labelStyle: { fill: stroke, fontSize: 10 },
    };
  });

  return { nodes, edges };
}

export function TrustAndGovernance({
  connected,
  agents,
  networkStatus,
  onMutated,
}: TrustAndGovernanceProps) {
  const [reviews, setReviews] = useState<ReviewEdgeView[]>([]);
  const [slashes, setSlashes] = useState<SlashEventView[]>([]);
  const [stakeRows, setStakeRows] = useState<AgentView[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [repHistory, setRepHistory] = useState<ReputationHistoryView[]>([]);

  // Operator controls (client-side Ed25519 signature)
  const [operatorId, setOperatorId] = useState("operator_01");
  const [operatorKey, setOperatorKey] = useState("");
  const [operatorNonce, setOperatorNonce] = useState(1);
  const [targetAgentId, setTargetAgentId] = useState("");
  const [reason, setReason] = useState("operator_incident_control");
  const [confirmKill, setConfirmKill] = useState(false);
  const [opFeedback, setOpFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (agents.length > 0) {
      if (!agents.some((a) => a.agent_id === selectedAgentId)) {
        setSelectedAgentId(agents[0].agent_id);
      }
      if (!agents.some((a) => a.agent_id === targetAgentId)) {
        setTargetAgentId(agents[0].agent_id);
      }
    }
  }, [agents, selectedAgentId, targetAgentId]);

  useEffect(() => {
    if (!connected) {
      setReviews([]);
      setSlashes([]);
      setStakeRows([]);
      return;
    }
    let cancelled = false;
    void Promise.all([
      aegisApi.getGovernanceReviews({ limit: 50, offset: 0 }),
      aegisApi.getGovernanceSlashes({ limit: 50, offset: 0 }),
      Promise.all(agents.slice(0, 12).map((a) => aegisApi.getAgent(a.agent_id))),
    ])
      .then(([revPage, slashPage, fullAgents]) => {
        if (cancelled) return;
        setReviews(revPage.items);
        setSlashes(slashPage.items);
        setStakeRows(fullAgents);
      })
      .catch(() => {
        if (!cancelled) {
          setReviews([]);
          setSlashes([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [connected, agents]);

  useEffect(() => {
    if (!connected || !selectedAgentId) {
      setRepHistory([]);
      return;
    }
    let cancelled = false;
    void aegisApi
      .getTrustHistory(selectedAgentId, 50, 0)
      .then((page) => {
        if (!cancelled) setRepHistory(page.items);
      })
      .catch(() => {
        if (!cancelled) setRepHistory([]);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, selectedAgentId]);

  const graph = buildTrustGraph(agents, reviews);

  const stakeChartData = stakeRows.map((a) => ({
    agent_id: a.agent_id,
    Locked: a.stake_locked,
    Free: Math.max(0, a.stake_total - a.stake_locked),
  }));

  const repChartData = repHistory.map((h) => ({
    seq: `#${h.ledger_sequence}`,
    score_bp: h.score_bp,
    reason: h.reason,
  }));

  async function runOperatorAction(
    action: "kill_agent" | "freeze_network" | "unfreeze_network" | "recompute_trust",
  ) {
    setOpFeedback(null);
    if (!operatorKey.trim()) {
      setOpFeedback({
        ok: false,
        text: "Operator Ed25519 private seed is required client-side.",
      });
      return;
    }
    if (action === "kill_agent" && !confirmKill) {
      setOpFeedback({
        ok: false,
        text: "Check the irreversible kill-switch confirmation box first.",
      });
      return;
    }
    setSubmitting(true);
    try {
      if (action === "kill_agent") {
        const env = await signOperatorEnvelope({
          privateKeyInput: operatorKey,
          operatorId: operatorId.trim(),
          nonce: operatorNonce,
          action: "kill_agent",
          targetId: targetAgentId,
          payload: { reason: reason.trim() },
        });
        const res = await aegisApi.killAgent(targetAgentId, env);
        setConfirmKill(false);
        setOperatorNonce((n) => n + 1);
        setOpFeedback({
          ok: true,
          text: `Killed ${res.agent_id} -> REVOKED (key_epoch=${res.key_epoch}, bids=${res.cancelled_bids})`,
        });
      } else if (action === "freeze_network") {
        const env = await signOperatorEnvelope({
          privateKeyInput: operatorKey,
          operatorId: operatorId.trim(),
          nonce: operatorNonce,
          action: "freeze_network",
          targetId: "network",
          payload: { reason: reason.trim() },
        });
        const res = await aegisApi.freezeNetwork(env);
        setOperatorNonce((n) => n + 1);
        setOpFeedback({
          ok: true,
          text: `Network frozen=${String(res.frozen)} by ${res.updated_by}`,
        });
      } else if (action === "unfreeze_network") {
        const env = await signOperatorEnvelope({
          privateKeyInput: operatorKey,
          operatorId: operatorId.trim(),
          nonce: operatorNonce,
          action: "unfreeze_network",
          targetId: "network",
          payload: { reason: reason.trim() },
        });
        const res = await aegisApi.unfreezeNetwork(env);
        setOperatorNonce((n) => n + 1);
        setOpFeedback({
          ok: true,
          text: `Network unfrozen (frozen=${String(res.frozen)})`,
        });
      } else {
        const env = await signOperatorEnvelope({
          privateKeyInput: operatorKey,
          operatorId: operatorId.trim(),
          nonce: operatorNonce,
          action: "recompute_trust",
          targetId: "trust",
          payload: { seed_agents: [], reason: reason.trim() },
        });
        const res = await aegisApi.recomputeTrust(env);
        setOperatorNonce((n) => n + 1);
        setOpFeedback({
          ok: true,
          text: `EigenTrust converged=${String(res.converged)} in ${res.iterations} iters (${res.verified_edge_count} verified edges)`,
        });
      }
      onMutated();
    } catch (err) {
      if (err instanceof ApiError) {
        setOpFeedback({
          ok: false,
          text: `HTTP ${err.status} [${err.code}]: ${err.message}`,
        });
      } else {
        setOpFeedback({
          ok: false,
          text: err instanceof Error ? err.message : "Operator signing failed",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800 bg-[#0d131f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Network className="h-4 w-4 text-emerald-400" />
              Trust Graph & Stake Ledger
            </h2>
            <p className="text-xs text-slate-400">
              Receipt-backed EigenTrust edges (green), unverified Sybil pairs (`UNVERIFIED_PAIR`,
              dashed crimson), self-cluster penalties (dashed amber), and strict `stake_locked
              &lt;= stake_total`.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400">
            Edges: {reviews.length} · Slashes: {slashes.length}
          </span>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            Disconnected / No Data
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="h-72 w-full overflow-hidden rounded border border-slate-800 bg-[#06090f]">
              <ReactFlow nodes={graph.nodes} edges={graph.edges} fitView>
                <Background color="#1e293b" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="h-64 rounded border border-slate-800 bg-[#080d16] p-3">
                <p className="mb-2 font-mono text-[11px] text-slate-400">
                  Collateral Invariant (Locked vs Free Stake)
                </p>
                {stakeChartData.length === 0 ? (
                  <p className="text-xs text-slate-500">No stake telemetry available.</p>
                ) : (
                  <ResponsiveContainer width="100%" height="88%">
                    <BarChart data={stakeChartData}>
                      <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                      <XAxis dataKey="agent_id" stroke="#94a3b8" fontSize={11} />
                      <YAxis stroke="#94a3b8" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0d131f",
                          borderColor: "#334155",
                          fontSize: "12px",
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: "11px" }} />
                      <Bar dataKey="Locked" stackId="stake" fill="#f59e0b" />
                      <Bar dataKey="Free" stackId="stake" fill="#10b981" />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="h-64 rounded border border-slate-800 bg-[#080d16] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <p className="font-mono text-[11px] text-slate-400">
                    Reputation History (Basis Points)
                  </p>
                  <select
                    aria-label="Select agent reputation history"
                    value={selectedAgentId}
                    onChange={(e) => setSelectedAgentId(e.target.value)}
                    className="rounded border border-slate-700 bg-[#06090f] px-2 py-0.5 font-mono text-[11px] text-slate-200"
                  >
                    {agents.map((a) => (
                      <option key={a.agent_id} value={a.agent_id}>
                        {a.agent_id}
                      </option>
                    ))}
                  </select>
                </div>
                {repChartData.length === 0 ? (
                  <p className="mt-8 text-center text-xs text-slate-500">
                    No EigenTrust recomputation snapshots recorded for `{selectedAgentId || "—"}`.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="84%">
                    <LineChart data={repChartData}>
                      <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                      <XAxis dataKey="seq" stroke="#94a3b8" fontSize={11} />
                      <YAxis domain={[0, 10000]} stroke="#94a3b8" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0d131f",
                          borderColor: "#334155",
                          fontSize: "12px",
                        }}
                      />
                      <Line type="monotone" dataKey="score_bp" stroke="#06b6d4" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded border border-slate-800 bg-[#080d16] p-3">
                <h3 className="font-mono text-xs font-semibold text-slate-200">
                  Review Edges ({reviews.length})
                </h3>
                {reviews.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No peer review edges submitted.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 font-mono text-[11px]">
                    {reviews.slice(0, 10).map((rev) => (
                      <li
                        key={rev.edge_id}
                        className="flex items-center justify-between rounded border border-slate-800 bg-[#0d131f] px-2.5 py-1.5"
                      >
                        <span>
                          {rev.reviewer_id} -&gt; {rev.subject_id}
                        </span>
                        <span className={rev.verified ? "text-emerald-300" : "text-rose-300"}>
                          {rev.verified
                            ? `${rev.effective_weight_bp} bp`
                            : rev.rejection_reason ?? "REJECTED"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded border border-slate-800 bg-[#080d16] p-3">
                <h3 className="font-mono text-xs font-semibold text-rose-300">
                  Slash & Defect Ledger ({slashes.length})
                </h3>
                {slashes.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">Zero slash penalties recorded.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 font-mono text-[11px]">
                    {slashes.slice(0, 10).map((s) => (
                      <li
                        key={s.slash_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-[#0d131f] px-2.5 py-1.5"
                      >
                        <span>
                          {s.agent_id} ({s.severity} -{s.amount}) · defects={s.defect_count}
                        </span>
                        <div className="flex items-center gap-2">
                          <LifecycleBadge status={s.new_status} />
                          <span className="text-slate-500">{shortHash(s.slash_id)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-rose-900/50 bg-[#0d131f] p-4">
        <div className="border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            Human Governance Controls (`aegismesh.operator.v1`)
          </h2>
          <p className="text-xs text-slate-400">
            Authenticated operator-signed controls (`kill/{targetAgentId}`, `freeze-network`,
            `unfreeze-network`, `recompute-trust`). Enrolled operator keys never touch the server.
          </p>
        </div>

        <div className="mt-3 space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Operator ID"
              value={operatorId}
              onChange={(e) => setOperatorId(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            />
            <input
              type="password"
              placeholder="Operator Ed25519 Private Seed"
              value={operatorKey}
              onChange={(e) => setOperatorKey(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200 sm:col-span-2"
            />
            <input
              type="number"
              min={1}
              placeholder="Operator Nonce"
              value={operatorNonce}
              onChange={(e) => setOperatorNonce(Number.parseInt(e.target.value || "1", 10))}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <select
              aria-label="Target agent for kill switch"
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            >
              {agents.length === 0 ? (
                <option value="scout_01">scout_01</option>
              ) : (
                agents.map((a) => (
                  <option key={a.agent_id} value={a.agent_id}>
                    Target: {a.agent_id} ({a.status})
                  </option>
                ))
              )}
            </select>
            <input
              type="text"
              placeholder="Audit / incident reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 text-slate-200 sm:col-span-2"
            />
          </div>

          <label className="flex items-center gap-2 font-mono text-[11px] text-rose-300">
            <input
              type="checkbox"
              checked={confirmKill}
              onChange={(e) => setConfirmKill(e.target.checked)}
              className="rounded border-slate-700 bg-[#06090f]"
            />
            Confirm irreversible kill-switch action (`REVOKED` + key epoch bump + bid/lease purge)
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting || !confirmKill}
              onClick={() => void runOperatorAction("kill_agent")}
              className="inline-flex items-center gap-1.5 rounded border border-rose-500/60 bg-rose-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
            >
              <Skull className="h-3.5 w-3.5" />
              Execute Kill Switch
            </button>

            <button
              type="button"
              disabled={submitting || Boolean(networkStatus?.frozen)}
              onClick={() => void runOperatorAction("freeze_network")}
              className="inline-flex items-center gap-1.5 rounded border border-amber-500/60 bg-amber-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <Lock className="h-3.5 w-3.5" />
              Freeze Network
            </button>

            <button
              type="button"
              disabled={submitting || !networkStatus?.frozen}
              onClick={() => void runOperatorAction("unfreeze_network")}
              className="inline-flex items-center gap-1.5 rounded border border-emerald-500/60 bg-emerald-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
            >
              <Unlock className="h-3.5 w-3.5" />
              Unfreeze Network
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void runOperatorAction("recompute_trust")}
              className="inline-flex items-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recompute EigenTrust
            </button>
          </div>

          {networkStatus && (
            <p className="font-mono text-[11px] text-slate-500">
              Current freeze record updated at {formatMs(networkStatus.updated_at)}
            </p>
          )}

          {opFeedback && (
            <p
              role="status"
              className={`rounded border px-3 py-2 font-mono text-xs ${
                opFeedback.ok
                  ? "border-emerald-500/40 bg-emerald-950/30 text-emerald-300"
                  : "border-rose-500/40 bg-rose-950/30 text-rose-300"
              }`}
            >
              {opFeedback.text}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

