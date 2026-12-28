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
import type { InspectorItem } from "./InspectorDrawer";
import { formatMs, LifecycleBadge, shortHash } from "./StatusBadges";

interface TrustAndGovernanceProps {
  connected: boolean;
  agents: Listing[];
  networkStatus: NetworkStatusView | null;
  onMutated: () => void;
  onInspectItem?: (item: InspectorItem) => void;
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
      background: "#171B20",
      color: agent.status === "REVOKED" ? "#FFB4AB" : "#EEF2F6",
      border:
        agent.status === "REVOKED"
          ? "1px solid #EF4444"
          : agent.reputation > 0
            ? "1px solid #34D399"
            : "1px solid rgba(199,169,120,0.28)",
      borderRadius: 10,
      fontSize: 11,
      width: 225,
    },
  }));

  const edges: Edge[] = reviews.slice(0, 32).map((rev) => {
    const isUnverified = rev.rejection_reason === "UNVERIFIED_PAIR";
    const isSelfCluster = rev.self_cluster_penalized;
    const stroke = rev.verified ? "#34D399" : isSelfCluster ? "#F59E0B" : "#EF4444";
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
  onInspectItem,
}: TrustAndGovernanceProps) {
  const [reviews, setReviews] = useState<ReviewEdgeView[]>([]);
  const [slashes, setSlashes] = useState<SlashEventView[]>([]);
  const [stakeRows, setStakeRows] = useState<AgentView[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [repHistory, setRepHistory] = useState<ReputationHistoryView[]>([]);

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
    <div className="space-y-5">
      <section className="aegis-bay p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2F6]/10 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold text-[#EEF2F6]">
              <Network className="h-4 w-4 text-[#34D399]" />
              EigenTrust Relationship Graph &amp; Stake Collateral
            </h2>
            <p className="text-sm text-[#9AA4B2]">
              Receipt-backed edges (jade), blocked Sybil pairs (`UNVERIFIED_PAIR`, dashed coral),
              `SELF_CLUSTER_PENALTY` (dashed honey), `MIN_TRUST_STAKE = 100`, and `stake_locked &lt;=
              stake_total`.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#EEF2F6]">
            Edges: {reviews.length} · Slashes: {slashes.length}
          </span>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/15 bg-[#0B0D10] p-6 text-center text-sm text-[#9AA4B2]">
            Standby mode · EigenTrust graph awaits backend uplink.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="h-72 w-full overflow-hidden rounded-lg border border-[#C7A978]/25 bg-[#0B0D10]">
              <ReactFlow
                nodes={graph.nodes}
                edges={graph.edges}
                fitView
                onNodeClick={(_ev, node) => {
                  const found = agents.find((a) => a.agent_id === node.id);
                  if (found && onInspectItem) {
                    const detail = stakeRows.find((s) => s.agent_id === node.id) ?? null;
                    onInspectItem({ kind: "agent", listing: found, detail });
                  }
                }}
              >
                <Background color="rgba(238,242,246,0.06)" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="aegis-well h-64 p-3.5">
                <p className="mb-2 font-mono text-xs text-[#9AA4B2]">
                  Collateral Invariant (Locked vs Free Stake)
                </p>
                {stakeChartData.length === 0 ? (
                  <p className="text-sm text-[#9AA4B2]">No stake telemetry available.</p>
                ) : (
                  <ResponsiveContainer width="100%" height="88%">
                    <BarChart data={stakeChartData}>
                      <CartesianGrid stroke="rgba(238,242,246,0.08)" strokeDasharray="3 3" />
                      <XAxis dataKey="agent_id" stroke="#9AA4B2" fontSize={12} />
                      <YAxis stroke="#9AA4B2" fontSize={12} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#171B20",
                          borderColor: "rgba(199,169,120,0.35)",
                          fontSize: "12px",
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: "12px" }} />
                      <Bar dataKey="Locked" stackId="stake" fill="#F59E0B" />
                      <Bar dataKey="Free" stackId="stake" fill="#34D399" />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="aegis-well h-64 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <p className="font-mono text-xs text-[#9AA4B2]">
                    Reputation History (Basis Points)
                  </p>
                  <select
                    aria-label="Select agent reputation history"
                    value={selectedAgentId}
                    onChange={(e) => setSelectedAgentId(e.target.value)}
                    className="rounded border border-[#C7A978]/35 bg-[#171B20] px-2 py-0.5 font-mono text-xs text-[#EEF2F6]"
                  >
                    {agents.map((a) => (
                      <option key={a.agent_id} value={a.agent_id}>
                        {a.agent_id}
                      </option>
                    ))}
                  </select>
                </div>
                {repChartData.length === 0 ? (
                  <p className="text-sm text-[#9AA4B2]">No EigenTrust snapshots recorded yet.</p>
                ) : (
                  <ResponsiveContainer width="100%" height="84%">
                    <LineChart data={repChartData}>
                      <CartesianGrid stroke="rgba(238,242,246,0.08)" strokeDasharray="3 3" />
                      <XAxis dataKey="seq" stroke="#9AA4B2" fontSize={12} />
                      <YAxis domain={[0, 10000]} stroke="#9AA4B2" fontSize={12} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#171B20",
                          borderColor: "rgba(199,169,120,0.35)",
                          fontSize: "12px",
                        }}
                      />
                      <Line type="monotone" dataKey="score_bp" stroke="#C7A978" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="aegis-well p-4">
                <h3 className="font-mono text-xs font-semibold text-[#EEF2F6]">
                  Review Edges ({reviews.length})
                </h3>
                {reviews.length === 0 ? (
                  <p className="mt-2 text-sm text-[#9AA4B2]">No peer review edges submitted.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 font-mono text-xs">
                    {reviews.slice(0, 10).map((rev) => (
                      <li
                        key={rev.edge_id}
                        className="flex items-center justify-between rounded border border-[#EEF2F6]/10 bg-[#171B20] px-2.5 py-1.5"
                      >
                        <span>
                          {rev.reviewer_id} -&gt; {rev.subject_id}
                        </span>
                        <span className={rev.verified ? "text-[#34D399]" : "text-[#EF4444]"}>
                          {rev.verified
                            ? `${rev.effective_weight_bp} bp`
                            : rev.rejection_reason ?? "REJECTED"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="aegis-well p-4">
                <h3 className="font-mono text-xs font-semibold text-[#EF4444]">
                  Quarantine &amp; Slash History ({slashes.length})
                </h3>
                {slashes.length === 0 ? (
                  <p className="mt-2 text-sm text-[#9AA4B2]">Zero slash penalties recorded.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 font-mono text-xs">
                    {slashes.slice(0, 10).map((s) => (
                      <li
                        key={s.slash_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#EEF2F6]/10 bg-[#171B20] px-2.5 py-1.5"
                      >
                        <span>
                          {s.agent_id} ({s.severity} -{s.amount}) · defects={s.defect_count}
                        </span>
                        <div className="flex items-center gap-2">
                          <LifecycleBadge status={s.new_status} />
                          <span className="text-[#9AA4B2]">{shortHash(s.slash_id)}</span>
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

      {/* Secondary, Explicit Confirmation Panel for Operator Actions */}
      <section className="aegis-bay border-[#EEF2F6]/15 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2F6]/10 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-base font-semibold text-[#EEF2F6]">
              <ShieldAlert className="h-4 w-4 text-[#F59E0B]" />
              Operator Controls (`aegismesh.operator.v1`)
            </h2>
            <p className="text-xs text-[#9AA4B2]">
              Requires client-side enrolled Ed25519 operator signature; keys stay in-memory only.
            </p>
          </div>
          {networkStatus && (
            <span
              className={`rounded border px-2.5 py-1 font-mono text-xs ${
                networkStatus.frozen
                  ? "border-[#EF4444]/50 bg-[#93000A]/35 text-[#FFB4AB]"
                  : "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
              }`}
            >
              {networkStatus.frozen ? "NETWORK FROZEN" : "WRITES ENABLED"}
            </span>
          )}
        </div>

        <div className="mt-3 space-y-3 text-sm">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Operator ID"
              value={operatorId}
              onChange={(e) => setOperatorId(e.target.value)}
              className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
            />
            <input
              type="password"
              placeholder="Operator Ed25519 Private Seed"
              value={operatorKey}
              onChange={(e) => setOperatorKey(e.target.value)}
              className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6] sm:col-span-2"
            />
            <input
              type="number"
              min={1}
              placeholder="Operator Nonce"
              value={operatorNonce}
              onChange={(e) => setOperatorNonce(Number.parseInt(e.target.value || "1", 10))}
              className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <select
              aria-label="Target agent for kill switch"
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
              className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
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
              className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6] sm:col-span-2"
            />
          </div>

          <label className="flex items-center gap-2 font-mono text-xs text-[#FFB4AB]">
            <input
              type="checkbox"
              checked={confirmKill}
              onChange={(e) => setConfirmKill(e.target.checked)}
              className="rounded border-[#EEF2F6]/25 bg-[#0B0D10]"
            />
            Confirm irreversible kill-switch action (`REVOKED` + key epoch bump + bid/lease purge)
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting || !confirmKill}
              onClick={() => void runOperatorAction("kill_agent")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/55 bg-[#93000A]/35 px-3 py-1.5 font-mono text-xs font-semibold text-[#FFB4AB] hover:bg-[#93000A]/55 disabled:opacity-40"
            >
              <Skull className="h-3.5 w-3.5" />
              Execute Kill Switch
            </button>

            <button
              type="button"
              disabled={submitting || Boolean(networkStatus?.frozen)}
              onClick={() => void runOperatorAction("freeze_network")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/55 bg-[#F59E0B]/15 px-3 py-1.5 font-mono text-xs font-semibold text-[#FFBC66] hover:bg-[#F59E0B]/25 disabled:opacity-40"
            >
              <Lock className="h-3.5 w-3.5" />
              Freeze Network
            </button>

            <button
              type="button"
              disabled={submitting || !networkStatus?.frozen}
              onClick={() => void runOperatorAction("unfreeze_network")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#34D399]/55 bg-[#34D399]/15 px-3 py-1.5 font-mono text-xs font-semibold text-[#34D399] hover:bg-[#34D399]/25 disabled:opacity-40"
            >
              <Unlock className="h-3.5 w-3.5" />
              Unfreeze Network
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void runOperatorAction("recompute_trust")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7A978]/50 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs font-semibold text-[#E4C491] hover:border-[#E4C491] disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recompute EigenTrust
            </button>
          </div>

          {networkStatus && (
            <p className="font-mono text-xs text-[#9AA4B2]">
              Current governance record updated at {formatMs(networkStatus.updated_at)}
            </p>
          )}

          {opFeedback && (
            <p
              role="status"
              className={`rounded border px-3 py-2 font-mono text-xs ${
                opFeedback.ok
                  ? "border-[#34D399]/45 bg-[#34D399]/10 text-[#34D399]"
                  : "border-[#EF4444]/45 bg-[#93000A]/30 text-[#FFB4AB]"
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
