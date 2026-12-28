"use client";

import type { ReactNode } from "react";

export function ChassisCorners() {
  const bracketCls = "pointer-events-none absolute z-20 h-5 w-5";
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} left-0 top-0`}>
        <path d="M2 22V4a2 2 0 0 1 2-2h18" stroke="#DFC38F" strokeWidth="2.4" fill="none" />
        <circle cx="6.5" cy="6.5" r="1.6" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} right-0 top-0`}>
        <path d="M2 2h18a2 2 0 0 1 2 2v18" stroke="#DFC38F" strokeWidth="2.4" fill="none" />
        <circle cx="17.5" cy="6.5" r="1.6" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} bottom-0 left-0`}>
        <path d="M2 2v18a2 2 0 0 0 2 2h18" stroke="#DFC38F" strokeWidth="2.4" fill="none" />
        <circle cx="6.5" cy="17.5" r="1.6" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} bottom-0 right-0`}>
        <path d="M2 22h18a2 2 0 0 0 2-2V2" stroke="#DFC38F" strokeWidth="2.4" fill="none" />
        <circle cx="17.5" cy="17.5" r="1.6" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
    </>
  );
}

/**
 * Single substantial surface panel for logical workspace sections.
 * Content sits directly inside with whitespace and hairline dividers instead of nested cards.
 */
