import type {
  ActionEnvelope,
  AgentView,
  BidView,
  CapabilityView,
  Change,
  Discovery,
  EventView,
  ExecutionArtifactPayloadView,
  ExecutionView,
  Head,
  HealthResponse,
  KillResultView,
  LeaseView,
  Listing,
  NetworkStatusView,
  OperatorEnvelope,
  Page,
  ReputationHistoryView,
  ReviewEdgeView,
  SlashEventView,
  TaskReceiptView,
  TaskReplayView,
  TaskSpec,
  TaskState,
  TaskType,
  TeamPlan,
  TrustAgentView,
  TrustRecomputeView,
  Verification,
} from "./types";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }

  get isFrozen(): boolean {
    return this.status === 423 || this.status === 503 || this.code === "network_frozen";
  }

  get isAuthError(): boolean {
    return this.status === 401 || this.status === 403;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }
}

export function getApiOrigin(): string {
  return (process.env.NEXT_PUBLIC_API_ORIGIN ?? "").replace(/\/$/, "");
}

function resolveUrl(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${getApiOrigin()}${clean}`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(resolveUrl(path), {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch (error) {
    throw new ApiError(
      0,
      "network_unreachable",
      error instanceof Error ? error.message : "Backend API unreachable",
    );
  }

  const requestId = response.headers.get("x-request-id") ?? undefined;
  if (!response.ok) {
    let code = `http_${response.status}`;
    let message = response.statusText || "Request failed";
    try {
      const data = (await response.json()) as {
        error?: { code?: string; message?: string };
        request_id?: string;
      };
      if (data?.error?.code) code = data.error.code;
      if (data?.error?.message) message = data.error.message;
      throw new ApiError(response.status, code, message, data.request_id ?? requestId);
    } catch (inner) {
      if (inner instanceof ApiError) throw inner;
    }
    throw new ApiError(response.status, code, message, requestId);
  }

  return (await response.json()) as T;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      query.set(k, String(v));
    }
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
}

export const aegisApi = {
  getHealth: () => requestJson<HealthResponse>("/health"),
  getNetworkStatus: () => requestJson<NetworkStatusView>("/api/v1/governance/status"),
  getLedgerHead: () => requestJson<Head>("/api/v1/ledger/head"),
  verifyLedger: () => requestJson<Verification>("/api/v1/ledger/verify"),
  getLedgerEvents: (limit = 50, offset = 0) =>
    requestJson<Page<EventView>>(`/api/v1/ledger/events${buildQuery({ limit, offset })}`),

  searchAgents: (params: {
    capability?: string;
    scope?: string;
    availability?: string;
    status?: string;
    owner_id?: string;
    minimum_reputation?: number;
    minimum_stake?: number;
    valid_lease?: boolean;
    sort?: string;
    direction?: "asc" | "desc";
    limit?: number;
    offset?: number;
  } = {}) => requestJson<Page<Listing>>(`/api/v1/agents/search${buildQuery(params)}`),

  getAgent: (agentId: string) => requestJson<AgentView>(`/api/v1/agents/${agentId}`),
  getAgentCapabilities: (agentId: string, limit = 50, offset = 0) =>
    requestJson<Page<CapabilityView>>(
      `/api/v1/agents/${agentId}/capabilities${buildQuery({ limit, offset })}`,
    ),
  getAgentLeases: (agentId: string, limit = 50, offset = 0) =>
    requestJson<Page<LeaseView>>(
      `/api/v1/agents/${agentId}/leases${buildQuery({ limit, offset })}`,
    ),

  listTasks: (params: {
    status?: TaskState;
    task_type?: TaskType;
    capability?: string;
    limit?: number;
    offset?: number;
  } = {}) => requestJson<Page<TaskSpec>>(`/api/v1/tasks${buildQuery(params)}`),
  getTask: (taskId: string) => requestJson<TaskSpec>(`/api/v1/tasks/${taskId}`),
  getTaskHistory: (taskId: string, limit = 50, offset = 0) =>
    requestJson<Page<Change>>(`/api/v1/tasks/${taskId}/history${buildQuery({ limit, offset })}`),
  getTaskBids: (taskId: string, limit = 50, offset = 0) =>
    requestJson<Page<BidView>>(`/api/v1/tasks/${taskId}/bids${buildQuery({ limit, offset })}`),
  getTaskRanking: (taskId: string) => requestJson<Discovery>(`/api/v1/tasks/${taskId}/ranking`),
  getTaskTeam: (taskId: string) => requestJson<TeamPlan>(`/api/v1/tasks/${taskId}/team`),

  listTaskExecutions: (taskId: string, limit = 25, offset = 0) =>
    requestJson<Page<ExecutionView>>(
      `/api/v1/tasks/${taskId}/executions${buildQuery({ limit, offset })}`,
    ),
  getExecution: (executionId: string) =>
    requestJson<ExecutionView>(`/api/v1/executions/${executionId}`),
  getExecutionArtifacts: (executionId: string) =>
    requestJson<ExecutionArtifactPayloadView[]>(`/api/v1/executions/${executionId}/artifacts`),
  getReceipt: (receiptId: string) =>
    requestJson<TaskReceiptView>(`/api/v1/receipts/${receiptId}`),

  getGovernanceReviews: (params: { task_id?: string; agent_id?: string; limit?: number; offset?: number } = {}) =>
    requestJson<Page<ReviewEdgeView>>(`/api/v1/governance/reviews${buildQuery(params)}`),
  getGovernanceSlashes: (params: { agent_id?: string; limit?: number; offset?: number } = {}) =>
    requestJson<Page<SlashEventView>>(`/api/v1/governance/slashes${buildQuery(params)}`),
  getAgentTrust: (agentId: string) =>
    requestJson<TrustAgentView>(`/api/v1/governance/trust/${agentId}`),
  getTrustHistory: (agentId: string, limit = 50, offset = 0) =>
    requestJson<Page<ReputationHistoryView>>(
      `/api/v1/governance/trust-history/${agentId}${buildQuery({ limit, offset })}`,
    ),

  getTaskTrace: (taskId: string, limit = 100, offset = 0) =>
    requestJson<Page<EventView>>(`/api/v1/trace/${taskId}${buildQuery({ limit, offset })}`),
  replayTaskTrace: (taskId: string) =>
    requestJson<TaskReplayView>(`/api/v1/trace/${taskId}/replay`),

  createTask: (envelope: ActionEnvelope<Record<string, unknown>>) =>
    requestJson<TaskSpec>("/api/v1/tasks", {
      method: "POST",
      body: JSON.stringify(envelope),
    }),
  executeTask: (taskId: string, envelope: ActionEnvelope<Record<string, unknown>>) =>
    requestJson<ExecutionView>(`/api/v1/tasks/${taskId}/execute`, {
      method: "POST",
      body: JSON.stringify(envelope),
    }),

  killAgent: (agentId: string, envelope: OperatorEnvelope<{ reason: string }>) =>
    requestJson<KillResultView>(`/api/v1/governance/kill/${agentId}`, {
      method: "POST",
      body: JSON.stringify(envelope),
    }),
  freezeNetwork: (envelope: OperatorEnvelope<{ reason: string }>) =>
    requestJson<NetworkStatusView>("/api/v1/governance/freeze-network", {
      method: "POST",
      body: JSON.stringify(envelope),
    }),
  unfreezeNetwork: (envelope: OperatorEnvelope<{ reason: string }>) =>
    requestJson<NetworkStatusView>("/api/v1/governance/unfreeze-network", {
      method: "POST",
      body: JSON.stringify(envelope),
    }),
  recomputeTrust: (
    envelope: OperatorEnvelope<{ seed_agents: string[]; reason: string }>,
  ) =>
    requestJson<TrustRecomputeView>("/api/v1/governance/recompute-trust", {
      method: "POST",
      body: JSON.stringify(envelope),
    }),
};

