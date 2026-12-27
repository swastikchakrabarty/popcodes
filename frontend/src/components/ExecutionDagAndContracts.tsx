"use client";

import { Background, Controls, type Edge, type Node, ReactFlow } from "@xyflow/react";
import { AlertTriangle, CheckCircle2, FileText, GitBranch, Lock, Send } from "lucide-react";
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
import { MemoStatusBadge, shortHash, TaskStatusBadge } from "./StatusBadges";

interface ExecutionDagAndContractsProps {
  connected: boolean;
  frozen: boolean;
  tasks: TaskSpec[];
  onMutated: () => void;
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
        background: "#121b2b",
        color: "#e2e8f0",
        border: execution.backup_escalated ? "1px solid #f59e0b" : "1px solid #06b6d4",
        borderRadius: 8,
        fontSize: 12,
        width: 220,
      },
    },
    {
      id: "verifier",
      position: { x: 330, y: 120 },
      data: {
        label: `Verifier (${execution.verifier_id}) · Policy & Offsets`,
      },
      style: {
        background: "#121b2b",
        color: "#e2e8f0",
        border: "1px solid #10b981",
        borderRadius: 8,
        fontSize: 12,
        width: 230,
      },
    },
    {
      id: "synthesizer",
      position: { x: 630, y: 120 },
      data: {
        label: `Synthesizer (${execution.synthesizer_id}) · ${execution.memo_status ?? execution.status}`,
      },
      style: {
        background: "#121b2b",
        color: execution.memo_status === "INSUFFICIENT_EVIDENCE" ? "#fcd34d" : "#e2e8f0",
        border:
          execution.memo_status === "INSUFFICIENT_EVIDENCE"
            ? "1px solid #f59e0b"
            : "1px solid #06b6d4",
        borderRadius: 8,
        fontSize: 12,
        width: 240,
      },
    },
  ];

  const edges: Edge[] = [
    {
      id: "primary-to-verifier",
      source: "scout_primary",
      target: "verifier",
      label: r1 && !execution.backup_escalated ? `rcpt ${shortHash(r1.receipt_id)}` : "ClaimSet #1",
      style: { stroke: "#06b6d4" },
      labelStyle: { fill: "#cbd5e1", fontSize: 10 },
    },
    {
      id: "verifier-to-synthesizer",
      source: "verifier",
      target: "synthesizer",
      label: r2 ? `rcpt ${shortHash(r2.receipt_id)}` : "VerdictSet",
      style: { stroke: "#10b981" },
      labelStyle: { fill: "#cbd5e1", fontSize: 10 },
    },
  ];

  if (execution.retry_count > 0) {
    edges.push({
      id: "contradiction-retry",
      source: "verifier",
      target: execution.backup_escalated ? "scout_backup" : "scout_primary",
      animated: true,
      label: "CONTRADICTION RETRY (max 1)",
      style: { stroke: "#f59e0b", strokeDasharray: "5 4" },
      labelStyle: { fill: "#fcd34d", fontSize: 10 },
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
        background: "#1b140d",
        color: "#fde68a",
        border: "1px solid #f59e0b",
        borderRadius: 8,
        fontSize: 12,
        width: 220,
      },
    });
    edges.push({
      id: "backup-to-verifier",
      source: "scout_backup",
      target: "verifier",
      label: r1 ? `rcpt ${shortHash(r1.receipt_id)}` : "Retry ClaimSet #2",
      style: { stroke: "#f59e0b" },
      labelStyle: { fill: "#fde68a", fontSize: 10 },
    });
  }

  return { nodes, edges };
}

