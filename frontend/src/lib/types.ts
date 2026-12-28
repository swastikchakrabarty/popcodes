export type Lifecycle = "ACTIVE" | "PROBATION" | "QUARANTINED" | "REVOKED";
export type Presence = "ONLINE" | "BUSY" | "OFFLINE" | "DRAINING";
export type TaskType =
  | "AUDIT_CONTRACT_CLAUSES"
  | "EXTRACT_CLAIMS"
  | "VERIFY_CLAIMS"
  | "SYNTHESIZE_MEMO"
  | "GENERIC_STRUCTURED_TASK";
export type TaskState =
  | "DRAFT"
  | "OPEN"
  | "BIDDING"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED";
export type BidState =
  | "SUBMITTED"
  | "ELIGIBLE"
  | "REJECTED"
  | "SELECTED"
  | "WITHDRAWN"
  | "EXPIRED"
  | "CANCELLED";
export type MemoStatus = "COMPLETE" | "INSUFFICIENT_EVIDENCE";
export type ExecutionStatus = "IN_PROGRESS" | "COMPLETED" | "FAILED";
export type StageName = "SCOUT" | "VERIFIER" | "SYNTHESIZER";
export type VerdictStatus = "PASS" | "CHALLENGED" | "FAIL";
export type PolicyFlag =
  | "UNCAPPED_LIABILITY"
  | "UNILATERAL_IP_ASSIGNMENT"
  | "MISSING_CURE_PERIOD";
export type SlashSeverity = "MINOR" | "MAJOR" | "CRITICAL";

export interface HealthResponse {
  status: string;
  service: string;
}

