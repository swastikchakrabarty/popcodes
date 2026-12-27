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
import type { InspectorItem } from "./InspectorDrawer";
import { MemoStatusBadge, shortHash, TaskStatusBadge } from "./StatusBadges";

interface ExecutionDagAndContractsProps {
  connected: boolean;
  frozen: boolean;
  tasks: TaskSpec[];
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
        background: "#161c27",
        color: "#dde2f2",
        border: execution.backup_escalated ? "1px solid #ffb95f" : "1px solid #2fd9f4",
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
        background: "#161c27",
        color: "#dde2f2",
        border: "1px solid #4edea3",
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
        background: "#161c27",
        color: execution.memo_status === "INSUFFICIENT_EVIDENCE" ? "#ffb95f" : "#dde2f2",
        border:
          execution.memo_status === "INSUFFICIENT_EVIDENCE"
            ? "1px solid #ffb95f"
            : "1px solid #2fd9f4",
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
      style: { stroke: "#2fd9f4" },
      labelStyle: { fill: "#bcc9cd", fontSize: 10 },
    },
    {
      id: "verifier-to-synthesizer",
      source: "verifier",
      target: "synthesizer",
      label: r2 ? `rcpt ${shortHash(r2.receipt_id)}` : "VerdictSet",
      style: { stroke: "#4edea3" },
      labelStyle: { fill: "#bcc9cd", fontSize: 10 },
    },
  ];

  if (execution.retry_count > 0) {
    edges.push({
      id: "contradiction-retry",
      source: "verifier",
      target: execution.backup_escalated ? "scout_backup" : "scout_primary",
      animated: true,
      label: "CONTRADICTION RETRY (max 1)",
      style: { stroke: "#ffb95f", strokeDasharray: "5 4" },
      labelStyle: { fill: "#ffddb8", fontSize: 10 },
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
        color: "#ffddb8",
        border: "1px solid #ffb95f",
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
      style: { stroke: "#ffb95f" },
      labelStyle: { fill: "#ffddb8", fontSize: 10 },
    });
  }

  return { nodes, edges };
}

