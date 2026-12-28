"use client";

import { Lock, RefreshCw, ShieldAlert, Skull, Unlock } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import {
  DimensionalChartStage,
  HardwareBayPanel,
  HardwareKpiStrip,
} from "./HardwarePrimitives";
import { formatMs, LifecycleBadge, shortHash } from "./StatusBadges";

interface TrustAndGovernanceProps {
  connected: boolean;
  agents: Listing[];
  networkStatus: NetworkStatusView | null;
  onMutated: () => void;
}

export function describeReviewStatus(rev: ReviewEdgeView): string {
  if (rev.verified) return `${rev.effective_weight_bp} bp verified weight`;
  if (rev.rejection_reason === "UNVERIFIED_PAIR") {
    return "Blocked: unverified interaction pair (0 weight)";
  }
  if (rev.self_cluster_penalized || rev.rejection_reason === "SELF_CLUSTER_PENALTY") {
    return "Penalized: same-organization review cluster";
  }
  return rev.rejection_reason ?? "Rejected review (0 weight)";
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
        const bestHistoryCandidate =
          agents.find((a) => a.agent_id === "verifier_01") ??
          agents.find((a) => a.agent_id === "scout_01") ??
          [...agents].sort((a, b) => b.reputation - a.reputation)[0];
        setSelectedAgentId(bestHistoryCandidate.agent_id);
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

  const verifiedCount = reviews.filter((r) => r.verified).length;
  const blockedCount = reviews.filter((r) => !r.verified || r.self_cluster_penalized).length;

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
        text: "Security key required; operator keys stay in browser memory only.",
      });
      return;
    }
    if (action === "kill_agent" && !confirmKill) {
      setOpFeedback({
        ok: false,
        text: "Confirm the permanent revocation checkbox before revoking an agent.",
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
          text: `Revoked ${res.agent_id} -> REVOKED (epoch=${res.key_epoch}, bids cancelled=${res.cancelled_bids})`,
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
          text: `Network paused (frozen=${String(res.frozen)}) by ${res.updated_by}`,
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
          text: `Network resumed cleanly (frozen=${String(res.frozen)})`,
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
          text: `Trust scores recalculated (converged=${String(res.converged)}, ${res.iterations} iterations, ${res.verified_edge_count} verified reviews)`,
        });
      }
      onMutated();
    } catch (err) {
      if (err instanceof ApiError) {
        setOpFeedback({
          ok: false,
          text: `HTTP ${err.status} (${err.code}): ${err.message}`,
        });
      } else {
        setOpFeedback({
          ok: false,
          text: err instanceof Error ? err.message : "Security control signing failed",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Unified Recessed Summary Instrument Strip */}
      <HardwareKpiStrip
        items={[
          {
            label: "Verified Peer Reviews",
            value: !connected ? "Standby" : `${verifiedCount} backed by receipts`,
            hint: "Only co-task collaborators carry non-zero trust weight",
            tone: "healthy",
          },
          {
            label: "Blocked Unverified Reviews",
            value: !connected ? "Standby" : `${blockedCount} blocked (0 weight)`,
            hint: "Prevents collusion rings and fabricated peer endorsements",
            tone: blockedCount > 0 ? "warning" : "neutral",
          },
          {
            label: "Penalties & Restrictions",
            value: !connected ? "Standby" : `${slashes.length} recorded penalties`,
            hint: "Automatic probation, quarantine, or deposit deductions",
            tone: slashes.length > 0 ? "danger" : "neutral",
          },
          {
            label: "Security Safeguards",
            value:
              !connected || !networkStatus
                ? "Standby"
                : networkStatus.frozen
                  ? "Network Paused"
                  : "Writes Enabled",
            hint: networkStatus
              ? `Updated ${formatMs(networkStatus.updated_at)}`
              : "Pause or revoke controls ready",
            tone: networkStatus?.frozen ? "danger" : "gold",
          },
        ]}
      />

      {/* Dimensional Graphs: Collateral + Trust Score History (9-Node Diagram Removed) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DimensionalChartStage
          title="Security Deposit & Collateral"
          subtitle="Agents lock refundable collateral during tasks; rule violations deduct penalties"
          unitLabel="Collateral Units"
          legend={[
            { label: "Available Deposit", color: "#34D399" },
            { label: "Locked in Active Task", color: "#DCA85A" },
          ]}
          emptyMessage={
            !connected
              ? "Connect to view real collateral balances."
              : stakeChartData.length === 0
                ? "No collateral records available."
                : null
          }
        >
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={stakeChartData} margin={{ top: 14, right: 10, bottom: 26, left: 0 }}>
              <CartesianGrid stroke="rgba(241,238,232,0.06)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="agent_id"
                interval={0}
                angle={-20}
                textAnchor="end"
                height={48}
                stroke="#B9B7B0"
                fontSize={12}
                tickLine={false}
              />
              <YAxis stroke="#B9B7B0" fontSize={12} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#14171C",
                  borderColor: "rgba(199,169,120,0.40)",
                  borderRadius: "8px",
                  color: "#F1EEE8",
                  fontSize: "12px",
                }}
              />
              <Bar
                dataKey="Locked"
                stackId="stake"
                fill="#DCA85A"
                radius={[0, 0, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="Free"
                stackId="stake"
                fill="#34D399"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </DimensionalChartStage>

        <DimensionalChartStage
          title="Trust Score History"
          subtitle="Deterministic trust snapshots updated after verified audits (0–10,000 basis points)"
          unitLabel="0–10,000 bp"
          headerRight={
            <select
              aria-label="Select agent reputation history"
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="rounded-lg border border-[#F1EEE8]/14 bg-[#0B0D10] px-2.5 py-1 font-mono text-xs text-[#F1EEE8]"
            >
              {agents.map((a) => (
                <option key={a.agent_id} value={a.agent_id}>
                  {a.agent_id}
                </option>
              ))}
            </select>
          }
          emptyMessage={
            !connected
              ? "Connect to inspect agent trust history."
              : repChartData.length === 0
                ? "No trust recalculation snapshots recorded yet for this agent."
                : null
          }
        >
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={repChartData} margin={{ top: 14, right: 16, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="rgba(241,238,232,0.06)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="seq" stroke="#B9B7B0" fontSize={12} tickLine={false} />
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
              <Line
                type="monotone"
                dataKey="score_bp"
                name="Trust Score (bp)"
                stroke="#DFC38F"
                strokeWidth={2.5}
                dot={{ fill: "#34D399", r: 4 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </DimensionalChartStage>
      </div>

      {/* Unified Chronological Verification & Penalty Lists (Hairline Dividers, Zero Individual Boxes) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <HardwareBayPanel
          title={`Peer Review Verifications (${reviews.length})`}
          subtitle="Verified collaborator feedback vs blocked unverified pairs"
        >
          {reviews.length === 0 ? (
            <p className="py-4 text-sm text-[#B9B7B0]">No peer reviews submitted yet.</p>
          ) : (
            <ul className="divide-y divide-[#F1EEE8]/7">
              {reviews.slice(0, 12).map((rev) => (
                <li
                  key={rev.edge_id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#F1EEE8]">
                      {rev.reviewer_id} -&gt; {rev.subject_id}
                    </p>
                    <p className="text-xs text-[#B9B7B0]">{describeReviewStatus(rev)}</p>
                  </div>
                  <span
                    className={`font-mono text-xs font-medium ${
                      rev.verified ? "text-[#34D399]" : "text-[#F87171]"
                    }`}
                  >
                    {rev.verified
                      ? `${rev.effective_weight_bp} bp`
                      : rev.rejection_reason ?? "UNVERIFIED"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </HardwareBayPanel>

        <HardwareBayPanel
          title={`Penalties, Warnings & Restrictions (${slashes.length})`}
          subtitle="Automatic enforcement after missing quotes, canary traps, or security incidents"
        >
          {slashes.length === 0 ? (
            <p className="py-4 text-sm text-[#B9B7B0]">Zero penalty records on file.</p>
          ) : (
            <ul className="divide-y divide-[#F1EEE8]/7">
              {slashes.slice(0, 12).map((s) => (
                <li
                  key={s.slash_id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#F1EEE8]">
                      {s.agent_id} ({s.severity} penalty -{s.amount} collateral)
                    </p>
                    <p className="text-xs text-[#B9B7B0]">
                      Recorded warnings/defects: {s.defect_count} · ref {shortHash(s.slash_id)}
                    </p>
                  </div>
                  <LifecycleBadge status={s.new_status} />
                </li>
              ))}
            </ul>
          )}
        </HardwareBayPanel>
      </div>

      {/* Confirmable Human Security Controls */}
      <HardwareBayPanel
        title="Security Controls"
        subtitle="Authenticated safeguards to pause network writes, recalculate trust scores, or revoke an agent"
        icon={<ShieldAlert className="h-4 w-4 text-[#DCA85A]" />}
        headerAction={
          networkStatus && (
            <span
              className={`text-xs font-medium ${
                networkStatus.frozen ? "text-[#F87171]" : "text-[#34D399]"
              }`}
            >
              {networkStatus.frozen ? "Network Paused" : "Writes Enabled"}
            </span>
          )
        }
      >
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Operator ID"
              value={operatorId}
              onChange={(e) => setOperatorId(e.target.value)}
              className="rounded-lg border border-[#F1EEE8]/12 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#F1EEE8]"
            />
            <input
              type="password"
              placeholder="Operator Ed25519 Private Seed (memory only)"
              value={operatorKey}
              onChange={(e) => setOperatorKey(e.target.value)}
              className="rounded-lg border border-[#F1EEE8]/12 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#F1EEE8] sm:col-span-2"
            />
            <input
              type="number"
              min={1}
              placeholder="Security Nonce"
              value={operatorNonce}
              onChange={(e) => setOperatorNonce(Number.parseInt(e.target.value || "1", 10))}
              className="rounded-lg border border-[#F1EEE8]/12 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#F1EEE8]"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <select
              aria-label="Target agent for kill switch"
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
              className="rounded-lg border border-[#F1EEE8]/12 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#F1EEE8]"
            >
              {agents.length === 0 ? (
                <option value="scout_01">scout_01</option>
              ) : (
                agents.map((a) => (
                  <option key={a.agent_id} value={a.agent_id}>
                    Target Agent: {a.agent_id} ({a.status})
                  </option>
                ))
              )}
            </select>
            <input
              type="text"
              placeholder="Audit reason for action log"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="rounded-lg border border-[#F1EEE8]/12 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#F1EEE8] sm:col-span-2"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#F87171]">
            <input
              type="checkbox"
              checked={confirmKill}
              onChange={(e) => setConfirmKill(e.target.checked)}
              className="rounded border-[#F1EEE8]/25 bg-[#0B0D10]"
            />
            Confirm irreversible agent revocation (revokes keys, cancels live bids, and expires
            access leases)
          </label>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting || !confirmKill}
              onClick={() => void runOperatorAction("kill_agent")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#F87171]/45 bg-[#93000A]/35 px-3 py-1.5 text-xs font-semibold text-[#F1EEE8] hover:bg-[#93000A]/55 disabled:opacity-40"
            >
              <Skull className="h-3.5 w-3.5 text-[#F87171]" />
              Execute Kill Switch
            </button>

            <button
              type="button"
              disabled={submitting || Boolean(networkStatus?.frozen)}
              onClick={() => void runOperatorAction("freeze_network")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCA85A]/45 bg-[#DCA85A]/15 px-3 py-1.5 text-xs font-semibold text-[#DCA85A] hover:bg-[#DCA85A]/25 disabled:opacity-40"
            >
              <Lock className="h-3.5 w-3.5" />
              Pause Network
            </button>

            <button
              type="button"
              disabled={submitting || !networkStatus?.frozen}
              onClick={() => void runOperatorAction("unfreeze_network")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#34D399]/45 bg-[#34D399]/15 px-3 py-1.5 text-xs font-semibold text-[#34D399] hover:bg-[#34D399]/25 disabled:opacity-40"
            >
              <Unlock className="h-3.5 w-3.5" />
              Resume Network
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void runOperatorAction("recompute_trust")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7A978]/45 bg-[#0B0D10] px-3 py-1.5 text-xs font-semibold text-[#DFC38F] hover:border-[#DFC38F] disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recalculate Trust Scores
            </button>
          </div>

          <details className="font-mono text-xs text-[#B9B7B0]">
            <summary className="cursor-pointer text-[#C7A978]">
              Technical operator signing protocol (`aegismesh.operator.v1`)
            </summary>
            <p className="mt-1">
              Operator signatures use dedicated governance keys enrolled server-side separately from
              marketplace agent identities. Keys never leave browser memory.
            </p>
          </details>

          {opFeedback && (
            <p
              role="status"
              className={`rounded border px-3 py-2 font-mono text-xs ${
                opFeedback.ok
                  ? "border-[#34D399]/45 bg-[#34D399]/10 text-[#34D399]"
                  : "border-[#F87171]/45 bg-[#93000A]/30 text-[#F87171]"
              }`}
            >
              {opFeedback.text}
            </p>
          )}
        </div>
      </HardwareBayPanel>
    </div>
  );
}