export function HardwareBayPanel({
  title,
  subtitle,
  icon,
  headerAction,
  children,
  className = "",
  bodyClassName = "",
  testId,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={`aegis-bay flex flex-col overflow-hidden p-5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1EEE8]/8 pb-3.5">
        <div className="min-w-0">
          <h2 className="font-display flex items-center gap-2 text-base font-semibold tracking-tight text-[#F1EEE8]">
            {icon}
            <span className="truncate">{title}</span>
          </h2>
          {subtitle && <p className="mt-0.5 text-sm text-[#B9B7B0]">{subtitle}</p>}
        </div>
        {headerAction && <div className="flex flex-wrap items-center gap-2.5">{headerAction}</div>}
      </div>

      <div className={`mt-4 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export interface KpiMetricSlot {
  label: string;
  value: string;
  hint: string;
  icon?: ReactNode;
  tone?: "healthy" | "warning" | "danger" | "gold" | "neutral";
}

/**
 * Unified recessed instrument strip replacing separate box-inside-box KPI cards.
 * Uses hairline vertical dividers inside one physical obsidian console cutout.
 */
export function HardwareKpiStrip({
  items,
  className = "",
}: {
  items: KpiMetricSlot[];
  className?: string;
}) {
  return (
    <div
      className={`aegis-recessed-strip grid grid-cols-1 divide-y divide-[#F1EEE8]/8 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4 ${className}`}
    >
      {items.map((item) => {
        const tone = item.tone ?? "neutral";
        const barCls =
          tone === "healthy"
            ? "bg-[#34D399]"
            : tone === "warning"
              ? "bg-[#DCA85A]"
              : tone === "danger"
                ? "bg-[#F87171]"
                : tone === "gold"
                  ? "bg-[#DFC38F]"
                  : "bg-[#C7A978]";
        const valCls =
          tone === "healthy"
            ? "text-[#34D399]"
            : tone === "warning"
              ? "text-[#DCA85A]"
              : tone === "danger"
                ? "text-[#F87171]"
                : tone === "gold"
                  ? "text-[#DFC38F]"
                  : "text-[#F1EEE8]";

        return (
          <div key={item.label} className="flex flex-col justify-between px-5 py-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-4 rounded-full ${barCls}`} />
                <span className="text-xs font-medium text-[#B9B7B0]">{item.label}</span>
              </div>
              {item.icon}
            </div>
            <p className={`mt-2 text-xl font-semibold tracking-tight tabular-nums ${valCls}`}>
              {item.value}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#B9B7B0]">{item.hint}</p>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Unified raised-from-recess dimensional chart housing derived from Blender 05_ChartBay_3D.
 * Zero nested card box around header; clean protruding Y ticks & 3-tier lower plinth.
 */
export function DimensionalChartStage({
  title,
  subtitle,
  unitLabel,
  legend,
  headerRight,
  emptyMessage,
  children,
}: {
  title: string;
  subtitle?: string;
  unitLabel?: string;
  legend?: { label: string; color: string }[];
  headerRight?: ReactNode;
  emptyMessage?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="aegis-chart-stage flex flex-col justify-between overflow-hidden p-5">
      {/* Integrated Top Datum Header (No boxed sub-card!) */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#F1EEE8]/8 pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-base font-semibold text-[#F1EEE8]">{title}</h3>
            {unitLabel && (
              <span className="font-mono text-xs text-[#C7A978]">· {unitLabel}</span>
            )}
          </div>
          {subtitle && <p className="mt-0.5 text-sm text-[#B9B7B0]">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {legend && legend.length > 0 && (
            <div className="flex flex-wrap items-center gap-3.5 text-xs text-[#F1EEE8]">
              {legend.map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </span>
              ))}
            </div>
          )}
          {headerRight}
        </div>
      </div>

      {/* Sculpted Gantry Interior: Left Graduated Tick Rail + Live Data Plot */}
      <div className="mt-4 flex min-w-0 flex-1 items-stretch gap-3">
        <div
          aria-hidden="true"
          className="hidden w-2 shrink-0 flex-col justify-between border-r border-[#C7A978]/45 py-4 sm:flex"
        >
          {[0, 1, 2, 3, 4].map((tick) => (
            <span key={tick} className="ml-auto h-[1.5px] w-2 bg-[#C7A978]/80" />
          ))}
        </div>

        <div className="min-w-0 flex-1">
          {emptyMessage ? (
            <div className="flex h-[240px] items-center justify-center text-center text-sm text-[#B9B7B0]">
              {emptyMessage}
            </div>
          ) : (
            <div className="h-[244px] w-full min-w-[240px]">{children}</div>
          )}
        </div>
      </div>

      {/* Protruding Stepped Bronze & Gold Datum Plinth (Blender 05_ChartBay_3D Silhouette) */}
      <div aria-hidden="true" className="mt-3 space-y-1">
        <div className="mx-2 h-1 bg-gradient-to-r from-transparent via-[#7A623F]/45 to-transparent" />
        <div className="flex h-1.5 items-center justify-around rounded-sm bg-gradient-to-r from-[#5E4A2F] via-[#C7A978] to-[#5E4A2F] shadow-[0_6px_14px_rgba(0,0,0,0.85)]">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span key={idx} className="h-2 w-2.5 rounded-[1px] bg-[#DFC38F]/85" />
          ))}
        </div>
      </div>
    </div>
  );
}

const REJECTION_HUMAN_MAP: Record<string, string> = {
  MISSING_CAPABILITY: "Missing required task capability",
  MISSING_SCOPE: "Missing required authorization scope",
  SCHEMA_MISMATCH: "Capability data format mismatch",
  BELOW_REPUTATION_FLOOR: "Trust score below task minimum",
  BELOW_TRUST_FLOOR: "Trust score below task minimum",
  INSUFFICIENT_STAKE: "Available security deposit too low",
  AGENT_OFFLINE: "Agent currently offline",
  AGENT_BUSY: "Agent at active task capacity",
  CONCURRENCY_LIMIT: "Maximum concurrent tasks reached",
  AGENT_REVOKED: "Agent permanently revoked",
  AGENT_QUARANTINED: "Agent temporarily quarantined",
  LEASE_EXPIRED: "Authorization lease expired",
  EPOCH_MISMATCH: "Security key rotation mismatch",
  BID_EXPIRED: "Submitted bid expired",
  TASK_EXPIRED: "Task submission window closed",
  INVALID_BID: "No qualifying active bid on file",
  OWNER_CONFLICT: "Same operator organization conflict",
};

export function describeRejectionReason(code: string): string {
  return REJECTION_HUMAN_MAP[code] ?? code.replaceAll("_", " ").toLowerCase();
}

const POLICY_FLAG_HUMAN_MAP: Record<string, string> = {
  MISSING_CURE_PERIOD: "Missing Cure Period (immediate termination risk)",
  UNCAPPED_LIABILITY: "Uncapped Liability (unlimited financial exposure)",
  UNILATERAL_IP_ASSIGNMENT: "Unilateral IP Assignment (broad rights transfer)",
};

export function describePolicyFlag(code: string): string {
  return POLICY_FLAG_HUMAN_MAP[code] ?? code.replaceAll("_", " ");
}

export function describeEventType(eventType: string): string {
  const map: Record<string, string> = {
    AUTH_ACCEPTED: "Agent identity signature verified",
    ACTION_ACCEPTED: "Authorized action verified",
    AGENT_HEARTBEAT: "Agent heartbeat confirmed",
    AGENT_OFFLINE: "Agent offline (heartbeat elapsed)",
    AGENT_REGISTERED: "Agent registered in directory",
    CAPABILITY_REGISTERED: "Agent capability verified",
    LEASE_ISSUED: "Access permission lease granted",
    LEASE_GRANTED: "Access permission lease granted",
    LEASE_REVOKED: "Access permission lease revoked",
    OWNER_ENROLLED: "Agent organization registered",
    OPERATOR_ENROLLED: "Security operator enrolled",
    STAKE_RESERVED: "Security deposit locked for task",
    CAPACITY_RESERVED: "Agent task slot reserved",
    RESERVATION_RELEASED: "Task deposit & slot released",
    BID_CANCELLED: "Submitted bid cancelled",
    TASK_CREATED: "Contract audit draft created",
    TASK_PUBLISHED: "Contract audit opened for bids",
    TASK_ASSIGNED: "Audit task assigned to agent",
    TASK_EXPIRED: "Task submission deadline elapsed",
    BID_SUBMITTED: "Agent bid submitted",
    BIDDING_STARTED: "Agent selection bidding started",
    DISCOVERY_STARTED: "Automated agent ranking started",
    CANDIDATE_EVALUATED: "Candidate evaluated for selection",
    CANDIDATE_REJECTED: "Candidate excluded during ranking",
    AGENT_SELECTED: "Selected lead agent assigned",
    DISCOVERY_COMPLETED: "Selection results recorded",
    AUDIT_TEAM_DISCOVERED: "Audit team roles resolved",
    EXECUTION_STARTED: "Contract audit started",
    CLAIM_SET_RECORDED: "Contract clauses extracted",
    VERDICT_SET_RECORDED: "Clauses checked against contract text",
    CONTRADICTION_RETRY_TRIGGERED: "Verification mismatch triggered single retry",
    BACKUP_AGENT_ESCALATED: "Promoted backup agent after primary retry",
    RECEIPT_MINTED: "Agent handoff receipt recorded",
    EXECUTION_COMPLETED: "Contract audit finished",
    EXECUTION_FAILED: "Contract audit halted safely",
    REVIEW_RECORDED: "Peer feedback recorded",
    TRUST_RECOMPUTED: "Agent trust scores recalculated",
    STAKE_LOCKED: "Security deposit locked for task",
    STAKE_RELEASED: "Security deposit released",
    STAKE_SLASHED: "Penalty deducted from collateral",
    VERIFIED_WORK_DEFECT: "Verified work quality warning logged",
    AGENT_PROBATED: "Agent placed on probation",
    AGENT_QUARANTINED: "Agent placed in quarantine",
    AGENT_KILLED: "Agent revoked by security controls",
    NETWORK_FROZEN: "Network writes paused by operator",
    NETWORK_UNFROZEN: "Network writes resumed by operator",
    HEARTBEAT_RECEIVED: "Agent heartbeat confirmed",
  };
  return map[eventType] ?? eventType.replaceAll("_", " ").toLowerCase();
}