export function ExecutionDagAndContracts({
  connected,
  frozen,
  tasks,
  onMutated,
  onInspectItem,
}: ExecutionDagAndContractsProps) {
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [executions, setExecutions] = useState<ExecutionView[]>([]);
  const [selectedExecId, setSelectedExecId] = useState("");
  const [artifacts, setArtifacts] = useState<ExecutionArtifactPayloadView[]>([]);
  const [loadingExec, setLoadingExec] = useState(false);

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
      <section className="aegis-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#3d494c]/55 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-sm font-semibold text-[#dde2f2]">
              <GitBranch className="h-4 w-4 text-[#2fd9f4]" />
              Live Execution DAG &amp; Receipt Chain
            </h2>
            <p className="text-xs text-[#869397]">
              Interactive React Flow audit topology showing Scout -&gt; Verifier -&gt; Synthesizer,
              bounded retry edges, backup escalation, and co-task receipt hashes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select executed task"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-3 py-1.5 font-mono text-xs text-[#dde2f2]"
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
          <p className="mt-4 rounded border border-dashed border-[#3d494c]/60 p-6 text-center text-xs text-[#869397]">
            Disconnected / No Data
          </p>
        ) : loadingExec ? (
          <p className="mt-4 text-xs text-[#869397]">Loading execution graph...</p>
        ) : !activeExecution ? (
          <p className="mt-4 rounded border border-dashed border-[#3d494c]/60 p-6 text-center text-xs text-[#869397]">
            No multi-agent execution runs recorded yet for task `{selectedTaskId || "—"}`.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="h-72 w-full overflow-hidden rounded-lg border border-[#3d494c]/55 bg-[#080e19]">
              <ReactFlow nodes={dag.nodes} edges={dag.edges} fitView nodesDraggable={false}>
                <Background color="#242a36" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>

            {activeExecution.memo_status === "INSUFFICIENT_EVIDENCE" && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-[#ffb95f]/60 bg-[#472a00]/30 p-3.5 text-[#ffddb8]"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#ffb95f]" />
                <div className="text-xs">
                  <p className="font-mono font-bold tracking-wide text-[#ffb95f]">
                    INSUFFICIENT_EVIDENCE REFUSAL ENFORCED
                  </p>
                  <p className="mt-1 text-[#ffddb8]/90">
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
              <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#dde2f2]">
                    <FileText className="h-3.5 w-3.5 text-[#2fd9f4]" />
                    Risk Memorandum
                  </h3>
                  <TaskStatusBadge status={activeExecution.status} />
                </div>

                {activeExecution.memo ? (
                  <div className="mt-3 space-y-2.5 text-xs">
                    <p className="rounded border border-[#3d494c]/50 bg-[#161c27] p-2.5 text-[#dde2f2]">
                      {activeExecution.memo.summary}
                    </p>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {activeExecution.memo.policy_flags.map((flag) => (
                        <span
                          key={flag}
                          className="rounded border border-[#ffb4ab]/45 bg-[#93000a]/30 px-2 py-0.5 text-[#ffb4ab]"
                        >
                          {flag}
                        </span>
                      ))}
                      {activeExecution.memo.policy_flags.length === 0 && (
                        <span className="text-[#869397]">No risk policy flags triggered.</span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-[#869397]">
                      Verified Claims: {activeExecution.memo.verified_claims.length} · Omitted:{" "}
                      {activeExecution.memo.omitted_claim_ids.length} · Retries:{" "}
                      {activeExecution.retry_count}
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[#ffb4ab]">
                    Execution failed closed: {activeExecution.failure_reason ?? "Unknown abort"}
                  </p>
                )}

                <div className="mt-4 border-t border-[#3d494c]/55 pt-3">
                  <h4 className="font-mono text-[11px] font-semibold text-[#bcc9cd]">
                    Cryptographic Co-Task Receipts ({activeExecution.receipts.length})
                  </h4>
                  <ul className="mt-1.5 space-y-1.5 font-mono text-[11px]">
                    {activeExecution.receipts.map((rcpt) => (
                      <li
                        key={rcpt.receipt_id}
                        className="rounded border border-[#3d494c]/50 bg-[#161c27] p-2"
                      >
                        <div className="flex justify-between text-[#4edea3]">
                          <span>
                            {rcpt.from_agent} -&gt; {rcpt.to_agent}
                          </span>
                          <span className="tabular-nums">seq #{rcpt.ledger_sequence}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-[#869397]">
                          receipt: {rcpt.receipt_id} · hash: {shortHash(rcpt.receipt_hash)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-lg border border-[#3d494c]/55 bg-[#080e19] p-3.5">
                <h3 className="font-mono text-xs font-semibold text-[#dde2f2]">
                  ClaimSet Spans &amp; Deterministic Verdicts ({claimSets.length} attempts)
                </h3>
                <div className="mt-2 space-y-2.5">
                  {claimSets.map((cs, idx) => {
                    const vs = verdictSets[idx];
                    return (
                      <div
                        key={`${cs.attempt}-${cs.agent_id}`}
                        className="rounded border border-[#3d494c]/55 bg-[#161c27] p-2.5"
                      >
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span className="text-[#2fd9f4]">
                            Attempt #{cs.attempt} · {cs.agent_id}
                          </span>
                          <span className="text-[#869397]">
                            src {shortHash(cs.source_sha256)}
                          </span>
                        </div>
                        <ul className="mt-2 space-y-1.5">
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
                                  className="w-full rounded border border-[#3d494c]/50 bg-[#080e19] p-2 text-left text-xs transition hover:border-[#2fd9f4]/50"
                                >
                                  <div className="flex items-center justify-between font-mono text-[11px]">
                                    <span className="text-[#dde2f2]">
                                      {claim.claim_id} [{claim.category}] offsets [
                                      {claim.start_offset}..{claim.end_offset}]
                                    </span>
                                    {verdict && (
                                      <span
                                        className={`inline-flex items-center gap-1 ${
                                          verdict.status === "PASS"
                                            ? "text-[#4edea3]"
                                            : "text-[#ffb95f]"
                                        }`}
                                      >
                                        {verdict.offset_verified && (
                                          <CheckCircle2 className="h-3 w-3" />
                                        )}
                                        {verdict.status}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 font-mono text-[11px] text-[#869397]">
                                    &ldquo;{claim.quote}&rdquo;
                                  </p>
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

      <section className="aegis-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3d494c]/55 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-sm font-semibold text-[#dde2f2]">
              <Send className="h-4 w-4 text-[#4edea3]" />
              Signed Contract Submission Console (Client-Side Ed25519)
            </h2>
            <p className="text-xs text-[#869397]">
              Signs canonical digests strictly in-browser (`aegismesh.action.v1`) and surfaces `401`,
              `403`, `409`, and `423 Locked` backend enforcement verbatim.
            </p>
          </div>
          {frozen && (
            <span className="inline-flex items-center gap-1 rounded border border-[#ffb4ab]/50 bg-[#93000a]/35 px-2.5 py-1 font-mono text-[11px] text-[#ffb4ab]">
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
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 font-mono text-[#dde2f2]"
            >
              <option value="create_task">POST /tasks (create_task)</option>
              <option value="execute_task">POST /tasks/id/execute</option>
            </select>
            <input
              type="text"
              placeholder="Creator Agent ID"
              value={signerId}
              onChange={(e) => setSignerId(e.target.value)}
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 font-mono text-[#dde2f2]"
            />
            <input
              type="text"
              placeholder="Task ID"
              value={taskIdInput}
              onChange={(e) => setTaskIdInput(e.target.value)}
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 font-mono text-[#dde2f2]"
            />
            <input
              type="number"
              min={1}
              placeholder="Key Epoch"
              value={signerEpoch}
              onChange={(e) => setSignerEpoch(Number.parseInt(e.target.value || "1", 10))}
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 font-mono text-[#dde2f2]"
            />
            <input
              type="number"
              min={1}
              placeholder="Nonce"
              value={signerNonce}
              onChange={(e) => setSignerNonce(Number.parseInt(e.target.value || "1", 10))}
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 font-mono text-[#dde2f2]"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              type="password"
              placeholder="Agent Ed25519 Private Seed (32-byte base64 or 64-hex, memory only)"
              value={signerKey}
              onChange={(e) => setSignerKey(e.target.value)}
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 font-mono text-[#dde2f2] sm:col-span-2"
            />
            <select
              aria-label="Task type"
              value={taskType}
              onChange={(e) => setTaskType(e.target.value as TaskType)}
              className="rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 font-mono text-[#dde2f2]"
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
            className="w-full rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-1.5 text-[#dde2f2]"
          />

          <textarea
            rows={3}
            placeholder="Contract text or specification summary"
            value={contractText}
            onChange={(e) => setContractText(e.target.value)}
            className="w-full rounded border border-[#3d494c]/70 bg-[#080e19] px-2.5 py-2 font-mono text-xs text-[#dde2f2]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md border border-[#2fd9f4]/50 bg-[#2fd9f4]/15 px-4 py-1.5 font-mono text-xs font-semibold text-[#a2eeff] transition hover:bg-[#2fd9f4]/25 disabled:opacity-50"
            >
              {submitting ? "Signing & Submitting..." : "Sign & Submit Envelope"}
            </button>
            {submitState && (
              <span
                role="status"
                className={`font-mono text-xs ${
                  submitState.ok ? "text-[#4edea3]" : "text-[#ffb4ab]"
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