export interface Page<T> {
  items: T[];
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface FailurePayload {
  error: {
    code: string;
    message: string;
  };
  request_id: string;
}

export interface Listing {
  agent_id: string;
  owner_id: string;
  status: Lifecycle;
  availability: Presence;
  last_heartbeat: number | null;
  maximum_concurrency: number;
  active_tasks: string[];
  workload: number;
  available_capacity: number;
  heartbeat_interval_seconds: number;
  offline_seconds: number;
  reputation: number;
  available_stake: number;
  capabilities: string[];
  active_scopes: string[];
}

export interface AgentView {
  agent_id: string;
  owner_id: string;
  public_key_ed25519: string;
  display_name: string;
  status: Lifecycle;
  key_epoch: number;
  created_at: number;
  updated_at: number;
  revoked_at: number | null;
  reputation: number;
  stake_total: number;
  stake_locked: number;
  last_accepted_nonce: number;
}

export interface CapabilityView {
  capability_id: string;
  agent_id: string;
  capability_name: string;
  input_schema_hash: string;
  output_schema_hash: string;
  created_at: number;
}

export interface LeaseView {
  lease_id: string;
  agent_id: string;
  allowed_scope: string;
  issued_at: number;
  expires_at: number;
  revoked_at: number | null;
  key_epoch: number;
}

export interface TaskSpec {
  task_id: string;
  creator_agent_id: string;
  task_type: TaskType;
  title: string;
  description: string;
  required_capabilities: string[];
  required_scopes: string[];
  input_schema_hash: string;
  expected_output_schema_hash: string;
  minimum_reputation: number;
  minimum_effective_trust: number;
  minimum_stake: number;
  maximum_execution_time: number;
  bid_deadline: number;
  task_deadline: number;
  priority: number;
  maximum_candidates: number;
  status: TaskState;
  created_at: number;
  updated_at: number;
  specification_hash: string;
  capability_schema_hash: string;
}

export interface Change {
  status: TaskState;
  sequence: number;
  actor_id: string | null;
  changed_at: number;
}

export interface BidView {
  bid_id: string;
  task_id: string;
  agent_id: string;
  agent_key_epoch: number;
  task_specification_hash: string;
  proposed_execution_time: number;
  stake_offered: number;
  capability_schema_hash: string;
  submitted_at: number;
  expires_at: number;
  status: BidState;
  signature_reference: string;
}

export interface Breakdown {
  capability_fit: number;
  effective_trust: number;
  available_capacity: number;
  stake_sufficiency: number;
  historical_reliability: number;
}

export interface Evaluation {
  agent_id: string;
  bid_id: string | null;
  workload: number;
  score: number | null;
  components: Breakdown;
  rejection_reasons: string[];
}

export interface Discovery {
  discovery_id: string;
  task_id: string;
  selected_agent: string | null;
  selected_score: number | null;
  ranked_candidates: Evaluation[];
  ranked_alternates: Evaluation[];
  rejected_candidates: Evaluation[];
  score_breakdowns: Record<string, Breakdown>;
  rejection_reasons: Record<string, string[]>;
  evaluated_candidate_count: number;
  eligible_candidate_count: number;
  ranking_policy_version: string;
  ranking_configuration_hash: string;
  evaluation_timestamp: number;
  snapshot_hash: string;
  decision_hash: string;
}

export interface Claim {
  claim_id: string;
  category: "OBLIGATION" | "INDEMNITY" | "TERMINATION";
  summary: string;
  start_offset: number;
  end_offset: number;
  quote: string;
  source_sha256: string;
}

export interface ClaimSet {
  task_id: string;
  agent_id: string;
  attempt: number;
  source_sha256: string;
  claims: Claim[];
}

export interface Verdict {
  claim_id: string;
  status: VerdictStatus;
  offset_verified: boolean;
  source_verified: boolean;
  policy_flags: PolicyFlag[];
  reasons: string[];
}

export interface VerdictSet {
  task_id: string;
  agent_id: string;
  attempt: number;
  source_sha256: string;
  claim_set_hash: string;
  verdicts: Verdict[];
  has_contradiction: boolean;
  missing_policy_flags?: PolicyFlag[];
}

export interface TeamPlan {
  task_id: string;
  scout_agent_id: string;
  verifier_agent_id: string;
  synthesizer_agent_id: string;
  backup_agent_id: string | null;
  verifier_ranked: string[];
  synthesizer_ranked: string[];
  policy: string;
}

export interface RiskMemo {
  memo_status: MemoStatus;
  task_id: string;
  agent_id: string;
  source_sha256: string;
  verified_claims: Claim[];
  omitted_claim_ids: string[];
  policy_flags: PolicyFlag[];
  receipt_references: string[];
  summary: string;
}

export interface TaskReceiptView {
  receipt_id: string;
  task_id: string;
  from_agent: string;
  to_agent: string;
  artifact_hash: string;
  verifier_verdict_hash: string;
  ledger_sequence: number;
  receipt_hash: string;
  from_signature_reference: string | null;
  verdict_signature_reference: string | null;
  created_at: number;
}

export interface ExecutionStepView {
  step_id: string;
  execution_id: string;
  attempt: number;
  stage: StageName;
  agent_id: string;
  status: string;
  ledger_sequence: number;
  created_at: number;
}

export interface ExecutionArtifactView {
  artifact_id: string;
  execution_id: string;
  step_id: string;
  artifact_type: "CLAIM_SET" | "VERDICT_SET" | "RISK_MEMO";
  agent_id: string;
  artifact_hash: string;
  signature_reference: string | null;
  created_at: number;
}

export interface ExecutionArtifactPayloadView extends ExecutionArtifactView {
  payload: ClaimSet | VerdictSet | RiskMemo | Record<string, unknown>;
}

export interface ExecutionView {
  execution_id: string;
  task_id: string;
  assignment_id: string;
  adapter_name: string;
  status: ExecutionStatus;
  primary_scout_id: string;
  final_scout_id: string;
  verifier_id: string;
  synthesizer_id: string;
  backup_escalated: boolean;
  retry_count: number;
  source_sha256: string;
  memo_status: MemoStatus | null;
  failure_reason: string | null;
  memo: RiskMemo | null;
  steps: ExecutionStepView[];
  artifacts: ExecutionArtifactView[];
  receipts: TaskReceiptView[];
  started_at: number;
  completed_at: number | null;
}

export interface ReviewEdgeView {
  edge_id: string;
  task_id: string;
  reviewer_id: string;
  subject_id: string;
  receipt_id: string | null;
  rating_bp: number;
  effective_weight_bp: number;
  verified: boolean;
  self_cluster_penalized: boolean;
  rejection_reason: string | null;
  ledger_sequence: number;
  created_at: number;
}

export interface TrustAgentView {
  agent_id: string;
  owner_id: string;
  status: Lifecycle;
  reputation: number;
  effective_trust_bp: number;
  stake_total: number;
  stake_locked: number;
  available_stake: number;
  defect_count: number;
  key_epoch: number;
  verified_edge_count: number;
  rejected_edge_count: number;
  self_cluster_penalized: boolean;
}

export interface ReputationHistoryView {
  history_id: string;
  run_id: string;
  agent_id: string;
  previous_reputation: number;
  new_reputation: number;
  score_bp: number;
  verified_edge_count: number;
  rejected_edge_count: number;
  self_cluster_penalized: boolean;
  reason: string;
  ledger_sequence: number;
  recorded_at: number;
}

export interface TrustRecomputeView {
  run_id: string;
  alpha_bp: number;
  iterations: number;
  converged: boolean;
  verified_edge_count: number;
  rejected_edge_count: number;
  unverified_pair_count: number;
  self_cluster_penalty_count: number;
  scores: Record<string, number>;
  ledger_sequence: number;
  recorded_at: number;
}

export interface SlashEventView {
  slash_id: string;
  agent_id: string;
  task_id: string | null;
  severity: SlashSeverity;
  amount: number;
  released_locked_amount: number;
  previous_status: Lifecycle;
  new_status: Lifecycle;
  defect_count: number;
  reason: string;
  operator_id: string;
  ledger_sequence: number;
  created_at: number;
}

export interface KillResultView {
  agent_id: string;
  status: Lifecycle;
  key_epoch: number;
  revoked_leases: number;
  cancelled_bids: number;
  released_assignments: number;
  ledger_sequence: number;
  killed_at: number;
}

export interface NetworkStatusView {
  frozen: boolean;
  reason: string | null;
  updated_by: string | null;
  updated_at: number;
}

export interface TaskReplayView {
  task_id: string;
  chain_valid: boolean;
  verified_event_count: number;
  network_frozen: boolean;
  task_status: string | null;
  status_timeline: string[];
  event_types: string[];
  discovery_replays_valid: boolean;
  receipt_verifications_valid: boolean;
  receipt_ids: string[];
  agent_reputations: Record<string, number>;
  replay_hash: string;
}

export interface Head {
  sequence_number: number;
  event_hash: string;
}

export interface EventView extends Head {
  event_type: string;
  actor_id: string | null;
  task_id: string | null;
  previous_hash: string;
  payload_hash: string;
  metadata: Record<string, string | number>;
  timestamp: number;
}

export interface Verification {
  valid: boolean;
  verified_count: number;
  first_invalid: number | null;
}

export interface ActionEnvelope<T> {
  body: {
    protocol: "aegismesh.action.v1";
    agent_id: string;
    key_epoch: number;
    scope: string;
    nonce: number;
    timestamp_ms: number;
    task_id: string;
    payload_hash: string;
    action: string;
  };
  payload: T;
  signature: string;
}

export interface OperatorEnvelope<T> {
  body: {
    protocol: "aegismesh.operator.v1";
    operator_id: string;
    nonce: number;
    timestamp_ms: number;
    action:
      | "kill_agent"
      | "freeze_network"
      | "unfreeze_network"
      | "recompute_trust"
      | "slash_agent";
    target_id: string;
    payload_hash: string;
  };
  payload: T;
  signature: string;
}

