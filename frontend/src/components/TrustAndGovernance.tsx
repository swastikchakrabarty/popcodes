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
  HardwareKpiPocket,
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
      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <HardwareKpiPocket
          label="Verified Peer Reviews"
          value={!connected ? "Standby" : `${verifiedCount} backed by receipts`}
          hint="Only co-task collaborators carry non-zero trust weight"
          tone="healthy"
        />
        <HardwareKpiPocket
          label="Blocked Unverified Reviews"
          value={!connected ? "Standby" : `${blockedCount} blocked (0 weight)`}
          hint="Prevents collusion rings and fabricated peer endorsements"
          tone={blockedCount > 0 ? "warning" : "neutral"}
        />
        <HardwareKpiPocket
          label="Penalties & Restrictions"
          value={!connected ? "Standby" : `${slashes.length} recorded penalties`}
          hint="Automatic probation, quarantine, or deposit deductions"
          tone={slashes.length > 0 ? "danger" : "neutral"}
        />
        <HardwareKpiPocket
          label="Security Safeguards"
          value={
            !connected || !networkStatus
              ? "Standby"
              : networkStatus.frozen
                ? "Network Paused"
                : "Writes Enabled"
          }
          hint={
            networkStatus
              ? `Updated ${formatMs(networkStatus.updated_at)}`
              : "Pause or revoke controls ready"
          }
          tone={networkStatus?.frozen ? "danger" : "gold"}
        />
      </div>

      {/* Dimensional Graphs: Collateral + Trust Score History (Nine-Node Graph Removed!) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DimensionalChartStage
          title="Security Deposit & Collateral"
          subtitle="Agents lock refundable collateral during tasks; rule violations deduct penalties"
          unitLabel="Collateral Units"
          legend={[
            { label: "Available Deposit", color: "#34D399" },
            { label: "Locked in Active Task", color: "#F59E0B" },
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
              <CartesianGrid stroke="rgba(199,169,120,0.10)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="agent_id"
                interval={0}
                angle={-22}
                textAnchor="end"
                height={46}
                stroke="#A1ABBC"
                fontSize={11}
                tickLine={false}
              />
              <YAxis stroke="#A1ABBC" fontSize={11} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#14171C",
                  borderColor: "rgba(199,169,120,0.42)",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Bar
                dataKey="Locked"
                stackId="stake"
                fill="#F59E0B"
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
              className="rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 font-mono text-xs text-[#EEF2F6]"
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
            <LineChart data={repChartData} margin={{ top: 14, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="rgba(199,169,120,0.10)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="seq" stroke="#A1ABBC" fontSize={12} tickLine={false} />
              <YAxis domain={[0, 10000]} stroke="#A1ABBC" fontSize={11} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#14171C",
                  borderColor: "rgba(199,169,120,0.42)",
                  borderRadius: "8px",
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

      {/* Peer Review Verifications & Penalty Records */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <HardwareBayPanel
          title={`Peer Review Verifications (${reviews.length})`}
          subtitle="Verified collaborator feedback vs blocked unverified pairs"
        >
          {reviews.length === 0 ? (
            <p className="aegis-well p-5 text-sm text-[#A1ABBC]">No peer reviews submitted yet.</p>
          ) : (
            <ul className="space-y-2">
              {reviews.slice(0, 12).map((rev) => (
                <li
                  key={rev.edge_id}
                  className="aegis-well flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#EEF2F6]">
                      {rev.reviewer_id} -&gt; {rev.subject_id}
                    </p>
                    <p className="text-xs text-[#A1ABBC]">{describeReviewStatus(rev)}</p>
                  </div>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-xs ${
                      rev.verified
                        ? "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
                        : "border-[#EF4444]/45 bg-[#93000A]/30 text-[#FFB4AB]"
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
            <p className="aegis-well p-5 text-sm text-[#A1ABBC]">Zero penalty records on file.</p>
          ) : (
            <ul className="space-y-2">
              {slashes.slice(0, 12).map((s) => (
                <li
                  key={s.slash_id}
                  className="aegis-well flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#EEF2F6]">
                      {s.agent_id} ({s.severity} penalty -{s.amount} collateral)
                    </p>
                    <p className="text-xs text-[#A1ABBC]">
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

      {/* Confirmable Human Security Controls (Secondary Panel) */}
      <HardwareBayPanel
        title="Security Controls"
        subtitle="Authenticated safeguards to pause network writes, recalculate trust scores, or revoke an agent"
        icon={<ShieldAlert className="h-4 w-4 text-[#F59E0B]" />}
        headerAction={
          networkStatus && (
            <span
              className={`rounded border px-2.5 py-1 text-xs font-medium ${
                networkStatus.frozen
                  ? "border-[#EF4444]/50 bg-[#93000A]/35 text-[#FFB4AB]"
                  : "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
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
              className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
            />
            <input
              type="password"
              placeholder="Operator Ed25519 Private Seed (memory only)"
              value={operatorKey}
              onChange={(e) => setOperatorKey(e.target.value)}
              className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6] sm:col-span-2"
            />
            <input
              type="number"
              min={1}
              placeholder="Security Nonce"
              value={operatorNonce}
              onChange={(e) => setOperatorNonce(Number.parseInt(e.target.value || "1", 10))}
              className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <select
              aria-label="Target agent for kill switch"
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
              className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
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
              className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6] sm:col-span-2"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#FFB4AB]">
            <input
              type="checkbox"
              checked={confirmKill}
              onChange={(e) => setConfirmKill(e.target.checked)}
              className="rounded border-[#EEF2F6]/25 bg-[#0B0D10]"
            />
            Confirm irreversible agent revocation (revokes keys, cancels live bids, and expires access
            leases)
          </label>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={submitting || !confirmKill}
              onClick={() => void runOperatorAction("kill_agent")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/55 bg-[#93000A]/35 px-3 py-1.5 text-xs font-semibold text-[#FFB4AB] hover:bg-[#93000A]/55 disabled:opacity-40"
            >
              <Skull className="h-3.5 w-3.5" />
              Execute Kill Switch
            </button>

            <button
              type="button"
              disabled={submitting || Boolean(networkStatus?.frozen)}
              onClick={() => void runOperatorAction("freeze_network")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/55 bg-[#F59E0B]/15 px-3 py-1.5 text-xs font-semibold text-[#FBBF24] hover:bg-[#F59E0B]/25 disabled:opacity-40"
            >
              <Lock className="h-3.5 w-3.5" />
              Pause Network
            </button>

            <button
              type="button"
              disabled={submitting || !networkStatus?.frozen}
              onClick={() => void runOperatorAction("unfreeze_network")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#34D399]/55 bg-[#34D399]/15 px-3 py-1.5 text-xs font-semibold text-[#34D399] hover:bg-[#34D399]/25 disabled:opacity-40"
            >
              <Unlock className="h-3.5 w-3.5" />
              Resume Network
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void runOperatorAction("recompute_trust")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7A978]/50 bg-[#0B0D10] px-3 py-1.5 text-xs font-semibold text-[#DFC38F] hover:border-[#DFC38F] disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recalculate Trust Scores
            </button>
          </div>

          <details className="font-mono text-xs text-[#A1ABBC]">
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
                  : "border-[#EF4444]/45 bg-[#93000A]/30 text-[#FFB4AB]"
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
