"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FileText,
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
import { describePolicyFlag, HardwareBayPanel } from "./HardwarePrimitives";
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

export function buildHandoffSteps(execution: ExecutionView | null): {
  stepNumber: number;
  label: string;
  actorFlow: string;
  detail: string;
  receiptId: string | null;
  receiptHash: string | null;
  ledgerSeq: number | null;
}[] {
  if (!execution) return [];
  const r1 = execution.receipts[0] ?? null;
  const r2 = execution.receipts[1] ?? null;
  const steps: {
    stepNumber: number;
    label: string;
    actorFlow: string;
    detail: string;
    receiptId: string | null;
    receiptHash: string | null;
    ledgerSeq: number | null;
  }[] = [
    {
      stepNumber: 1,
      label: "Clause Extraction",
      actorFlow: `${execution.primary_scout_id} -> ${execution.verifier_id}`,
      detail: execution.backup_escalated
        ? "Primary extraction escalated; fallback verification invoked."
        : "Contract clauses extracted and submitted for source span check.",
      receiptId: r1?.receipt_id ?? null,
      receiptHash: r1?.receipt_hash ?? null,
      ledgerSeq: r1?.ledger_sequence ?? null,
    },
  ];
  if (execution.retry_count > 0 || execution.backup_escalated) {
    steps.push({
      stepNumber: 2,
      label: execution.backup_escalated ? "Backup Escalation" : "Bounded Contradiction Retry",
      actorFlow: `${execution.verifier_id} -> ${execution.final_scout_id}`,
      detail: execution.backup_escalated
        ? `Escalated to backup scout (${execution.final_scout_id}) after ${execution.retry_count} retry.`
        : "Single bounded retry executed for mismatched span/policy flag.",
      receiptId: null,
      receiptHash: null,
      ledgerSeq: null,
    });
  }
  steps.push({
    stepNumber: steps.length + 1,
    label: "Risk Synthesis & Verification",
    actorFlow: `${execution.verifier_id} -> ${execution.synthesizer_id}`,
    detail:
      execution.memo_status === "INSUFFICIENT_EVIDENCE"
        ? "Refused summary generation cleanly because zero clauses verified."
        : "Verified clauses compiled into final Audit Report.",
    receiptId: r2?.receipt_id ?? null,
    receiptHash: r2?.receipt_hash ?? null,
    ledgerSeq: r2?.ledger_sequence ?? null,
  });
  return steps;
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
  const handoffSteps = buildHandoffSteps(activeExecution);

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
        text: "Signing key required; keys remain strictly inside browser memory.",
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
          text: `Created draft task ${created.task_id} (${shortHash(created.specification_hash)})`,
        });
        onMutated();
      } else {
        const targetTask = tasks.find((t) => t.task_id === taskIdInput.trim());
        if (!targetTask) {
          setSubmitState({
            ok: false,
            text: `Task "${taskIdInput.trim()}" not found; select an assigned task first.`,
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
          text: `Completed audit run ${executed.execution_id} (${executed.memo_status ?? executed.status})`,
        });
        onMutated();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        const label = err.isFrozen
          ? "HTTP 423 Network Paused"
          : err.isAuthError
            ? `Authorization Failed (${err.status})`
            : `HTTP ${err.status}`;
        setSubmitState({
          ok: false,
          text: `${label} (${err.code}): ${err.message}`,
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
      {/* Task Toolbar + Audit Overview (Live Execution DAG Canvas Removed cleanly) */}
      <HardwareBayPanel
        title="Contract Audit Reports & Source Evidence"
        subtitle="Select a contract task to inspect risk findings, exact quoted evidence, and signed agent handoffs"
        icon={<FileText className="h-4 w-4 text-[#DFC38F]" />}
        headerAction={
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="audit-task-select" className="text-xs font-medium text-[#A1ABBC]">
              Select Audit Task
            </label>
            <select
              id="audit-task-select"
              aria-label="Select executed task"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="rounded-lg border border-[#C7A978]/40 bg-[#0B0D10] px-3 py-1.5 font-mono text-xs text-[#EEF2F6]"
            >
              {tasks.length === 0 ? (
                <option value="">No tasks available</option>
              ) : (
                tasks.map((task) => (
                  <option key={task.task_id} value={task.task_id}>
                    {task.task_id} ({task.status})
                  </option>
                ))
              )}
            </select>
            {activeExecution && <MemoStatusBadge status={activeExecution.memo_status} />}
            {activeExecution && (
              <span
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-0.5 text-xs font-medium ${
                  hasSignedHandoffs
                    ? "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
                    : "border-[#C7A978]/40 bg-[#0B0D10] text-[#DFC38F]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {hasSignedHandoffs ? "Verified Handoffs" : "Deterministic Audit"}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setComposerOpen(true);
                const el = document.getElementById("contract-submission-console");
                if (el && typeof el.scrollIntoView === "function") {
                  el.scrollIntoView({ behavior: "smooth" });
                }
              }}
              className="aegis-gold-pad inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              New Contract Audit
            </button>
          </div>
        }
      >
        {!connected ? (
          <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
            Standby — contract audit reports load once backend API connects.
          </p>
        ) : loadingExec ? (
          <p className="p-4 text-sm text-[#A1ABBC]">Loading contract audit evidence...</p>
        ) : !activeExecution ? (
          <p className="aegis-well p-6 text-center text-sm text-[#A1ABBC]">
            No completed or active contract audit run recorded yet for task{" "}
            <span className="font-mono text-[#EEF2F6]">{selectedTaskId || "—"}</span>.
          </p>
        ) : (
          <div className="space-y-4">
            {activeExecution.memo_status === "INSUFFICIENT_EVIDENCE" && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-[#F59E0B]/60 bg-[#402D00]/45 p-4 text-[#FFDF9F]"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
                <div className="text-sm">
                  <p className="font-bold tracking-wide text-[#F59E0B]">
                    INSUFFICIENT_EVIDENCE Refusal Enforced
                  </p>
                  <p className="mt-1 text-[#FFDF9F]/90">
                    Zero candidate findings passed deterministic exact-quote and policy verification.
                    Synthesizer withheld unverified claims cleanly and omitted{" "}
                    <span className="font-mono font-semibold">
                      {activeExecution.memo?.omitted_claim_ids.join(", ") || "all claims"}
                    </span>
                    .
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Left Column: Audit Report + Ordered Agent Handoff History */}
              <div className="space-y-4">
                <div className="aegis-well p-4">
                  <div className="flex items-center justify-between border-b border-[#EEF2F6]/10 pb-2.5">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-[#EEF2F6]">
                      <FileText className="h-4 w-4 text-[#DFC38F]" />
                      Audit Report &amp; Risk Summary
                    </h3>
                    <TaskStatusBadge status={activeExecution.status} />
                  </div>

                  {activeExecution.memo ? (
                    <div className="mt-3 space-y-3 text-sm">
                      <p className="rounded-lg border border-[#EEF2F6]/10 bg-[#14171C] p-3.5 text-[#EEF2F6]">
                        {activeExecution.memo.summary}
                      </p>

                      {activeExecution.memo.policy_flags.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-[#A1ABBC]">Identified Risk Flags</p>
                          <div className="flex flex-wrap gap-1.5">
                            {activeExecution.memo.policy_flags.map((flag) => (
                              <span
                                key={flag}
                                title={describePolicyFlag(flag)}
                                className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 px-2.5 py-1 text-xs text-[#FFB4AB]"
                              >
                                {describePolicyFlag(flag)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[#A1ABBC]">No risk policy flags triggered.</p>
                      )}

                      <div className="flex flex-wrap gap-4 border-t border-[#EEF2F6]/10 pt-2.5 font-mono text-xs tabular-nums text-[#A1ABBC]">
                        <span>Verified findings: {activeExecution.memo.verified_claims.length}</span>
                        <span>Omitted: {activeExecution.memo.omitted_claim_ids.length}</span>
                        <span>Retries: {activeExecution.retry_count}</span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-[#FFB4AB]">
                      Execution stopped cleanly: {activeExecution.failure_reason ?? "Unknown abort"}
                    </p>
                  )}
                </div>

                {/* Clean Accessible Ordered Agent Handoff History (Replaces Visual DAG Diagram) */}
                <div className="aegis-well p-4">
                  <div className="flex items-center justify-between border-b border-[#EEF2F6]/10 pb-2.5">
                    <h3 className="text-sm font-semibold text-[#EEF2F6]">
                      Agent Handoff History ({handoffSteps.length} steps)
                    </h3>
                    <span className="font-mono text-xs text-[#34D399]">
                      {activeExecution.receipts.length} signed receipt
                      {activeExecution.receipts.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <ol className="mt-3 space-y-2.5">
                    {handoffSteps.map((step) => (
                      <li
                        key={step.stepNumber}
                        className="rounded-lg border border-[#C7A978]/20 bg-[#14171C] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-[#C7A978]/50 bg-[#0B0D10] font-mono text-xs text-[#DFC38F]">
                              {step.stepNumber}
                            </span>
                            <span className="text-sm font-semibold text-[#EEF2F6]">
                              {step.label}
                            </span>
                          </div>
                          <span className="font-mono text-xs text-[#34D399]">
                            {step.actorFlow}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-[#A1ABBC]">{step.detail}</p>
                        {step.receiptId && (
                          <details className="mt-2 font-mono text-xs text-[#A1ABBC]">
                            <summary className="cursor-pointer text-[#DFC38F]">
                              Signed receipt #{step.ledgerSeq} · {shortHash(step.receiptId)}
                            </summary>
                            <p className="mt-1 break-all">receipt_id: {step.receiptId}</p>
                            <p className="break-all">receipt_hash: {step.receiptHash}</p>
                          </details>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              {/* Right Column: Verified Findings & Exact Source Evidence */}
              <div className="aegis-well p-4">
                <div className="border-b border-[#EEF2F6]/10 pb-2.5">
                  <h3 className="text-sm font-semibold text-[#EEF2F6]">
                    Verified Findings &amp; Source Evidence ({claimSets.length} pass
                    {claimSets.length === 1 ? "" : "es"})
                  </h3>
                  <p className="text-xs text-[#A1ABBC]">
                    Click any finding to inspect exact contract byte offsets and cryptographic receipts
                  </p>
                </div>

                <div className="mt-3 space-y-3">
                  {claimSets.map((cs, idx) => {
                    const vs = verdictSets[idx];
                    return (
                      <div
                        key={`${cs.attempt}-${cs.agent_id}`}
                        className="rounded-lg border border-[#EEF2F6]/10 bg-[#14171C] p-3.5"
                      >
                        <div className="flex items-center justify-between font-mono text-xs">
                          <span className="font-semibold text-[#DFC38F]">
                            Pass #{cs.attempt} · Extracted by {cs.agent_id}
                          </span>
                          <span className="text-[#A1ABBC]">
                            doc {shortHash(cs.source_sha256)}
                          </span>
                        </div>
                        {vs?.missing_policy_flags && vs.missing_policy_flags.length > 0 && (
                          <div className="mt-1.5 text-xs text-[#F59E0B]">
                            Omitted risk flags caught during verification:{" "}
                            {vs.missing_policy_flags.join(", ")}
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
                                  className="w-full rounded-lg border border-[#C7A978]/20 bg-[#0B0D10] p-3 text-left transition hover:border-[#DFC38F]"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-[#EEF2F6]">
                                      {claim.category} · {claim.claim_id}
                                    </span>
                                    {verdict && (
                                      <span
                                        className={`inline-flex items-center gap-1 font-mono text-xs font-semibold ${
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
                                  <blockquote className="mt-1.5 border-l-2 border-[#C7A978]/60 pl-2.5 text-sm text-[#EEF2F6]">
                                    &ldquo;{claim.quote}&rdquo;
                                  </blockquote>
                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#A1ABBC]">
                                    <span>
                                      Exact match · chars [{claim.start_offset}..{claim.end_offset}]
                                    </span>
                                    {verdict && verdict.policy_flags.length > 0 && (
                                      <div className="flex flex-wrap gap-1">
                                        {verdict.policy_flags.map((f) => (
                                          <span
                                            key={f}
                                            className="rounded bg-[#93000A]/30 px-1.5 py-0.5 text-[#FFB4AB]"
                                          >
                                            {f}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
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
      </HardwareBayPanel>

      {/* Expandable Client-Side Signed Contract Audit Submission Panel */}
      <section id="contract-submission-console" className="aegis-bay p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display flex items-center gap-2 text-base font-semibold text-[#EEF2F6]">
              <Send className="h-4 w-4 text-[#DFC38F]" />
              Submit or Execute Signed Contract Audit
            </h2>
            <p className="text-xs text-[#A1ABBC]">
              Authorized actions are cryptographically signed in browser memory before transmission.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {frozen && (
              <span className="inline-flex items-center gap-1 rounded border border-[#EF4444]/55 bg-[#93000A]/45 px-2.5 py-1 text-xs font-medium text-[#FFB4AB]">
                <Lock className="h-3 w-3" />
                FREEZE ACTIVE (WRITES WILL RETURN 423)
              </span>
            )}
            <button
              type="button"
              aria-expanded={composerOpen}
              onClick={() => setComposerOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7A978]/40 bg-[#0B0D10] px-3 py-1.5 text-xs font-medium text-[#DFC38F] hover:border-[#DFC38F]"
            >
              {composerOpen ? (
                <>
                  Hide Submission Form
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Open Submission Form
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {composerOpen && (
          <form
            onSubmit={handleSignedSubmit}
            className="mt-4 space-y-3 border-t border-[#C7A978]/20 pt-4 text-sm"
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
              <select
                aria-label="Submission action mode"
                value={composerMode}
                onChange={(e) => setComposerMode(e.target.value as typeof composerMode)}
                className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              >
                <option value="create_task">Create Audit Task</option>
                <option value="execute_task">Run Multi-Agent Audit</option>
              </select>
              <input
                type="text"
                placeholder="Requester Agent ID"
                value={signerId}
                onChange={(e) => setSignerId(e.target.value)}
                className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
              <input
                type="text"
                placeholder="Task ID"
                value={taskIdInput}
                onChange={(e) => setTaskIdInput(e.target.value)}
                className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
              <input
                type="number"
                min={1}
                placeholder="Key Epoch"
                value={signerEpoch}
                onChange={(e) => setSignerEpoch(Number.parseInt(e.target.value || "1", 10))}
                className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
              <input
                type="number"
                min={1}
                placeholder="Nonce"
                value={signerNonce}
                onChange={(e) => setSignerNonce(Number.parseInt(e.target.value || "1", 10))}
                className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
              />
            </div>

            {composerMode === "execute_task" && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#C7A978]/20 bg-[#0B0D10] p-2.5 text-xs">
                <label className="flex items-center gap-2 text-[#EEF2F6]">
                  <input
                    type="checkbox"
                    checked={autonomousTeam}
                    onChange={(e) => setAutonomousTeam(e.target.checked)}
                  />
                  Autonomous Team Discovery (automatically assign highest-ranked Verifier &amp;
                  Synthesizer)
                </label>
                {!autonomousTeam && (
                  <>
                    <input
                      type="text"
                      value={verifierOverride}
                      onChange={(e) => setVerifierOverride(e.target.value)}
                      placeholder="Verifier ID"
                      className="rounded border border-[#EEF2F6]/15 bg-[#17191C] px-2 py-1 font-mono text-xs text-[#EEF2F6]"
                    />
                    <input
                      type="text"
                      value={synthesizerOverride}
                      onChange={(e) => setSynthesizerOverride(e.target.value)}
                      placeholder="Synthesizer ID"
                      className="rounded border border-[#EEF2F6]/15 bg-[#17191C] px-2 py-1 font-mono text-xs text-[#EEF2F6]"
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
                className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6] sm:col-span-2"
              />
              <select
                aria-label="Task type"
                value={taskType}
                onChange={(e) => setTaskType(e.target.value as TaskType)}
                className="rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 font-mono text-xs text-[#EEF2F6]"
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
              placeholder="Contract audit title"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              className="w-full rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6]"
            />

            <textarea
              rows={3}
              placeholder="Paste contract clause language to analyze..."
              value={contractText}
              onChange={(e) => setContractText(e.target.value)}
              className="w-full rounded-lg border border-[#C7A978]/25 bg-[#0B0D10] px-2.5 py-2 font-mono text-xs text-[#EEF2F6]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={submitting}
                className="aegis-gold-pad rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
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
