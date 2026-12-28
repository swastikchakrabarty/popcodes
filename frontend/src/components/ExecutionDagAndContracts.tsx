"use client";

import { Background, Controls, type Edge, type Node, ReactFlow } from "@xyflow/react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  GitBranch,
  Lock,
  Send,
  ShieldCheck,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { aegisApi, ApiError } from "@/lib/api";
import { canonicalDigestHex } from "@/lib/canonical";
import { signActionEnvelope } from "@/lib/crypto";
import type {
  ClaimSet,
  ExecutionArtifactPayloadView,
  ExecutionView,
  TaskSpec,
  TaskType,
  VerdictSet,
} from "@/lib/types";
import type { InspectorItem } from "./InspectorDrawer";
import { MemoStatusBadge, shortHash, TaskStatusBadge } from "./StatusBadges";

interface ExecutionDagAndContractsProps {
  connected: boolean;
  frozen: boolean;
  tasks: TaskSpec[];
  defaultComposerOpen?: boolean;
  onMutated: () => void;
  onInspectItem?: (item: InspectorItem) => void;
}

export function buildExecutionDagGraph(execution: ExecutionView | null): {
  nodes: Node[];
  edges: Edge[];
} {
  if (!execution) {
    return { nodes: [], edges: [] };
  }

  const r1 = execution.receipts[0];
  const r2 = execution.receipts[1];

  const nodes: Node[] = [
    {
      id: "scout_primary",
      position: { x: 40, y: 60 },
      data: {
        label: `Primary Scout (${execution.primary_scout_id}) · Attempt 1`,
      },
      style: {
        background: "#171B20",
        color: "#EEF2F6",
        border: execution.backup_escalated ? "1px solid #F59E0B" : "1px solid #C7A978",
        borderRadius: 10,
        fontSize: 12,
        width: 230,
      },
    },
    {
      id: "verifier",
      position: { x: 340, y: 120 },
      data: {
        label: `Verifier (${execution.verifier_id}) · Policy & Offsets`,
      },
      style: {
        background: "#171B20",
        color: "#EEF2F6",
        border: "1px solid #34D399",
        borderRadius: 10,
        fontSize: 12,
        width: 235,
      },
    },
    {
      id: "synthesizer",
      position: { x: 645, y: 120 },
      data: {
        label: `Synthesizer (${execution.synthesizer_id}) · ${execution.memo_status ?? execution.status}`,
      },
      style: {
        background: "#171B20",
        color: execution.memo_status === "INSUFFICIENT_EVIDENCE" ? "#F59E0B" : "#EEF2F6",
        border:
          execution.memo_status === "INSUFFICIENT_EVIDENCE"
            ? "1px solid #F59E0B"
            : "1px solid #C7A978",
        borderRadius: 10,
        fontSize: 12,
        width: 245,
      },
    },
  ];

  const edges: Edge[] = [
    {
      id: "primary-to-verifier",
      source: "scout_primary",
      target: "verifier",
      label: r1 && !execution.backup_escalated ? `rcpt ${shortHash(r1.receipt_id)}` : "ClaimSet #1",
      style: { stroke: "#C7A978" },
      labelStyle: { fill: "#EEF2F6", fontSize: 10 },
    },
    {
      id: "verifier-to-synthesizer",
      source: "verifier",
      target: "synthesizer",
      label: r2 ? `rcpt ${shortHash(r2.receipt_id)}` : "VerdictSet",
      style: { stroke: "#34D399" },
      labelStyle: { fill: "#EEF2F6", fontSize: 10 },
    },
  ];

  if (execution.retry_count > 0) {
    edges.push({
      id: "contradiction-retry",
      source: "verifier",
      target: execution.backup_escalated ? "scout_backup" : "scout_primary",
      animated: true,
      label: "CONTRADICTION RETRY (max 1)",
      style: { stroke: "#F59E0B", strokeDasharray: "5 4" },
      labelStyle: { fill: "#FFBC66", fontSize: 10 },
    });
  }

  if (execution.backup_escalated || execution.final_scout_id !== execution.primary_scout_id) {
    nodes.push({
      id: "scout_backup",
      position: { x: 40, y: 200 },
      data: {
        label: `Backup Failover (${execution.final_scout_id}) · Attempt 2`,
      },
      style: {
        background: "#1F242B",
        color: "#FFBC66",
        border: "1px solid #F59E0B",
        borderRadius: 10,
        fontSize: 12,
        width: 230,
      },
    });
    edges.push({
      id: "backup-to-verifier",
      source: "scout_backup",
      target: "verifier",
      label: r1 ? `rcpt ${shortHash(r1.receipt_id)}` : "Retry ClaimSet #2",
      style: { stroke: "#F59E0B" },
      labelStyle: { fill: "#FFBC66", fontSize: 10 },
    });
  }

  return { nodes, edges };
}

