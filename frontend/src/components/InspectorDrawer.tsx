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
            className="fixed inset-0 bg-[#0B0D10]/75 backdrop-blur-xs"
          />

          <motion.aside
            data-testid="inspector-drawer"
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="aegis-elevated relative z-10 flex h-full w-full max-w-[480px] flex-col rounded-none border-y-0 border-r-0 border-l border-[#C7A978]/35"
          >
            <header className="flex items-center justify-between border-b border-[#C7A978]/20 bg-[#0B0D10]/90 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C7A978]/40 bg-[#C7A978]/12 text-[#C7A978]">
                  {item.kind === "agent" && <KeyRound className="h-4 w-4" />}
                  {item.kind === "task" && <Scale className="h-4 w-4" />}
                  {item.kind === "claim" && <FileCheck2 className="h-4 w-4" />}
                  {item.kind === "candidate" && <Fingerprint className="h-4 w-4" />}
                  {item.kind === "event" && <Hash className="h-4 w-4" />}
                </div>
                <div>
                  <p className="font-mono text-xs uppercase tracking-wider text-[#C7A978]">
                    Forensic Inspector · {item.kind}
                  </p>
                  <h2 className="font-display text-base font-semibold text-[#EEF2F6]">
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
                className="rounded-lg border border-[#C7A978]/30 bg-[#171B20] p-1.5 text-[#9AA4B2] transition hover:border-[#E4C491] hover:text-[#EEF2F6]"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
              {item.kind === "agent" && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <LifecycleBadge status={item.listing.status} />
                    <PresenceBadge availability={item.listing.availability} />
                    <span className="rounded border border-[#EEF2F6]/12 bg-[#0B0D10] px-2.5 py-0.5 font-mono text-xs text-[#9AA4B2]">
                      owner: {item.listing.owner_id}
                    </span>
                  </div>

                  <div className="aegis-well space-y-2 p-4 font-mono text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9AA4B2]">Last Heartbeat</span>
                      <span className="tabular-nums text-[#EEF2F6]">
                        {formatMs(item.listing.last_heartbeat)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9AA4B2]">Concurrency</span>
                      <span className="tabular-nums text-[#E4C491]">
                        {item.listing.workload} / {item.listing.maximum_concurrency} active
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9AA4B2]">Reputation</span>
                      <span className="tabular-nums text-[#34D399]">
                        {item.listing.reputation} bp
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#9AA4B2]">Available Stake</span>
                      <span className="tabular-nums text-[#EEF2F6]">
                        {item.listing.available_stake}
                      </span>
                    </div>
                    {item.detail && (
                      <>
                        <div className="border-t border-[#EEF2F6]/10 pt-2">
                          <span className="text-[#9AA4B2]">Ed25519 Public Key</span>
                          <p className="mt-1 break-all rounded bg-[#171B20] p-2 text-xs text-[#E4C491]">
                            {item.detail.public_key_ed25519}
                          </p>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#9AA4B2]">Key Epoch / Last Nonce</span>
                          <span className="tabular-nums text-[#EEF2F6]">
                            epoch #{item.detail.key_epoch} · nonce #{item.detail.last_accepted_nonce}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#9AA4B2]">Locked / Total Stake</span>
                          <span className="tabular-nums text-[#F59E0B]">
                            {item.detail.stake_locked} / {item.detail.stake_total}
                          </span>
                        </div>
                      </>
                    )}
                    {item.trust && (
                      <div className="flex justify-between gap-2">
                        <span className="text-[#9AA4B2]">EigenTrust Edges</span>
                        <span className="tabular-nums text-[#EEF2F6]">
                          {item.trust.verified_edge_count} verified · {item.trust.rejected_edge_count}{" "}
                          rejected
                        </span>
                      </div>
                    )}
                  </div>

                  {item.leases && (
                    <div className="aegis-well p-4">
                      <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
                        Capability Leases ({item.leases.length})
                      </h3>
                      <ul className="mt-2 space-y-1.5 font-mono text-xs">
                        {item.leases.map((lease) => {
                          const revoked = lease.revoked_at !== null;
                          return (
                            <li
                              key={lease.lease_id}
                              className="flex items-center justify-between rounded border border-[#EEF2F6]/10 bg-[#171B20] px-2.5 py-1.5"
                            >
                              <span className="text-[#EEF2F6]">{lease.allowed_scope}</span>
                              <span className={revoked ? "text-[#EF4444]" : "text-[#34D399]"}>
                                {revoked ? "REVOKED" : `epoch ${lease.key_epoch} · ${shortHash(lease.lease_id)}`}
                              </span>
                            </li>
                          );
                        })}
                        {item.leases.length === 0 && (
                          <li className="text-[#9AA4B2]">No capability leases recorded.</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {item.caps && (
                    <div className="aegis-well p-4">
                      <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
                        Schema Bindings ({item.caps.length})
                      </h3>
                      <ul className="mt-2 space-y-1.5 font-mono text-xs">
                        {item.caps.map((c) => (
                          <li
                            key={c.capability_id}
                            className="rounded border border-[#EEF2F6]/10 bg-[#171B20] p-2.5"
                          >
                            <div className="font-semibold text-[#C7A978]">{c.capability_name}</div>
                            <div className="mt-0.5 break-all text-[#9AA4B2]">in: {c.input_schema_hash}</div>
                            <div className="break-all text-[#9AA4B2]">out: {c.output_schema_hash}</div>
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
                    <span className="rounded border border-[#EEF2F6]/12 bg-[#0B0D10] px-2.5 py-0.5 font-mono text-xs text-[#9AA4B2]">
                      {item.task.task_type}
                    </span>
                  </div>
                  <div className="aegis-well space-y-2 p-4">
                    <p className="text-sm font-semibold text-[#EEF2F6]">{item.task.title}</p>
                    <p className="text-sm text-[#9AA4B2]">{item.task.description}</p>
                    <div className="border-t border-[#EEF2F6]/10 pt-2 font-mono text-xs">
                      <span className="text-[#9AA4B2]">Specification Hash</span>
                      <p className="mt-1 break-all rounded bg-[#171B20] p-2 text-[#E4C491]">
                        {item.task.specification_hash}
                      </p>
                    </div>
                    <div className="flex justify-between font-mono text-xs">
                      <span className="text-[#9AA4B2]">Min Reputation / Min Stake</span>
                      <span className="tabular-nums text-[#EEF2F6]">
                        {item.task.minimum_reputation} bp / {item.task.minimum_stake}
                      </span>
                    </div>
                    <div className="flex justify-between font-mono text-xs">
                      <span className="text-[#9AA4B2]">Bid Deadline</span>
                      <span className="tabular-nums text-[#EEF2F6]">
                        {formatMs(item.task.bid_deadline)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {item.kind === "claim" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#C7A978]/45 bg-[#C7A978]/12 px-2.5 py-0.5 font-mono text-xs text-[#E4C491]">
                      {item.claim.category}
                    </span>
                    {item.verdict && (
                      <span
                        className={`rounded border px-2.5 py-0.5 font-mono text-xs font-semibold ${
                          item.verdict.status === "PASS"
                            ? "border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]"
                            : item.verdict.status === "CHALLENGED"
                              ? "border-[#F59E0B]/50 bg-[#F59E0B]/10 text-[#F59E0B]"
                              : "border-[#EF4444]/50 bg-[#93000A]/40 text-[#FFB4AB]"
                        }`}
                      >
                        VERDICT: {item.verdict.status}
                      </span>
                    )}
                  </div>

                  <div className="aegis-well space-y-2.5 p-4 text-sm">
                    <p className="font-medium text-[#EEF2F6]">{item.claim.summary}</p>
                    <div className="rounded border border-[#C7A978]/25 bg-[#171B20] p-3 font-mono text-xs">
                      <div className="mb-1 flex justify-between text-[#9AA4B2]">
                        <span>Span Offset Proof</span>
                        <span className="tabular-nums text-[#E4C491]">
                          [{item.claim.start_offset}..{item.claim.end_offset}]
                        </span>
                      </div>
                      <blockquote className="border-l-2 border-[#C7A978] pl-3 text-[#EEF2F6]">
                        &ldquo;{item.claim.quote}&rdquo;
                      </blockquote>
                    </div>
                    <div className="break-all font-mono text-xs text-[#9AA4B2]">
                      Source SHA-256: <span className="text-[#EEF2F6]">{item.claim.source_sha256}</span>
                    </div>
                  </div>

                  {item.verdict && (
                    <div className="aegis-well space-y-2 p-4 font-mono text-xs">
                      <div className="flex justify-between">
                        <span className="text-[#9AA4B2]">Offset Slice Verified</span>
                        <span className={item.verdict.offset_verified ? "text-[#34D399]" : "text-[#EF4444]"}>
                          {item.verdict.offset_verified ? "TRUE (EXACT)" : "FALSE (MISMATCH)"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#9AA4B2]">Source Hash Verified</span>
                        <span className={item.verdict.source_verified ? "text-[#34D399]" : "text-[#EF4444]"}>
                          {item.verdict.source_verified ? "TRUE" : "FALSE"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#9AA4B2]">Policy Flags</span>
                        <span className="text-right text-[#F59E0B]">
                          {item.verdict.policy_flags.length > 0
                            ? item.verdict.policy_flags.join(", ")
                            : "NONE"}
                        </span>
                      </div>
                      <div className="pt-1 font-sans text-sm text-[#9AA4B2]">
                        {item.verdict.reasons.length > 0
                          ? item.verdict.reasons.join(" · ")
                          : "Passed deterministic verification checks."}
                      </div>
                    </div>
                  )}

                  {item.receipt && (
                    <div className="aegis-well space-y-1.5 p-4 font-mono text-xs">
                      <p className="font-semibold text-[#34D399]">
                        Signed Co-Task Handoff Receipt #{item.receipt.ledger_sequence}
                      </p>
                      <p className="text-[#EEF2F6]">
                        {item.receipt.from_agent} -&gt; {item.receipt.to_agent}
                      </p>
                      <p className="break-all text-[#9AA4B2]">receipt_hash: {item.receipt.receipt_hash}</p>
                      <p className="break-all text-[#9AA4B2]">artifact_hash: {item.receipt.artifact_hash}</p>
                    </div>
                  )}
                </div>
              )}

              {item.kind === "candidate" && (
                <div className="aegis-well space-y-3 p-4 font-mono text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#9AA4B2]">Task</span>
                    <span className="text-[#E4C491]">{item.taskId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9AA4B2]">Composite Score</span>
                    <span className="tabular-nums font-semibold text-[#34D399]">
                      {item.evaluation.score ?? "REJECTED"} {item.evaluation.score !== null ? "bp" : ""}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-[#EEF2F6]/10 pt-2">
                    <div className="rounded bg-[#171B20] p-2.5">
                      <span className="text-[#9AA4B2]">Capability Fit</span>
                      <p className="mt-0.5 tabular-nums text-sm text-[#EEF2F6]">
                        {item.evaluation.components.capability_fit} bp
                      </p>
                    </div>
                    <div className="rounded bg-[#171B20] p-2.5">
                      <span className="text-[#9AA4B2]">Effective Trust</span>
                      <p className="mt-0.5 tabular-nums text-sm text-[#EEF2F6]">
                        {item.evaluation.components.effective_trust} bp
                      </p>
                    </div>
                    <div className="rounded bg-[#171B20] p-2.5">
                      <span className="text-[#9AA4B2]">Capacity</span>
                      <p className="mt-0.5 tabular-nums text-sm text-[#EEF2F6]">
                        {item.evaluation.components.available_capacity} bp
                      </p>
                    </div>
                    <div className="rounded bg-[#171B20] p-2.5">
                      <span className="text-[#9AA4B2]">Stake Sufficiency</span>
                      <p className="mt-0.5 tabular-nums text-sm text-[#EEF2F6]">
                        {item.evaluation.components.stake_sufficiency} bp
                      </p>
                    </div>
                  </div>
                  {item.evaluation.rejection_reasons.length > 0 && (
                    <div className="rounded border border-[#EF4444]/45 bg-[#93000A]/30 p-3 text-[#FFB4AB]">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <ShieldAlert className="h-4 w-4" />
                        Rejection Reasons
                      </div>
                      <ul className="mt-1.5 list-disc pl-4">
                        {item.evaluation.rejection_reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {item.kind === "event" && (
                <div className="aegis-well space-y-2.5 p-4 font-mono text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#9AA4B2]">Actor</span>
                    <span className="text-[#E4C491]">{item.event.actor_id ?? "system"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9AA4B2]">Task</span>
                    <span className="text-[#EEF2F6]">{item.event.task_id ?? "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9AA4B2]">Timestamp</span>
                    <span className="tabular-nums text-[#EEF2F6]">
                      {formatMs(item.event.timestamp)}
                    </span>
                  </div>
                  <div className="border-t border-[#EEF2F6]/10 pt-2">
                    <span className="text-[#9AA4B2]">Event Hash</span>
                    <p className="mt-1 break-all rounded bg-[#171B20] p-2 text-[#34D399]">
                      {item.event.event_hash}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#9AA4B2]">Previous Hash</span>
                    <p className="mt-1 break-all rounded bg-[#171B20] p-2 text-[#9AA4B2]">
                      {item.event.previous_hash ?? "GENESIS"}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#9AA4B2]">Metadata (Sensitive text redacted)</span>
                    <pre className="mt-1 max-h-60 overflow-auto rounded bg-[#171B20] p-2.5 text-xs text-[#EEF2F6]">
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
