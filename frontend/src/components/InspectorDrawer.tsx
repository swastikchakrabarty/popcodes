"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  FileCheck2,
  Fingerprint,
  Hash,
  KeyRound,
  Scale,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect } from "react";

import type {
  AgentView,
  BidView,
  CapabilityView,
  Claim,
  Discovery,
  Evaluation,
  EventView,
  LeaseView,
  Listing,
  TaskReceiptView,
  TaskSpec,
  TrustAgentView,
  Verdict,
} from "@/lib/types";
import {
  formatMs,
  LifecycleBadge,
  PresenceBadge,
  shortHash,
  TaskStatusBadge,
} from "./StatusBadges";

export type InspectorItem =
  | {
      kind: "agent";
      listing: Listing;
      detail?: AgentView | null;
      trust?: TrustAgentView | null;
      caps?: CapabilityView[];
      leases?: LeaseView[];
    }
  | {
      kind: "task";
      task: TaskSpec;
      ranking?: Discovery | null;
      bids?: BidView[];
    }
  | {
      kind: "claim";
      claim: Claim;
      verdict?: Verdict | null;
      receipt?: TaskReceiptView | null;
      executionId?: string;
    }
  | {
      kind: "candidate";
      evaluation: Evaluation;
      taskId: string;
    }
  | {
      kind: "event";
      event: EventView;
    };

interface InspectorDrawerProps {
  item: InspectorItem | null;
  onClose: () => void;
}

