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
            className="fixed inset-0 bg-[#0b0a09]/75 backdrop-blur-xs"
          />

          <motion.aside
            data-testid="inspector-drawer"
            initial={{ x: 44, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 44, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="aegis-glass-elevated relative z-10 flex h-full w-full max-w-[480px] flex-col rounded-none border-y-0 border-r-0 border-l border-[rgba(255,232,198,0.14)]"
          >
            <header className="flex items-center justify-between border-b border-[rgba(255,232,198,0.10)] bg-[#141210]/70 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#f5b971]/40 bg-[#f5b971]/12 text-[#f5b971]">
                  {item.kind === "agent" && <KeyRound className="h-4 w-4" />}
                  {item.kind === "task" && <Scale className="h-4 w-4" />}
                  {item.kind === "claim" && <FileCheck2 className="h-4 w-4" />}
                  {item.kind === "candidate" && <Fingerprint className="h-4 w-4" />}
                  {item.kind === "event" && <Hash className="h-4 w-4" />}
                </div>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-widest text-[#f5b971]">
                    Forensic Inspector · {item.kind.toUpperCase()}
                  </p>
                  <h2 className="font-display text-sm font-semibold text-[#e8e1dd]">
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
                className="rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#1d1b19] p-1.5 text-[#d7c3b2] transition hover:border-[#f5b971]/55 hover:text-[#ffddb8]"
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
                    <span className="rounded-full border border-[rgba(255,232,198,0.12)] bg-[#141210] px-2.5 py-0.5 font-mono text-[11px] text-[#d7c3b2]">
                      owner: {item.listing.owner_id}
                    </span>
                  </div>

                  <div className="aegis-glass-subtle space-y-2 p-3.5 font-mono text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9f8e7e]">Last Heartbeat</span>
                      <span className="tabular-nums text-[#e8e1dd]">
                        {formatMs(item.listing.last_heartbeat)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9f8e7e]">Concurrency</span>
                      <span className="tabular-nums text-[#f5b971]">
                        {item.listing.workload} / {item.listing.maximum_concurrency} active
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9f8e7e]">Reputation (bp)</span>
                      <span className="tabular-nums text-[#34d399]">
                        {item.listing.reputation} bp
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9f8e7e]">Available Stake</span>
                      <span className="tabular-nums text-[#e8e1dd]">
                        {item.listing.available_stake}
                      </span>
                    </div>
                    {item.detail && (
                      <>
                        <div className="border-t border-[rgba(255,232,198,0.08)] pt-2">
                          <span className="text-[#9f8e7e]">Ed25519 Public Key</span>
                          <p className="mt-1 break-all rounded-lg bg-[#0b0a09] p-2 text-[10px] text-[#f5b971]">
                            {item.detail.public_key_ed25519}
                          </p>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#9f8e7e]">Key Epoch / Last Nonce</span>
                          <span className="tabular-nums text-[#e8e1dd]">
                            epoch #{item.detail.key_epoch} · nonce #{item.detail.last_accepted_nonce}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#9f8e7e]">Locked / Total Stake</span>
                          <span className="tabular-nums text-[#fbbf24]">
                            {item.detail.stake_locked} / {item.detail.stake_total}
                          </span>
                        </div>
                      </>
                    )}
                    {item.trust && (
                      <div className="flex justify-between gap-2">
                        <span className="text-[#9f8e7e]">EigenTrust Edges</span>
                        <span className="tabular-nums text-[#e8e1dd]">
                          {item.trust.verified_edge_count} verified · {item.trust.rejected_edge_count}{" "}
                          rejected
                        </span>
                      </div>
                    )}
                  </div>

                  {item.leases && (
                    <div className="aegis-glass-subtle p-3.5">
                      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#d7c3b2]">
                        Capability Leases ({item.leases.length})
                      </h3>
                      <ul className="mt-2 space-y-1.5 font-mono text-[11px]">
                        {item.leases.map((lease) => {
                          const revoked = lease.revoked_at !== null;
                          return (
                            <li
                              key={lease.lease_id}
                              className="flex items-center justify-between rounded-lg border border-[rgba(255,232,198,0.08)] bg-[#0b0a09]/85 px-2.5 py-1.5"
                            >
                              <span className="text-[#e8e1dd]">{lease.allowed_scope}</span>
                              <span className={revoked ? "text-[#f87171]" : "text-[#34d399]"}>
                                {revoked ? "REVOKED" : `epoch ${lease.key_epoch} · ${shortHash(lease.lease_id)}`}
                              </span>
                            </li>
                          );
                        })}
                        {item.leases.length === 0 && (
                          <li className="text-[#9f8e7e]">No capability leases recorded.</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {item.caps && (
                    <div className="aegis-glass-subtle p-3.5">
                      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#d7c3b2]">
                        Schema Bindings ({item.caps.length})
                      </h3>
                      <ul className="mt-2 space-y-1.5 font-mono text-[10px]">
                        {item.caps.map((c) => (
                          <li
                            key={c.capability_id}
                            className="rounded-lg border border-[rgba(255,232,198,0.08)] bg-[#0b0a09]/85 p-2"
                          >
                            <div className="font-semibold text-[#f5b971]">{c.capability_name}</div>
                            <div className="mt-0.5 text-[#9f8e7e]">in: {c.input_schema_hash}</div>
                            <div className="text-[#9f8e7e]">out: {c.output_schema_hash}</div>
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
                    <span className="rounded-full border border-[rgba(255,232,198,0.12)] bg-[#141210] px-2.5 py-0.5 font-mono text-[11px] text-[#d7c3b2]">
                      {item.task.task_type}
                    </span>
                  </div>
                  <div className="aegis-glass-subtle space-y-2 p-3.5 font-mono text-[11px]">
                    <p className="font-sans text-xs font-medium text-[#e8e1dd]">{item.task.title}</p>
                    <p className="font-sans text-xs text-[#d7c3b2]">{item.task.description}</p>
                    <div className="border-t border-[rgba(255,232,198,0.08)] pt-2">
                      <span className="text-[#9f8e7e]">Specification Hash</span>
                      <p className="mt-0.5 break-all rounded-lg bg-[#0b0a09] p-2 text-[10px] text-[#f5b971]">
                        {item.task.specification_hash}
                      </p>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9f8e7e]">Min Reputation / Min Stake</span>
                      <span className="tabular-nums text-[#e8e1dd]">
                        {item.task.minimum_reputation} bp / {item.task.minimum_stake}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9f8e7e]">Bid Deadline</span>
                      <span className="tabular-nums text-[#e8e1dd]">
                        {formatMs(item.task.bid_deadline)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {item.kind === "claim" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[#f5b971]/40 bg-[#f5b971]/12 px-2.5 py-0.5 font-mono text-[11px] text-[#ffddb8]">
                      {item.claim.category}
                    </span>
                    {item.verdict && (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                          item.verdict.status === "PASS"
                            ? "border-[#34d399]/50 bg-[#34d399]/10 text-[#6ee7b7]"
                            : item.verdict.status === "CHALLENGED"
                              ? "border-[#fbbf24]/50 bg-[#fbbf24]/10 text-[#fde68a]"
                              : "border-[#f87171]/50 bg-[#93000a]/40 text-[#fecaca]"
                        }`}
                      >
                        VERDICT: {item.verdict.status}
                      </span>
                    )}
                  </div>

                  <div className="aegis-glass-subtle space-y-2 p-3.5 text-xs">
                    <p className="font-medium text-[#e8e1dd]">{item.claim.summary}</p>
                    <div className="rounded-lg border border-[rgba(255,232,198,0.12)] bg-[#0b0a09]/90 p-3 font-mono text-[11px]">
                      <div className="mb-1 flex justify-between text-[#9f8e7e]">
                        <span>Span Offset Proof</span>
                        <span className="tabular-nums text-[#f5b971]">
                          [{item.claim.start_offset}..{item.claim.end_offset}]
                        </span>
                      </div>
                      <blockquote className="border-l-2 border-[#f5b971] pl-2.5 text-[#e8e1dd]">
                        &ldquo;{item.claim.quote}&rdquo;
                      </blockquote>
                    </div>
                    <div className="font-mono text-[10px] text-[#9f8e7e]">
                      Source SHA-256: <span className="text-[#d7c3b2]">{item.claim.source_sha256}</span>
                    </div>
                  </div>

                  {item.verdict && (
                    <div className="aegis-glass-subtle space-y-1.5 p-3.5 font-mono text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-[#9f8e7e]">Offset Slice Verified</span>
                        <span className={item.verdict.offset_verified ? "text-[#34d399]" : "text-[#f87171]"}>
                          {item.verdict.offset_verified ? "TRUE (EXACT)" : "FALSE (MISMATCH)"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#9f8e7e]">Source Hash Verified</span>
                        <span className={item.verdict.source_verified ? "text-[#34d399]" : "text-[#f87171]"}>
                          {item.verdict.source_verified ? "TRUE" : "FALSE"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#9f8e7e]">Policy Flags</span>
                        <span className="text-[#fbbf24]">
                          {item.verdict.policy_flags.length > 0
                            ? item.verdict.policy_flags.join(", ")
                            : "NONE"}
                        </span>
                      </div>
                      <div className="pt-1 font-sans text-xs text-[#d7c3b2]">
                        {item.verdict.reasons.length > 0
                          ? item.verdict.reasons.join(" · ")
                          : "Passed deterministic verification checks."}
                      </div>
                    </div>
                  )}

                  {item.receipt && (
                    <div className="aegis-glass-subtle space-y-1 p-3.5 font-mono text-[10px]">
                      <p className="text-[11px] font-semibold text-[#34d399]">
                        Signed Co-Task Handoff Receipt #{item.receipt.ledger_sequence}
                      </p>
                      <p className="text-[#d7c3b2]">
                        {item.receipt.from_agent} -&gt; {item.receipt.to_agent}
                      </p>
                      <p className="break-all text-[#9f8e7e]">receipt_hash: {item.receipt.receipt_hash}</p>
                      <p className="break-all text-[#9f8e7e]">artifact_hash: {item.receipt.artifact_hash}</p>
                    </div>
                  )}
                </div>
              )}

              {item.kind === "candidate" && (
                <div className="aegis-glass-subtle space-y-2.5 p-3.5 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[#9f8e7e]">Task</span>
                    <span className="text-[#f5b971]">{item.taskId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9f8e7e]">Composite Score</span>
                    <span className="tabular-nums font-semibold text-[#34d399]">
                      {item.evaluation.score ?? "REJECTED"} {item.evaluation.score !== null ? "bp" : ""}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-[rgba(255,232,198,0.08)] pt-2">
                    <div className="rounded-lg bg-[#0b0a09]/85 p-2">
                      <span className="text-[10px] text-[#9f8e7e]">Capability Fit</span>
                      <p className="tabular-nums text-[#e8e1dd]">
                        {item.evaluation.components.capability_fit} bp
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#0b0a09]/85 p-2">
                      <span className="text-[10px] text-[#9f8e7e]">Effective Trust</span>
                      <p className="tabular-nums text-[#e8e1dd]">
                        {item.evaluation.components.effective_trust} bp
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#0b0a09]/85 p-2">
                      <span className="text-[10px] text-[#9f8e7e]">Capacity</span>
                      <p className="tabular-nums text-[#e8e1dd]">
                        {item.evaluation.components.available_capacity} bp
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#0b0a09]/85 p-2">
                      <span className="text-[10px] text-[#9f8e7e]">Stake Sufficiency</span>
                      <p className="tabular-nums text-[#e8e1dd]">
                        {item.evaluation.components.stake_sufficiency} bp
                      </p>
                    </div>
                  </div>
                  {item.evaluation.rejection_reasons.length > 0 && (
                    <div className="rounded-lg border border-[#f87171]/45 bg-[#93000a]/30 p-2.5 text-[#fecaca]">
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
                <div className="aegis-glass-subtle space-y-2 p-3.5 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[#9f8e7e]">Actor</span>
                    <span className="text-[#f5b971]">{item.event.actor_id ?? "system"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9f8e7e]">Task</span>
                    <span className="text-[#e8e1dd]">{item.event.task_id ?? "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9f8e7e]">Timestamp</span>
                    <span className="tabular-nums text-[#e8e1dd]">
                      {formatMs(item.event.timestamp)}
                    </span>
                  </div>
                  <div className="border-t border-[rgba(255,232,198,0.08)] pt-2">
                    <span className="text-[#9f8e7e]">Event Hash</span>
                    <p className="mt-0.5 break-all rounded-lg bg-[#0b0a09] p-1.5 text-[10px] text-[#34d399]">
                      {item.event.event_hash}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#9f8e7e]">Previous Hash</span>
                    <p className="mt-0.5 break-all rounded-lg bg-[#0b0a09] p-1.5 text-[10px] text-[#d7c3b2]">
                      {item.event.previous_hash ?? "GENESIS"}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#9f8e7e]">Metadata (Sensitive text redacted)</span>
                    <pre className="mt-1 max-h-56 overflow-auto rounded-lg bg-[#0b0a09] p-2 text-[10px] text-[#e8e1dd]">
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
