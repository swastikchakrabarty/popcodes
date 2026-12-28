"use client";

import type { ReactNode } from "react";

export function ChassisCorners() {
  const bracketCls = "pointer-events-none absolute z-20 h-5 w-5";
  return (
    <>
      {/* Top-Left Machined L-Bracket + Recessed Pin */}
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} left-0 top-0`}>
        <path d="M2 22V4a2 2 0 0 1 2-2h18" stroke="#DFC38F" strokeWidth="2.5" fill="none" />
        <circle cx="6.5" cy="6.5" r="1.7" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
      {/* Top-Right Machined L-Bracket + Recessed Pin */}
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} right-0 top-0`}>
        <path d="M2 2h18a2 2 0 0 1 2 2v18" stroke="#DFC38F" strokeWidth="2.5" fill="none" />
        <circle cx="17.5" cy="6.5" r="1.7" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
      {/* Bottom-Left Machined L-Bracket + Recessed Pin */}
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} bottom-0 left-0`}>
        <path d="M2 2v18a2 2 0 0 0 2 2h18" stroke="#DFC38F" strokeWidth="2.5" fill="none" />
        <circle cx="6.5" cy="17.5" r="1.7" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
      {/* Bottom-Right Machined L-Bracket + Recessed Pin */}
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`${bracketCls} bottom-0 right-0`}>
        <path d="M2 22h18a2 2 0 0 0 2-2V2" stroke="#DFC38F" strokeWidth="2.5" fill="none" />
        <circle cx="17.5" cy="17.5" r="1.7" fill="#7A623F" stroke="#0B0D10" strokeWidth="0.7" />
      </svg>
    </>
  );
}

export function HardwareBayPanel({
  title,
  subtitle,
  icon,
  headerAction,
  children,
  className = "",
  wellClassName = "",
  testId,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
  wellClassName?: string;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={`aegis-bay flex flex-col overflow-hidden p-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#C7A978]/18 pb-3">
        <div className="min-w-0">
          <h2 className="font-display flex items-center gap-2 text-base font-semibold tracking-tight text-[#EEF2F6]">
            {icon}
            <span className="truncate">{title}</span>
          </h2>
          {subtitle && <p className="mt-0.5 text-sm text-[#A1ABBC]">{subtitle}</p>}
        </div>
        {headerAction && <div className="flex flex-wrap items-center gap-2">{headerAction}</div>}
      </div>

      <div className={`mt-3.5 ${wellClassName}`}>{children}</div>
    </section>
  );
}

export function HardwareKpiPocket({
  label,
  value,
  hint,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  hint: string;
  icon?: ReactNode;
  tone?: "healthy" | "warning" | "danger" | "gold" | "neutral";
}) {
  const toneBar =
    tone === "healthy"
      ? "bg-[#34D399]"
      : tone === "warning"
        ? "bg-[#F59E0B]"
        : tone === "danger"
          ? "bg-[#EF4444]"
          : tone === "gold"
            ? "bg-[#DFC38F]"
            : "bg-[#C7A978]";

  const valueColor =
    tone === "healthy"
      ? "text-[#34D399]"
      : tone === "warning"
        ? "text-[#F59E0B]"
        : tone === "danger"
          ? "text-[#FFB4AB]"
          : tone === "gold"
            ? "text-[#DFC38F]"
            : "text-[#EEF2F6]";

  return (
    <div className="aegis-bay flex flex-col justify-between p-3.5">
      <div className="aegis-well flex flex-1 flex-col justify-between p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`h-1.5 w-6 rounded-full ${toneBar}`} />
            <span className="text-xs font-medium text-[#A1ABBC]">{label}</span>
          </div>
          {icon}
        </div>
        <p className={`mt-2.5 text-xl font-semibold tracking-tight tabular-nums ${valueColor}`}>
          {value}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#A1ABBC]">{hint}</p>
      </div>
      {/* Stepped machined bronze sill mirroring Blender KPI_Bay_Lower_Sill */}
      <div className="mx-1 mt-1.5 h-1 rounded-b bg-gradient-to-r from-[#59472C] via-[#9B7D4F] to-[#59472C] opacity-75" />
    </div>
  );
}

/**
 * DimensionalChartStage translates the Blender 05_ChartBay_3D stepped chassis geometry
 * (cantilevered wing rails, Y graduation ticks, overhead smoked-glass visor, and 3-tier
 * stepped bronze/graphite plinths emerging outward) around live data-driven Recharts.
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
    <div className="aegis-chart-stage flex flex-col justify-between overflow-hidden p-3.5">
      {/* Overhead Cantilevered Smoked-Glass & Gold Datum Visor */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#C7A978]/35 bg-gradient-to-b from-[#1F2229]/95 to-[#121419]/95 px-4 py-2.5 shadow-[0_6px_14px_rgba(0,0,0,0.6)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-sm font-semibold text-[#EEF2F6]">{title}</h3>
            {unitLabel && (
              <span className="rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2 py-0.5 font-mono text-xs text-[#DFC38F]">
                {unitLabel}
              </span>
            )}
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-[#A1ABBC]">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {legend && legend.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#EEF2F6]">
              {legend.map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-xs border border-black/40"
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

      {/* Physical Gantry Interior: Protruding Y-Axis Tick Spine + Real Data Bay */}
      <div className="relative mt-3 flex min-w-0 flex-1 items-stretch gap-2.5 px-1">
        {/* Cantilevered Left Champagne Y-Axis Gantry with 6 precision graduation ticks */}
        <div
          aria-hidden="true"
          className="hidden w-3 shrink-0 flex-col justify-between rounded-sm border-r border-[#DFC38F]/55 bg-gradient-to-r from-[#5E4A2F]/50 via-[#C7A978]/30 to-[#DFC38F]/50 py-3 sm:flex"
        >
          {[0, 1, 2, 3, 4, 5].map((tick) => (
            <span
              key={tick}
              className="ml-auto h-[2px] w-2 bg-[#DFC38F] shadow-[0_0_4px_rgba(223,195,143,0.4)]"
            />
          ))}
        </div>

        <div className="min-w-0 flex-1">
          {emptyMessage ? (
            <div className="flex h-[240px] items-center justify-center rounded border border-dashed border-[#C7A978]/20 bg-[#0B0D10]/70 px-4 text-center text-sm text-[#A1ABBC]">
              {emptyMessage}
            </div>
          ) : (
            <div className="h-[244px] w-full min-w-[240px]">{children}</div>
          )}
        </div>

        {/* Right Sculpted Cantilever Wing Flange */}
        <div
          aria-hidden="true"
          className="hidden w-1.5 shrink-0 rounded-sm bg-gradient-to-b from-[#DFC38F]/55 via-[#8E7246]/45 to-[#DFC38F]/55 sm:block"
        />
      </div>

      {/* 3-Tier Sculpted Stepped Lower Terrace Plinth & Cantilevered X-Axis Caliper Rail */}
      <div aria-hidden="true" className="mt-2 space-y-1">
        <div className="mx-3 h-1.5 rounded-t border-t border-[#C7A978]/40 bg-gradient-to-r from-[#1A1D22] via-[#2A231A] to-[#1A1D22]" />
        <div className="mx-1.5 flex h-2 items-center justify-around rounded border-y border-[#DFC38F]/50 bg-gradient-to-r from-[#6D5635] via-[#C7A978] to-[#6D5635] shadow-[0_4px_12px_rgba(0,0,0,0.85)]">
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <span
              key={idx}
              className="h-2.5 w-3 rounded-[2px] border border-[#F3DBB0]/70 bg-gradient-to-b from-[#DFC38F] to-[#8C7046]"
            />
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

