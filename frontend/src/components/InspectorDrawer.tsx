"use client";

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
import { describeEventType, describePolicyFlag, describeRejectionReason } from "./HardwarePrimitives";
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

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Details & Verification Drawer"
    >
      <button
        type="button"
        aria-label="Dismiss inspector backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-[#0B0D10]/78"
      />

      <aside
        data-testid="inspector-drawer"
        className="aegis-elevated relative z-10 flex h-full w-full max-w-[500px] flex-col rounded-none border-y-0 border-r-0 border-l-2 border-[#C7A978]/45"
      >
        <header className="flex items-center justify-between border-b border-[#F1EEE8]/10 bg-[#0B0D10] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C7A978]/35 bg-[#15171B] text-[#DFC38F]">
              {item.kind === "agent" && <KeyRound className="h-4 w-4" />}
              {item.kind === "task" && <Scale className="h-4 w-4" />}
              {item.kind === "claim" && <FileCheck2 className="h-4 w-4" />}
              {item.kind === "candidate" && <Fingerprint className="h-4 w-4" />}
              {item.kind === "event" && <Hash className="h-4 w-4" />}
            </div>
            <div>
              <p className="text-xs font-medium text-[#C7A978]">
                {item.kind === "agent" && "Agent Profile & Security Identity"}
                {item.kind === "task" && "Audit Task Specification"}
                {item.kind === "claim" && "Verified Contract Finding & Proof"}
                {item.kind === "candidate" && "Candidate Selection Breakdown"}
                {item.kind === "event" && `Audit Ledger Record #${item.event.sequence_number}`}
              </p>
              <h2 className="font-display text-base font-semibold text-[#F1EEE8]">
                {item.kind === "agent" && item.listing.agent_id}
                {item.kind === "task" && item.task.task_id}
                {item.kind === "claim" && item.claim.claim_id}
                {item.kind === "candidate" && item.evaluation.agent_id}
                {item.kind === "event" && describeEventType(item.event.event_type)}
              </h2>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close inspector drawer"
            onClick={onClose}
            className="rounded-lg border border-[#F1EEE8]/12 bg-[#15171B] p-1.5 text-[#B9B7B0] hover:border-[#C7A978]/50 hover:text-[#F1EEE8]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 divide-y divide-[#F1EEE8]/10 overflow-y-auto px-5 py-4 text-sm">
          {item.kind === "agent" && (
            <>
              <div className="space-y-3 pb-4">
                <div className="flex flex-wrap items-center gap-3">
                  <LifecycleBadge status={item.listing.status} />
                  <PresenceBadge availability={item.listing.availability} />
                  <span className="text-xs text-[#B9B7B0]">
                    Organization: {item.listing.owner_id}
                  </span>
                </div>

                <div className="space-y-2.5 pt-1 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#B9B7B0]">Trust Score</span>
                    <span className="font-mono font-semibold tabular-nums text-[#34D399]">
                      {item.listing.reputation} / 10,000 bp
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#B9B7B0]">Available Security Deposit</span>
                    <span className="font-mono font-semibold tabular-nums text-[#F1EEE8]">
                      {item.listing.available_stake} units
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#B9B7B0]">Active Task Load</span>
                    <span className="font-mono tabular-nums text-[#DFC38F]">
                      {item.listing.workload} / {item.listing.maximum_concurrency} slots
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#B9B7B0]">Last Heartbeat</span>
                    <span className="font-mono text-xs tabular-nums text-[#F1EEE8]">
                      {formatMs(item.listing.last_heartbeat)}
                    </span>
                  </div>
                  {item.trust && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#B9B7B0]">Verified Co-Task Reviews</span>
                      <span className="font-mono text-xs tabular-nums text-[#F1EEE8]">
                        {item.trust.verified_edge_count} verified · {item.trust.rejected_edge_count}{" "}
                        blocked
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {(item.detail || item.leases || item.caps) && (
                <details open className="pt-4">
                  <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-[#C7A978]">
                    Cryptographic Keys, Permissions &amp; Schema Details
                  </summary>
                  <div className="mt-3 space-y-3 font-mono text-xs">
                    {item.detail && (
                      <>
                        <div>
                          <span className="text-[#B9B7B0]">Ed25519 Public Key</span>
                          <p className="mt-1 break-all rounded bg-[#0B0D10] p-2.5 text-[#DFC38F]">
                            {item.detail.public_key_ed25519}
                          </p>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#B9B7B0]">Key Epoch / Last Nonce</span>
                          <span className="tabular-nums text-[#F1EEE8]">
                            epoch #{item.detail.key_epoch} · nonce #{item.detail.last_accepted_nonce}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#B9B7B0]">Collateral (Locked / Total)</span>
                          <span className="tabular-nums text-[#DCA85A]">
                            {item.detail.stake_locked} / {item.detail.stake_total}
                          </span>
                        </div>
                      </>
                    )}

                    {item.leases && (
                      <div className="border-t border-[#F1EEE8]/10 pt-2.5">
                        <p className="font-semibold text-[#B9B7B0]">
                          Granted Permission Leases ({item.leases.length})
                        </p>
                        <ul className="mt-1.5 divide-y divide-[#F1EEE8]/7">
                          {item.leases.map((lease) => {
                            const revoked = lease.revoked_at !== null;
                            return (
                              <li
                                key={lease.lease_id}
                                className="flex items-center justify-between py-1.5"
                              >
                                <span className="text-[#F1EEE8]">{lease.allowed_scope}</span>
                                <span className={revoked ? "text-[#F87171]" : "text-[#34D399]"}>
                                  {revoked
                                    ? "REVOKED"
                                    : `epoch ${lease.key_epoch} · ${shortHash(lease.lease_id)}`}
                                </span>
                              </li>
                            );
                          })}
                          {item.leases.length === 0 && (
                            <li className="py-1.5 text-[#B9B7B0]">No leases recorded.</li>
                          )}
                        </ul>
                      </div>
                    )}

                    {item.caps && item.caps.length > 0 && (
                      <div className="border-t border-[#F1EEE8]/10 pt-2.5">
                        <p className="font-semibold text-[#B9B7B0]">
                          Schema Digests ({item.caps.length})
                        </p>
                        <ul className="mt-1.5 divide-y divide-[#F1EEE8]/7">
                          {item.caps.map((c) => (
                            <li key={c.capability_id} className="py-2">
                              <div className="font-semibold text-[#C7A978]">
                                {c.capability_name}
                              </div>
                              <div className="mt-0.5 break-all text-[#B9B7B0]">
                                in: {c.input_schema_hash}
                              </div>
                              <div className="break-all text-[#B9B7B0]">
                                out: {c.output_schema_hash}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </details>
              )}
            </>
          )}

          {item.kind === "task" && (
            <div className="space-y-3 pb-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <TaskStatusBadge status={item.task.status} />
                <span className="font-mono text-xs text-[#B9B7B0]">{item.task.task_type}</span>
              </div>
              <p className="text-sm font-semibold text-[#F1EEE8]">{item.task.title}</p>
              <p className="text-sm text-[#B9B7B0]">{item.task.description}</p>
              <div className="border-t border-[#F1EEE8]/10 pt-2.5 font-mono text-xs">
                <span className="text-[#B9B7B0]">Immutable Specification Hash</span>
                <p className="mt-1 break-all rounded bg-[#0B0D10] p-2.5 text-[#DFC38F]">
                  {item.task.specification_hash}
                </p>
              </div>
              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#B9B7B0]">Min Trust / Min Collateral</span>
                <span className="tabular-nums text-[#F1EEE8]">
                  {item.task.minimum_reputation} bp / {item.task.minimum_stake}
                </span>
              </div>
              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#B9B7B0]">Bid Deadline</span>
                <span className="tabular-nums text-[#F1EEE8]">
                  {formatMs(item.task.bid_deadline)}
                </span>
              </div>
            </div>
          )}

          {item.kind === "claim" && (
            <>
              <div className="space-y-3 pb-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#DFC38F]">
                    {item.claim.category}
                  </span>
                  {item.verdict && (
                    <span
                      className={`font-mono text-xs font-semibold ${
                        item.verdict.status === "PASS"
                          ? "text-[#34D399]"
                          : item.verdict.status === "CHALLENGED"
                            ? "text-[#DCA85A]"
                            : "text-[#F87171]"
                      }`}
                    >
                      VERDICT: {item.verdict.status}
                    </span>
                  )}
                </div>

                <p className="font-medium text-[#F1EEE8]">{item.claim.summary}</p>
                <div className="rounded bg-[#0B0D10] p-3 font-mono text-xs">
                  <div className="mb-1.5 flex justify-between text-[#B9B7B0]">
                    <span>Source Span Offset Proof</span>
                    <span className="tabular-nums text-[#DFC38F]">
                      [{item.claim.start_offset}..{item.claim.end_offset}]
                    </span>
                  </div>
                  <blockquote className="border-l-2 border-[#C7A978] pl-3 text-[#F1EEE8]">
                    &ldquo;{item.claim.quote}&rdquo;
                  </blockquote>
                </div>
                <div className="break-all font-mono text-xs text-[#B9B7B0]">
                  Source SHA-256:{" "}
                  <span className="text-[#F1EEE8]">{item.claim.source_sha256}</span>
                </div>
              </div>

              {item.verdict && (
                <div className="space-y-2 py-4 font-mono text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#B9B7B0]">Offset Slice Verified</span>
                    <span
                      className={item.verdict.offset_verified ? "text-[#34D399]" : "text-[#F87171]"}
                    >
                      {item.verdict.offset_verified ? "TRUE (EXACT)" : "FALSE (MISMATCH)"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#B9B7B0]">Source Hash Verified</span>
                    <span
                      className={item.verdict.source_verified ? "text-[#34D399]" : "text-[#F87171]"}
                    >
                      {item.verdict.source_verified ? "TRUE" : "FALSE"}
                    </span>
                  </div>
                  <div className="space-y-1 pt-1">
                    <span className="text-[#B9B7B0]">Policy Risk Assessment</span>
                    <p className="font-sans text-sm text-[#F1EEE8]">
                      {item.verdict.policy_flags.length > 0
                        ? item.verdict.policy_flags.map(describePolicyFlag).join(" · ")
                        : "No elevated policy risks flagged."}
                    </p>
                  </div>
                  <div className="font-sans text-sm text-[#B9B7B0]">
                    {item.verdict.reasons.length > 0
                      ? item.verdict.reasons.join(" · ")
                      : "Passed deterministic verification checks."}
                  </div>
                </div>
              )}

              {item.receipt && (
                <div className="space-y-1.5 pt-4 font-mono text-xs">
                  <p className="font-semibold text-[#34D399]">
                    Signed Co-Task Handoff Receipt #{item.receipt.ledger_sequence}
                  </p>
                  <p className="text-[#F1EEE8]">
                    {item.receipt.from_agent} -&gt; {item.receipt.to_agent}
                  </p>
                  <p className="break-all text-[#B9B7B0]">
                    receipt_hash: {item.receipt.receipt_hash}
                  </p>
                  <p className="break-all text-[#B9B7B0]">
                    artifact_hash: {item.receipt.artifact_hash}
                  </p>
                </div>
              )}
            </>
          )}

          {item.kind === "candidate" && (
            <div className="space-y-3 pb-4 font-mono text-xs">
              <div className="flex justify-between">
                <span className="text-[#B9B7B0]">Audit Task</span>
                <span className="text-[#DFC38F]">{item.taskId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#B9B7B0]">Selection Composite Score</span>
                <span className="tabular-nums font-semibold text-[#34D399]">
                  {item.evaluation.score ?? "EXCLUDED"}{" "}
                  {item.evaluation.score !== null ? "bp" : ""}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-[#F1EEE8]/10 pt-3">
                <div>
                  <span className="text-[#B9B7B0]">Capability Match</span>
                  <p className="mt-0.5 tabular-nums text-sm text-[#F1EEE8]">
                    {item.evaluation.components.capability_fit} bp
                  </p>
                </div>
                <div>
                  <span className="text-[#B9B7B0]">Trust Score</span>
                  <p className="mt-0.5 tabular-nums text-sm text-[#F1EEE8]">
                    {item.evaluation.components.effective_trust} bp
                  </p>
                </div>
                <div>
                  <span className="text-[#B9B7B0]">Available Capacity</span>
                  <p className="mt-0.5 tabular-nums text-sm text-[#F1EEE8]">
                    {item.evaluation.components.available_capacity} bp
                  </p>
                </div>
                <div>
                  <span className="text-[#B9B7B0]">Collateral Sufficiency</span>
                  <p className="mt-0.5 tabular-nums text-sm text-[#F1EEE8]">
                    {item.evaluation.components.stake_sufficiency} bp
                  </p>
                </div>
              </div>
              {item.evaluation.rejection_reasons.length > 0 && (
                <div className="border-t border-[#F1EEE8]/10 pt-3 font-sans text-sm text-[#F87171]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="h-4 w-4" />
                    Why excluded from selection
                  </div>
                  <ul className="mt-1.5 space-y-1 text-xs">
                    {item.evaluation.rejection_reasons.map((r) => (
                      <li key={r}>
                        {describeRejectionReason(r)}{" "}
                        <span className="font-mono text-[#B9B7B0]">({r})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {item.kind === "event" && (
            <div className="space-y-2.5 pb-4 font-mono text-xs">
              <div className="flex justify-between">
                <span className="text-[#B9B7B0]">Event Code</span>
                <span className="text-[#F1EEE8]">{item.event.event_type}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#B9B7B0]">Actor</span>
                <span className="text-[#DFC38F]">{item.event.actor_id ?? "system"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#B9B7B0]">Task</span>
                <span className="text-[#F1EEE8]">{item.event.task_id ?? "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#B9B7B0]">Timestamp</span>
                <span className="tabular-nums text-[#F1EEE8]">
                  {formatMs(item.event.timestamp)}
                </span>
              </div>
              <div className="border-t border-[#F1EEE8]/10 pt-2.5">
                <span className="text-[#B9B7B0]">Record Hash</span>
                <p className="mt-1 break-all rounded bg-[#0B0D10] p-2.5 text-[#34D399]">
                  {item.event.event_hash}
                </p>
              </div>
              <div>
                <span className="text-[#B9B7B0]">Previous Hash</span>
                <p className="mt-1 break-all rounded bg-[#0B0D10] p-2.5 text-[#B9B7B0]">
                  {item.event.previous_hash ?? "GENESIS"}
                </p>
              </div>
              <div>
                <span className="text-[#B9B7B0]">Verified Payload Metadata</span>
                <pre className="mt-1 max-h-60 overflow-auto rounded bg-[#0B0D10] p-2.5 text-xs text-[#F1EEE8]">
                  {JSON.stringify(item.event.metadata, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