export function ExecutionDagAndContracts({
  connected,
  frozen,
  tasks,
  defaultComposerOpen = false,
  onMutated,
  onInspectItem,
}: ExecutionDagAndContractsProps) {
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [executions, setExecutions] = useState<ExecutionView[]>([]);
  const [selectedExecId, setSelectedExecId] = useState("");
  const [artifacts, setArtifacts] = useState<ExecutionArtifactPayloadView[]>([]);
  const [loadingExec, setLoadingExec] = useState(false);

  const [composerOpen, setComposerOpen] = useState(defaultComposerOpen);
  const [composerMode, setComposerMode] = useState<"create_task" | "execute_task">("create_task");
  const [autonomousTeam, setAutonomousTeam] = useState(true);
  const [verifierOverride, setVerifierOverride] = useState("verifier_01");
  const [synthesizerOverride, setSynthesizerOverride] = useState("synthesizer_01");
  const [signerId, setSignerId] = useState("creator");
  const [signerKey, setSignerKey] = useState("");
  const [signerEpoch, setSignerEpoch] = useState(1);
  const [signerNonce, setSignerNonce] = useState(1);
  const [taskIdInput, setTaskIdInput] = useState("contract_audit_ui_01");
  const [taskType, setTaskType] = useState<TaskType>("AUDIT_CONTRACT_CLAUSES");
  const [titleInput, setTitleInput] = useState("Audit supplier liability cap");
  const [contractText, setContractText] = useState(
    "Supplier liability shall not be capped for IP infringement and customer retains exclusive ownership.",
  );
  const [submitState, setSubmitState] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (defaultComposerOpen) {
      setComposerOpen(true);
    }
  }, [defaultComposerOpen]);

  useEffect(() => {
    if (tasks.length > 0 && !tasks.some((t) => t.task_id === selectedTaskId)) {
      const preferred =
        tasks.find((t) => t.task_id === "audit_p4") ??
        tasks.find((t) => t.status === "COMPLETED" || t.status === "FAILED") ??
        tasks[0];
      setSelectedTaskId(preferred.task_id);
    }
  }, [tasks, selectedTaskId]);

  useEffect(() => {
    if (!connected || !selectedTaskId) {
      setExecutions([]);
      setSelectedExecId("");
      setArtifacts([]);
      return;
    }
    let cancelled = false;
    setLoadingExec(true);
    void aegisApi
      .listTaskExecutions(selectedTaskId, 25, 0)
      .then((page) => {
        if (cancelled) return;
        setExecutions(page.items);
        if (page.items.length > 0) {
          setSelectedExecId(page.items[0].execution_id);
        } else {
          setSelectedExecId("");
          setArtifacts([]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setExecutions([]);
          setSelectedExecId("");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingExec(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, selectedTaskId]);

  useEffect(() => {
    if (!connected || !selectedExecId) {
      setArtifacts([]);
      return;
    }
    let cancelled = false;
    void aegisApi
      .getExecutionArtifacts(selectedExecId)
      .then((items) => {
        if (!cancelled) setArtifacts(items);
      })
      .catch(() => {
        if (!cancelled) setArtifacts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, selectedExecId]);

  const activeExecution = executions.find((e) => e.execution_id === selectedExecId) ?? null;
  const dag = buildExecutionDagGraph(activeExecution);

  const claimSets = artifacts
    .filter((a) => a.artifact_type === "CLAIM_SET")
    .map((a) => a.payload as ClaimSet);
  const verdictSets = artifacts
    .filter((a) => a.artifact_type === "VERDICT_SET")
    .map((a) => a.payload as VerdictSet);
  const hasSignedHandoffs = Boolean(
    activeExecution?.receipts.some(
      (r) => Boolean(r.from_signature_reference) && Boolean(r.verdict_signature_reference),
    ),
  );

  async function handleSignedSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitState(null);
    if (!signerKey.trim()) {
      setSubmitState({
        ok: false,
        text: "Client-side Ed25519 private seed required; keys never leave your browser.",
      });
      return;
    }
    setSubmitting(true);
    try {
      if (composerMode === "create_task") {
        const schemaHash = await canonicalDigestHex({ schema: "aegismesh.contract.v1" });
        const now = Date.now();
        const envelope = await signActionEnvelope({
          privateKeyInput: signerKey,
          agentId: signerId.trim(),
          keyEpoch: signerEpoch,
          scope: "manage:task",
          nonce: signerNonce,
          taskId: taskIdInput.trim(),
          action: "create_task",
          timestampMs: now,
          payload: {
            task_type: taskType,
            title: titleInput.trim(),
            description: contractText.trim(),
            required_capabilities: ["emit:claims"],
            required_scopes: ["read:contract"],
            input_schema_hash: schemaHash,
            expected_output_schema_hash: schemaHash,
            minimum_reputation: 0,
            minimum_effective_trust: 0,
            minimum_stake: 50,
            maximum_execution_time: 120,
            bid_deadline: now + 300_000,
            task_deadline: now + 900_000,
            priority: 50,
            maximum_candidates: 10,
          },
        });
        const created = await aegisApi.createTask(envelope);
        setSignerNonce((n) => n + 1);
        setSubmitState({
          ok: true,
          text: `Created DRAFT task ${created.task_id} (${shortHash(created.specification_hash)})`,
        });
        onMutated();
      } else {
        const targetTask = tasks.find((t) => t.task_id === taskIdInput.trim());
        if (!targetTask) {
          setSubmitState({
            ok: false,
            text: `Unknown task_id '${taskIdInput.trim()}'; select an ASSIGNED task.`,
          });
          return;
        }
        const execPayload: Record<string, unknown> = {
          specification_hash: targetTask.specification_hash,
          contract_text: contractText,
          adapter: "deterministic",
          scenario: "auto",
        };
        if (!autonomousTeam) {
          execPayload.verifier_agent_id = verifierOverride.trim();
          execPayload.synthesizer_agent_id = synthesizerOverride.trim();
        }
        const envelope = await signActionEnvelope({
          privateKeyInput: signerKey,
          agentId: signerId.trim(),
          keyEpoch: signerEpoch,
          scope: "manage:task",
          nonce: signerNonce,
          taskId: targetTask.task_id,
          action: "execute_task",
          payload: execPayload,
        });
        const executed = await aegisApi.executeTask(targetTask.task_id, envelope);
        setSignerNonce((n) => n + 1);
        setSelectedTaskId(executed.task_id);
        setSubmitState({
          ok: true,
          text: `Executed ${executed.execution_id} (${executed.memo_status ?? executed.status})`,
        });
        onMutated();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        const label = err.isFrozen
          ? "HTTP 423 Network Frozen"
          : err.isAuthError
            ? `Auth Failed (${err.status})`
            : `HTTP ${err.status}`;
        setSubmitState({
          ok: false,
          text: `${label} [${err.code}]: ${err.message}`,
        });
      } else {
        setSubmitState({
          ok: false,
          text: err instanceof Error ? err.message : "Client signing failed",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="aegis-bay p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6]/10 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold text-[#EEF2F6]">
              <GitBranch className="h-4 w-4 text-[#C7A978]" />
              Live Execution DAG &amp; Receipt Chain
            </h2>
            <p className="text-sm text-[#9AA4B2]">
              Scout -&gt; Verifier -&gt; Synthesizer verification DAG, bounded contradiction retry,
              source span offsets, and co-task receipt hashes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select executed task"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="rounded-lg border border-[#C7A978]/35 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#EEF2F6]"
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
            {activeExecution && <MemoStatusBadge status={activeExecution.memo_status} />}
            {activeExecution && (
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs ${
                  hasSignedHandoffs
                    ? "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
                    : "border-[#C7A978]/40 bg-[#0B0D10] text-[#E4C491]"
                }`}
              >
                <ShieldCheck className="h-3 w-3" />
                {hasSignedHandoffs ? "SIGNED HANDOFFS" : "SIMULATION"}
              </span>
            )}
          </div>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/15 bg-[#0B0D10] p-6 text-center text-sm text-[#9AA4B2]">
            Standby mode · Audit DAG Bridge awaits backend uplink.
          </p>
        ) : loadingExec ? (
          <p className="mt-4 text-sm text-[#9AA4B2]">Loading execution graph...</p>
        ) : !activeExecution ? (
          <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/15 p-6 text-center text-sm text-[#9AA4B2]">
            No multi-agent execution runs recorded yet for task `{selectedTaskId || "—"}`.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="h-72 w-full overflow-hidden rounded-lg border border-[#C7A978]/25 bg-[#0B0D10]">
              <ReactFlow nodes={dag.nodes} edges={dag.edges} fitView nodesDraggable={false}>
                <Background color="rgba(238,242,246,0.06)" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>

            {activeExecution.memo_status === "INSUFFICIENT_EVIDENCE" && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-[#F59E0B]/60 bg-[#402D00]/45 p-4 text-[#FFDF9F]"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
                <div className="text-sm">
                  <p className="font-mono font-bold tracking-wide text-[#F59E0B]">
                    INSUFFICIENT_EVIDENCE REFUSAL ENFORCED
                  </p>
                  <p className="mt-1 text-[#FFDF9F]/90">
                    Zero candidate claims passed deterministic UTF-8 span &amp; policy verification.
                    Synthesizer emitted an empty `verified_claims` list and omitted{" "}
                    <span className="font-mono font-semibold">
                      {activeExecution.memo?.omitted_claim_ids.join(", ") || "all claims"}
                    </span>
                    .
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="aegis-well p-4">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#EEF2F6]">
                    <FileText className="h-4 w-4 text-[#C7A978]" />
                    Risk Memorandum
                  </h3>
                  <TaskStatusBadge status={activeExecution.status} />
                </div>

                {activeExecution.memo ? (
                  <div className="mt-3 space-y-3 text-sm">
                    <p className="rounded border border-[#EEF2F6]/10 bg-[#171B20] p-3 text-[#EEF2F6]">
                      {activeExecution.memo.summary}
                    </p>
                    <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                      {activeExecution.memo.policy_flags.map((flag) => (
                        <span
                          key={flag}
                          className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 px-2.5 py-0.5 text-[#FFB4AB]"
                        >
                          {flag}
                        </span>
                      ))}
                      {activeExecution.memo.policy_flags.length === 0 && (
                        <span className="text-[#9AA4B2]">No risk policy flags triggered.</span>
                      )}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-[#9AA4B2]">
                      Verified Claims: {activeExecution.memo.verified_claims.length} · Omitted:{" "}
                      {activeExecution.memo.omitted_claim_ids.length} · Retries:{" "}
                      {activeExecution.retry_count}
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-[#EF4444]">
                    Execution failed closed: {activeExecution.failure_reason ?? "Unknown abort"}
                  </p>
                )}

                <div className="mt-4 border-t border-[#EEF2F6]/10 pt-3">
                  <h4 className="font-mono text-xs font-semibold text-[#9AA4B2]">
                    Cryptographic Co-Task Receipts ({activeExecution.receipts.length})
                  </h4>
                  <ul className="mt-2 space-y-1.5 font-mono text-xs">
                    {activeExecution.receipts.map((rcpt) => (
                      <li
                        key={rcpt.receipt_id}
                        className="rounded border border-[#EEF2F6]/10 bg-[#171B20] p-2.5"
                      >
                        <div className="flex justify-between text-[#34D399]">
                          <span>
                            {rcpt.from_agent} -&gt; {rcpt.to_agent}
                          </span>
                          <span className="tabular-nums">seq #{rcpt.ledger_sequence}</span>
                        </div>
                        <div className="mt-0.5 text-[#9AA4B2]">
                          receipt: {rcpt.receipt_id} · hash: {shortHash(rcpt.receipt_hash)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="aegis-well p-4">
                <h3 className="font-mono text-xs font-semibold text-[#EEF2F6]">
                  Source Span Evidence &amp; Verdicts ({claimSets.length} attempts)
                </h3>
                <div className="mt-3 space-y-3">
                  {claimSets.map((cs, idx) => {
                    const vs = verdictSets[idx];
                    return (
                      <div
                        key={`${cs.attempt}-${cs.agent_id}`}
                        className="rounded border border-[#EEF2F6]/10 bg-[#171B20] p-3"
                      >
                        <div className="flex items-center justify-between font-mono text-xs">
                          <span className="text-[#E4C491]">
                            Attempt #{cs.attempt} · {cs.agent_id}
                          </span>
                          <span className="text-[#9AA4B2]">
                            src {shortHash(cs.source_sha256)}
                          </span>
                        </div>
                        {vs?.missing_policy_flags && vs.missing_policy_flags.length > 0 && (
                          <div className="mt-1.5 font-mono text-xs text-[#F59E0B]">
                            Omitted risk flags detected: {vs.missing_policy_flags.join(", ")}
                          </div>
                        )}
                        <ul className="mt-2.5 space-y-2">
                          {cs.claims.map((claim) => {
                            const verdict = vs?.verdicts.find((v) => v.claim_id === claim.claim_id);
                            return (
                              <li key={claim.claim_id}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onInspectItem?.({
                                      kind: "claim",
                                      claim,
                                      verdict: verdict ?? null,
                                      receipt: activeExecution.receipts[0] ?? null,
                                      executionId: activeExecution.execution_id,
                                    })
                                  }
                                  className="w-full rounded border border-[#EEF2F6]/10 bg-[#0B0D10] p-2.5 text-left transition hover:border-[#C7A978]/50"
                                >
                                  <div className="flex items-center justify-between font-mono text-xs">
                                    <span className="text-[#EEF2F6]">
                                      {claim.claim_id} [{claim.category}] offsets [
                                      {claim.start_offset}..{claim.end_offset}]
                                    </span>
                                    {verdict && (
                                      <span
                                        className={`inline-flex items-center gap-1 ${
                                          verdict.status === "PASS"
                                            ? "text-[#34D399]"
                                            : "text-[#F59E0B]"
                                        }`}
                                      >
                                        {verdict.offset_verified && (
                                          <CheckCircle2 className="h-3.5 w-3.5" />
                                        )}
                                        {verdict.status}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 font-mono text-xs text-[#9AA4B2]">
                                    &ldquo;{claim.quote}&rdquo;
                                  </p>
                                  {verdict && verdict.policy_flags.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                      {verdict.policy_flags.map((f) => (
                                        <span
                                          key={f}
                                          className="rounded bg-[#93000A]/30 px-1.5 py-0.5 font-mono text-xs text-[#FFB4AB]"
                                        >
                                          {f}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Expandable Signed Contract Submission Console */}
      <section id="contract-submission-console" className="aegis-bay p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display flex items-center gap-2 text-base font-semibold text-[#EEF2F6]">
              <Send className="h-4 w-4 text-[#C7A978]" />
              Signed Contract Submission Console (Client-Side Ed25519)
            </h2>
            <p className="text-xs text-[#9AA4B2]">
              Signs canonical digests strictly in-browser (`aegismesh.action.v1`) with optional
              autonomous Verifier/Synthesizer team discovery.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {frozen && (
              <span className="inline-flex items-center gap-1 rounded border border-[#EF4444]/55 bg-[#93000A]/45 px-2.5 py-1 font-mono text-xs text-[#FFB4AB]">
                <Lock className="h-3 w-3" />
                FREEZE ACTIVE (WRITES WILL RETURN 423)
              </span>
            )}
            <button
              type="button"
              aria-expanded={composerOpen}
              onClick={() => setComposerOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7A978]/40 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#E4C491] hover:border-[#E4C491]"
            >
              {composerOpen ? (
                <>
                  Hide Console
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Expand Submission Console
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {composerOpen && (
          <form onSubmit={handleSignedSubmit} className="mt-4 space-y-3 border-t border-[#EEF2F6]/10 pt-4 text-sm">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
              <select
                aria-label="Submission action mode"
                value={composerMode}
                onChange={(e) => setComposerMode(e.target.value as typeof composerMode)}
                className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              >
                <option value="create_task">POST /tasks (create_task)</option>
                <option value="execute_task">POST /tasks/id/execute</option>
              </select>
              <input
                type="text"
                placeholder="Creator Agent ID"
                value={signerId}
                onChange={(e) => setSignerId(e.target.value)}
                className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
              <input
                type="text"
                placeholder="Task ID"
                value={taskIdInput}
                onChange={(e) => setTaskIdInput(e.target.value)}
                className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
              <input
                type="number"
                min={1}
                placeholder="Key Epoch"
                value={signerEpoch}
                onChange={(e) => setSignerEpoch(Number.parseInt(e.target.value || "1", 10))}
                className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
              <input
                type="number"
                min={1}
                placeholder="Nonce"
                value={signerNonce}
                onChange={(e) => setSignerNonce(Number.parseInt(e.target.value || "1", 10))}
                className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
            </div>

            {composerMode === "execute_task" && (
              <div className="flex flex-wrap items-center gap-3 rounded border border-[#EEF2F6]/10 bg-[#0B0D10] p-2.5 font-mono text-xs">
                <label className="flex items-center gap-2 text-[#EEF2F6]">
                  <input
                    type="checkbox"
                    checked={autonomousTeam}
                    onChange={(e) => setAutonomousTeam(e.target.checked)}
                  />
                  Autonomous Team Discovery (`aegismesh.team.v1` — omit explicit partner IDs)
                </label>
                {!autonomousTeam && (
                  <>
                    <input
                      type="text"
                      value={verifierOverride}
                      onChange={(e) => setVerifierOverride(e.target.value)}
                      placeholder="Verifier ID"
                      className="rounded border border-[#EEF2F6]/15 bg-[#171B20] px-2 py-1 text-xs text-[#EEF2F6]"
                    />
                    <input
                      type="text"
                      value={synthesizerOverride}
                      onChange={(e) => setSynthesizerOverride(e.target.value)}
                      placeholder="Synthesizer ID"
                      className="rounded border border-[#EEF2F6]/15 bg-[#171B20] px-2 py-1 text-xs text-[#EEF2F6]"
                    />
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="password"
                placeholder="Agent Ed25519 Private Seed (32-byte base64 or 64-hex, memory only)"
                value={signerKey}
                onChange={(e) => setSignerKey(e.target.value)}
                className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6] sm:col-span-2"
              />
              <select
                aria-label="Task type"
                value={taskType}
                onChange={(e) => setTaskType(e.target.value as TaskType)}
                className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              >
                <option value="AUDIT_CONTRACT_CLAUSES">AUDIT_CONTRACT_CLAUSES</option>
                <option value="EXTRACT_CLAIMS">EXTRACT_CLAIMS</option>
                <option value="VERIFY_CLAIMS">VERIFY_CLAIMS</option>
                <option value="SYNTHESIZE_MEMO">SYNTHESIZE_MEMO</option>
                <option value="GENERIC_STRUCTURED_TASK">GENERIC_STRUCTURED_TASK</option>
              </select>
            </div>

            <input
              type="text"
              placeholder="Task title"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              className="w-full rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6]"
            />

            <textarea
              rows={3}
              placeholder="Contract text or specification summary"
              value={contractText}
              onChange={(e) => setContractText(e.target.value)}
              className="w-full rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-2 font-mono text-xs text-[#EEF2F6]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg border border-[#E4C491]/70 bg-[#C7A978] px-4 py-1.5 font-mono text-xs font-semibold text-[#0B0D10] transition hover:bg-[#E4C491] disabled:opacity-50"
              >
                {submitting ? "Signing & Submitting..." : "Sign & Submit Envelope"}
              </button>
              {submitState && (
                <span
                  role="status"
                  className={`font-mono text-xs ${
                    submitState.ok ? "text-[#34D399]" : "text-[#EF4444]"
                  }`}
                >
                  {submitState.text}
                </span>
              )}
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