export function ExecutionDagAndContracts({
  connected,
  frozen,
  tasks,
  onMutated,
}: ExecutionDagAndContractsProps) {
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [executions, setExecutions] = useState<ExecutionView[]>([]);
  const [selectedExecId, setSelectedExecId] = useState("");
  const [artifacts, setArtifacts] = useState<ExecutionArtifactPayloadView[]>([]);
  const [loadingExec, setLoadingExec] = useState(false);

  // Client-signed task creation / contract submission form
  const [composerMode, setComposerMode] = useState<"create_task" | "execute_task">("create_task");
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
    if (tasks.length > 0 && !tasks.some((t) => t.task_id === selectedTaskId)) {
      const preferred =
        tasks.find((t) => t.status === "COMPLETED" || t.status === "FAILED") ?? tasks[0];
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
        const envelope = await signActionEnvelope({
          privateKeyInput: signerKey,
          agentId: signerId.trim(),
          keyEpoch: signerEpoch,
          scope: "manage:task",
          nonce: signerNonce,
          taskId: targetTask.task_id,
          action: "execute_task",
          payload: {
            specification_hash: targetTask.specification_hash,
            contract_text: contractText,
            verifier_agent_id: "verifier_01",
            synthesizer_agent_id: "synthesizer_01",
            adapter: "deterministic",
            scenario: "auto",
          },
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
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800 bg-[#0d131f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <GitBranch className="h-4 w-4 text-cyan-400" />
              Live Execution DAG & Receipt Chain
            </h2>
            <p className="text-xs text-slate-400">
              Interactive React Flow audit topology showing Scout -&gt; Verifier -&gt; Synthesizer,
              bounded retry edges, backup escalation, and co-task receipt hashes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select executed task"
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
            {activeExecution && <MemoStatusBadge status={activeExecution.memo_status} />}
          </div>
        </div>

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            Disconnected / No Data
          </p>
        ) : loadingExec ? (
          <p className="mt-4 text-xs text-slate-400">Loading execution graph...</p>
        ) : !activeExecution ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            No multi-agent execution runs recorded yet for task `{selectedTaskId || "—"}`.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="h-72 w-full overflow-hidden rounded border border-slate-800 bg-[#06090f]">
              <ReactFlow nodes={dag.nodes} edges={dag.edges} fitView nodesDraggable={false}>
                <Background color="#1e293b" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>

            {activeExecution.memo_status === "INSUFFICIENT_EVIDENCE" && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-amber-500/60 bg-amber-950/40 p-3.5 text-amber-100"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                <div className="text-xs">
                  <p className="font-mono font-bold tracking-wide text-amber-300">
                    INSUFFICIENT_EVIDENCE REFUSAL ENFORCED
                  </p>
                  <p className="mt-1 text-amber-200/90">
                    Zero candidate claims passed deterministic UTF-8 span &amp; policy verification.
                    Synthesizer emitted an empty `verified_claims` list and isolated{" "}
                    <span className="font-mono font-semibold">
                      {activeExecution.memo?.omitted_claim_ids.join(", ") || "all claims"}
                    </span>
                    .
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded border border-slate-800 bg-[#080d16] p-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-200">
                    <FileText className="h-3.5 w-3.5 text-cyan-400" />
                    Risk Memorandum
                  </h3>
                  <TaskStatusBadge status={activeExecution.status} />
                </div>

                {activeExecution.memo ? (
                  <div className="mt-3 space-y-2.5 text-xs">
                    <p className="rounded border border-slate-800 bg-[#0d131f] p-2.5 text-slate-200">
                      {activeExecution.memo.summary}
                    </p>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {activeExecution.memo.policy_flags.map((flag) => (
                        <span
                          key={flag}
                          className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-rose-300"
                        >
                          {flag}
                        </span>
                      ))}
                      {activeExecution.memo.policy_flags.length === 0 && (
                        <span className="text-slate-500">No risk policy flags triggered.</span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      Verified Claims: {activeExecution.memo.verified_claims.length} · Omitted:{" "}
                      {activeExecution.memo.omitted_claim_ids.length} · Retries:{" "}
                      {activeExecution.retry_count}
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-rose-300">
                    Execution failed closed: {activeExecution.failure_reason ?? "Unknown abort"}
                  </p>
                )}

                <div className="mt-4 border-t border-slate-800 pt-3">
                  <h4 className="font-mono text-[11px] font-semibold text-slate-400">
                    Cryptographic Co-Task Receipts ({activeExecution.receipts.length})
                  </h4>
                  <ul className="mt-1.5 space-y-1.5 font-mono text-[11px]">
                    {activeExecution.receipts.map((rcpt) => (
                      <li
                        key={rcpt.receipt_id}
                        className="rounded border border-slate-800 bg-[#0d131f] p-2"
                      >
                        <div className="flex justify-between text-emerald-300">
                          <span>
                            {rcpt.from_agent} -&gt; {rcpt.to_agent}
                          </span>
                          <span>seq #{rcpt.ledger_sequence}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          receipt: {rcpt.receipt_id} · hash: {shortHash(rcpt.receipt_hash)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded border border-slate-800 bg-[#080d16] p-3.5">
                <h3 className="font-mono text-xs font-semibold text-slate-200">
                  ClaimSet Spans & Deterministic Verdicts ({claimSets.length} attempts)
                </h3>
                <div className="mt-2 space-y-2.5">
                  {claimSets.map((cs, idx) => {
                    const vs = verdictSets[idx];
                    return (
                      <div
                        key={`${cs.attempt}-${cs.agent_id}`}
                        className="rounded border border-slate-800 bg-[#0d131f] p-2.5"
                      >
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span className="text-cyan-300">
                            Attempt #{cs.attempt} · {cs.agent_id}
                          </span>
                          <span className="text-slate-400">
                            src {shortHash(cs.source_sha256)}
                          </span>
                        </div>
                        <ul className="mt-2 space-y-1.5">
                          {cs.claims.map((claim) => {
                            const verdict = vs?.verdicts.find((v) => v.claim_id === claim.claim_id);
                            return (
                              <li
                                key={claim.claim_id}
                                className="rounded border border-slate-800/80 bg-[#06090f] p-2 text-xs"
                              >
                                <div className="flex items-center justify-between font-mono text-[11px]">
                                  <span className="text-slate-200">
                                    {claim.claim_id} [{claim.category}] offsets [
                                    {claim.start_offset}..{claim.end_offset}]
                                  </span>
                                  {verdict && (
                                    <span
                                      className={`inline-flex items-center gap-1 ${
                                        verdict.status === "PASS"
                                          ? "text-emerald-400"
                                          : "text-amber-300"
                                      }`}
                                    >
                                      {verdict.offset_verified && (
                                        <CheckCircle2 className="h-3 w-3" />
                                      )}
                                      {verdict.status}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 font-mono text-[11px] text-slate-400">
                                  &ldquo;{claim.quote}&rdquo;
                                </p>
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

      <section className="rounded-lg border border-slate-800 bg-[#0d131f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Send className="h-4 w-4 text-emerald-400" />
              Signed Contract Submission Console (Client-Side Ed25519)
            </h2>
            <p className="text-xs text-slate-400">
              Signs canonical digests strictly in-browser (`aegismesh.action.v1`) and surfaces `401`,
              `403`, `409`, and `423 Locked` backend enforcement verbatim.
            </p>
          </div>
          {frozen && (
            <span className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-950/50 px-2.5 py-1 font-mono text-[11px] text-rose-300">
              <Lock className="h-3 w-3" />
              FREEZE ACTIVE (WRITES WILL RETURN 423)
            </span>
          )}
        </div>

        <form onSubmit={handleSignedSubmit} className="mt-3 space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
            <select
              aria-label="Submission action mode"
              value={composerMode}
              onChange={(e) => setComposerMode(e.target.value as typeof composerMode)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            >
              <option value="create_task">POST /tasks (create_task)</option>
              <option value="execute_task">POST /tasks/id/execute</option>
            </select>
            <input
              type="text"
              placeholder="Creator Agent ID"
              value={signerId}
              onChange={(e) => setSignerId(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            />
            <input
              type="text"
              placeholder="Task ID"
              value={taskIdInput}
              onChange={(e) => setTaskIdInput(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            />
            <input
              type="number"
              min={1}
              placeholder="Key Epoch"
              value={signerEpoch}
              onChange={(e) => setSignerEpoch(Number.parseInt(e.target.value || "1", 10))}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            />
            <input
              type="number"
              min={1}
              placeholder="Nonce"
              value={signerNonce}
              onChange={(e) => setSignerNonce(Number.parseInt(e.target.value || "1", 10))}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              type="password"
              placeholder="Agent Ed25519 Private Seed (32-byte base64 or 64-hex, memory only)"
              value={signerKey}
              onChange={(e) => setSignerKey(e.target.value)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200 sm:col-span-2"
            />
            <select
              aria-label="Task type"
              value={taskType}
              onChange={(e) => setTaskType(e.target.value as TaskType)}
              className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 font-mono text-slate-200"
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
            className="w-full rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 text-slate-200"
          />

          <textarea
            rows={3}
            placeholder="Contract text or specification summary"
            value={contractText}
            onChange={(e) => setContractText(e.target.value)}
            className="w-full rounded border border-slate-700 bg-[#06090f] px-2.5 py-2 font-mono text-xs text-slate-200"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded border border-cyan-500/50 bg-cyan-500/15 px-4 py-1.5 font-mono text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
            >
              {submitting ? "Signing & Submitting..." : "Sign & Submit Envelope"}
            </button>
            {submitState && (
              <span
                role="status"
                className={`font-mono text-xs ${
                  submitState.ok ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {submitState.text}
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}