export function InspectorDrawer({ item, onClose }: InspectorDrawerProps) {
  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [item, onClose]);

  return (
    <AnimatePresence>
      {item && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Forensic Inspector Drawer"
        >
          <motion.button
            type="button"
            aria-label="Dismiss inspector backdrop"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-[#080e19]/75 backdrop-blur-[2px]"
          />

          <motion.aside
            data-testid="inspector-drawer"
            initial={{ x: 42, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 42, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex h-full w-full max-w-[480px] flex-col border-l border-[#3d494c]/70 bg-[#0d131f] shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-[#3d494c]/60 bg-[#161c27] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#2fd9f4]/40 bg-[#2fd9f4]/10 text-[#2fd9f4]">
                  {item.kind === "agent" && <KeyRound className="h-4 w-4" />}
                  {item.kind === "task" && <Scale className="h-4 w-4" />}
                  {item.kind === "claim" && <FileCheck2 className="h-4 w-4" />}
                  {item.kind === "candidate" && <Fingerprint className="h-4 w-4" />}
                  {item.kind === "event" && <Hash className="h-4 w-4" />}
                </div>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-widest text-[#2fd9f4]">
                    Forensic Inspector · {item.kind.toUpperCase()}
                  </p>
                  <h2 className="font-display text-sm font-semibold text-[#dde2f2]">
                    {item.kind === "agent" && item.listing.agent_id}
                    {item.kind === "task" && item.task.task_id}
                    {item.kind === "claim" && item.claim.claim_id}
                    {item.kind === "candidate" && item.evaluation.agent_id}
                    {item.kind === "event" && `Seq #${item.event.sequence_number} · ${item.event.event_type}`}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close inspector drawer"
                onClick={onClose}
                className="rounded-lg border border-[#3d494c]/60 bg-[#1a202b] p-1.5 text-[#bcc9cd] transition hover:border-[#2fd9f4]/60 hover:text-[#dde2f2]"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {item.kind === "agent" && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <LifecycleBadge status={item.listing.status} />
                    <PresenceBadge availability={item.listing.availability} />
                    <span className="rounded border border-[#3d494c]/60 bg-[#1a202b] px-2 py-0.5 font-mono text-[11px] text-[#bcc9cd]">
                      owner: {item.listing.owner_id}
                    </span>
                  </div>

                  <div className="aegis-panel space-y-2 p-3.5 font-mono text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#869397]">Last Heartbeat</span>
                      <span className="tabular-nums text-[#dde2f2]">
                        {formatMs(item.listing.last_heartbeat)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#869397]">Concurrency</span>
                      <span className="tabular-nums text-[#2fd9f4]">
                        {item.listing.workload} / {item.listing.maximum_concurrency} active
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#869397]">Reputation (bp)</span>
                      <span className="tabular-nums text-[#4edea3]">
                        {item.listing.reputation} bp
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#869397]">Available Stake</span>
                      <span className="tabular-nums text-[#dde2f2]">
                        {item.listing.available_stake}
                      </span>
                    </div>
                    {item.detail && (
                      <>
                        <div className="border-t border-[#3d494c]/50 pt-2">
                          <span className="text-[#869397]">Ed25519 Public Key</span>
                          <p className="mt-1 break-all rounded bg-[#080e19] p-2 text-[10px] text-[#2fd9f4]">
                            {item.detail.public_key_ed25519}
                          </p>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#869397]">Key Epoch / Last Nonce</span>
                          <span className="tabular-nums text-[#dde2f2]">
                            epoch #{item.detail.key_epoch} · nonce #{item.detail.last_accepted_nonce}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#869397]">Locked / Total Stake</span>
                          <span className="tabular-nums text-[#ffb95f]">
                            {item.detail.stake_locked} / {item.detail.stake_total}
                          </span>
                        </div>
                      </>
                    )}
                    {item.trust && (
                      <div className="flex justify-between gap-2">
                        <span className="text-[#869397]">EigenTrust Edges</span>
                        <span className="tabular-nums text-[#dde2f2]">
                          {item.trust.verified_edge_count} verified · {item.trust.rejected_edge_count}{" "}
                          rejected
                        </span>
                      </div>
                    )}
                  </div>

                  {item.leases && (
                    <div className="aegis-panel p-3.5">
                      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#bcc9cd]">
                        Capability Leases ({item.leases.length})
                      </h3>
                      <ul className="mt-2 space-y-1.5 font-mono text-[11px]">
                        {item.leases.map((lease) => {
                          const revoked = lease.revoked_at !== null;
                          return (
                            <li
                              key={lease.lease_id}
                              className="flex items-center justify-between rounded border border-[#3d494c]/50 bg-[#080e19] px-2.5 py-1.5"
                            >
                              <span className="text-[#dde2f2]">{lease.allowed_scope}</span>
                              <span className={revoked ? "text-[#ffb4ab]" : "text-[#4edea3]"}>
                                {revoked ? "REVOKED" : `epoch ${lease.key_epoch} · ${shortHash(lease.lease_id)}`}
                              </span>
                            </li>
                          );
                        })}
                        {item.leases.length === 0 && (
                          <li className="text-[#869397]">No capability leases recorded.</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {item.caps && (
                    <div className="aegis-panel p-3.5">
                      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#bcc9cd]">
                        Schema Bindings ({item.caps.length})
                      </h3>
                      <ul className="mt-2 space-y-1.5 font-mono text-[10px]">
                        {item.caps.map((c) => (
                          <li
                            key={c.capability_id}
                            className="rounded border border-[#3d494c]/50 bg-[#080e19] p-2"
                          >
                            <div className="font-semibold text-[#2fd9f4]">{c.capability_name}</div>
                            <div className="mt-0.5 text-[#869397]">in: {c.input_schema_hash}</div>
                            <div className="text-[#869397]">out: {c.output_schema_hash}</div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}

              {item.kind === "task" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <TaskStatusBadge status={item.task.status} />
                    <span className="rounded border border-[#3d494c]/60 bg-[#1a202b] px-2 py-0.5 font-mono text-[11px] text-[#bcc9cd]">
                      {item.task.task_type}
                    </span>
                  </div>
                  <div className="aegis-panel space-y-2 p-3.5 font-mono text-[11px]">
                    <p className="font-sans text-xs font-medium text-[#dde2f2]">{item.task.title}</p>
                    <p className="font-sans text-xs text-[#bcc9cd]">{item.task.description}</p>
                    <div className="border-t border-[#3d494c]/50 pt-2">
                      <span className="text-[#869397]">Specification Hash</span>
                      <p className="mt-0.5 break-all rounded bg-[#080e19] p-2 text-[10px] text-[#2fd9f4]">
                        {item.task.specification_hash}
                      </p>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#869397]">Min Reputation / Min Stake</span>
                      <span className="tabular-nums text-[#dde2f2]">
                        {item.task.minimum_reputation} bp / {item.task.minimum_stake}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#869397]">Bid Deadline</span>
                      <span className="tabular-nums text-[#dde2f2]">
                        {formatMs(item.task.bid_deadline)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {item.kind === "claim" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#2fd9f4]/40 bg-[#2fd9f4]/10 px-2 py-0.5 font-mono text-[11px] text-[#2fd9f4]">
                      {item.claim.category}
                    </span>
                    {item.verdict && (
                      <span
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          item.verdict.status === "PASS"
                            ? "border-[#4edea3]/50 bg-[#4edea3]/10 text-[#4edea3]"
                            : item.verdict.status === "CHALLENGED"
                              ? "border-[#ffb95f]/50 bg-[#ffb95f]/10 text-[#ffb95f]"
                              : "border-[#ffb4ab]/50 bg-[#93000a]/40 text-[#ffb4ab]"
                        }`}
                      >
                        VERDICT: {item.verdict.status}
                      </span>
                    )}
                  </div>

                  <div className="aegis-panel space-y-2 p-3.5 text-xs">
                    <p className="font-medium text-[#dde2f2]">{item.claim.summary}</p>
                    <div className="rounded border border-[#3d494c]/60 bg-[#080e19] p-3 font-mono text-[11px]">
                      <div className="mb-1 flex justify-between text-[#869397]">
                        <span>Span Offset Proof</span>
                        <span className="tabular-nums text-[#2fd9f4]">
                          [{item.claim.start_offset}..{item.claim.end_offset}]
                        </span>
                      </div>
                      <blockquote className="border-l-2 border-[#2fd9f4] pl-2.5 text-[#dde2f2]">
                        &ldquo;{item.claim.quote}&rdquo;
                      </blockquote>
                    </div>
                    <div className="font-mono text-[10px] text-[#869397]">
                      Source SHA-256: <span className="text-[#bcc9cd]">{item.claim.source_sha256}</span>
                    </div>
                  </div>

                  {item.verdict && (
                    <div className="aegis-panel space-y-1.5 p-3.5 font-mono text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-[#869397]">Offset Slice Verified</span>
                        <span className={item.verdict.offset_verified ? "text-[#4edea3]" : "text-[#ffb4ab]"}>
                          {item.verdict.offset_verified ? "TRUE (EXACT)" : "FALSE (MISMATCH)"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#869397]">Source Hash Verified</span>
                        <span className={item.verdict.source_verified ? "text-[#4edea3]" : "text-[#ffb4ab]"}>
                          {item.verdict.source_verified ? "TRUE" : "FALSE"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#869397]">Policy Flags</span>
                        <span className="text-[#ffb95f]">
                          {item.verdict.policy_flags.length > 0
                            ? item.verdict.policy_flags.join(", ")
                            : "NONE"}
                        </span>
                      </div>
                      <div className="pt-1 font-sans text-xs text-[#bcc9cd]">
                        {item.verdict.reasons.length > 0
                          ? item.verdict.reasons.join(" · ")
                          : "Passed deterministic verification checks."}
                      </div>
                    </div>
                  )}

                  {item.receipt && (
                    <div className="aegis-panel space-y-1 p-3.5 font-mono text-[10px]">
                      <p className="text-[11px] font-semibold text-[#4edea3]">
                        Signed Co-Task Handoff Receipt #{item.receipt.ledger_sequence}
                      </p>
                      <p className="text-[#bcc9cd]">
                        {item.receipt.from_agent} -&gt; {item.receipt.to_agent}
                      </p>
                      <p className="break-all text-[#869397]">receipt_hash: {item.receipt.receipt_hash}</p>
                      <p className="break-all text-[#869397]">artifact_hash: {item.receipt.artifact_hash}</p>
                    </div>
                  )}
                </div>
              )}

              {item.kind === "candidate" && (
                <div className="aegis-panel space-y-2.5 p-3.5 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[#869397]">Task</span>
                    <span className="text-[#2fd9f4]">{item.taskId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#869397]">Composite Score</span>
                    <span className="tabular-nums font-semibold text-[#4edea3]">
                      {item.evaluation.score ?? "REJECTED"} {item.evaluation.score !== null ? "bp" : ""}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-[#3d494c]/50 pt-2">
                    <div className="rounded bg-[#080e19] p-2">
                      <span className="text-[10px] text-[#869397]">Capability Fit</span>
                      <p className="tabular-nums text-[#dde2f2]">
                        {item.evaluation.components.capability_fit} bp
                      </p>
                    </div>
                    <div className="rounded bg-[#080e19] p-2">
                      <span className="text-[10px] text-[#869397]">Effective Trust</span>
                      <p className="tabular-nums text-[#dde2f2]">
                        {item.evaluation.components.effective_trust} bp
                      </p>
                    </div>
                    <div className="rounded bg-[#080e19] p-2">
                      <span className="text-[10px] text-[#869397]">Capacity</span>
                      <p className="tabular-nums text-[#dde2f2]">
                        {item.evaluation.components.available_capacity} bp
                      </p>
                    </div>
                    <div className="rounded bg-[#080e19] p-2">
                      <span className="text-[10px] text-[#869397]">Stake Sufficiency</span>
                      <p className="tabular-nums text-[#dde2f2]">
                        {item.evaluation.components.stake_sufficiency} bp
                      </p>
                    </div>
                  </div>
                  {item.evaluation.rejection_reasons.length > 0 && (
                    <div className="rounded border border-[#93000a]/60 bg-[#93000a]/25 p-2.5 text-[#ffb4ab]">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Rejection Reasons
                      </div>
                      <ul className="mt-1 list-disc pl-4">
                        {item.evaluation.rejection_reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {item.kind === "event" && (
                <div className="aegis-panel space-y-2 p-3.5 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[#869397]">Actor</span>
                    <span className="text-[#2fd9f4]">{item.event.actor_id ?? "system"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#869397]">Task</span>
                    <span className="text-[#dde2f2]">{item.event.task_id ?? "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#869397]">Timestamp</span>
                    <span className="tabular-nums text-[#dde2f2]">
                      {formatMs(item.event.timestamp)}
                    </span>
                  </div>
                  <div className="border-t border-[#3d494c]/50 pt-2">
                    <span className="text-[#869397]">Event Hash</span>
                    <p className="mt-0.5 break-all rounded bg-[#080e19] p-1.5 text-[10px] text-[#4edea3]">
                      {item.event.event_hash}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#869397]">Previous Hash</span>
                    <p className="mt-0.5 break-all rounded bg-[#080e19] p-1.5 text-[10px] text-[#bcc9cd]">
                      {item.event.previous_hash ?? "GENESIS"}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#869397]">Metadata (Sensitive text redacted)</span>
                    <pre className="mt-1 max-h-56 overflow-auto rounded bg-[#080e19] p-2 text-[10px] text-[#dde2f2]">
                      {JSON.stringify(item.event.metadata, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
