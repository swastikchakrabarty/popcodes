import * as ed from "@noble/ed25519";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as faviconGet } from "@/app/favicon.ico/route";
import { AegisCoreCanvas, AegisCoreErrorBoundary } from "@/components/AegisCoreCanvas";
import { ControlRoomApp } from "@/components/ControlRoomApp";
import { DiscoveryAuctionInspector } from "@/components/DiscoveryAuctionInspector";
import {
  buildHandoffSteps,
  ExecutionDagAndContracts,
} from "@/components/ExecutionDagAndContracts";
import { InspectorDrawer } from "@/components/InspectorDrawer";
import { NetworkOverview } from "@/components/NetworkOverview";
import { TrustAndGovernance } from "@/components/TrustAndGovernance";
import { aegisApi, ApiError } from "@/lib/api";
import { canonicalDigestBytes, canonicalDigestHex, canonicalJson } from "@/lib/canonical";
import { signActionEnvelope, signOperatorEnvelope } from "@/lib/crypto";
import { proxyToBackend } from "@/lib/serverProxy";
import { parseLedgerEventFrame } from "@/lib/stream";
import type {
  ExecutionView,
  Listing,
  ReviewEdgeView,
  TaskSpec,
} from "@/lib/types";

function makeListing(agentId: string, overrides: Partial<Listing> = {}): Listing {
  return {
    agent_id: agentId,
    owner_id: `owner_${agentId}`,
    status: "ACTIVE",
    availability: "ONLINE",
    last_heartbeat: 1_800_000_000_000,
    maximum_concurrency: 2,
    active_tasks: [],
    workload: 0,
    available_capacity: 2,
    heartbeat_interval_seconds: 15,
    offline_seconds: 45,
    reputation: 9000,
    available_stake: 500,
    capabilities: ["emit:claims"],
    active_scopes: ["emit:claims", "read:contract"],
    ...overrides,
  };
}

function makeTask(taskId: string, status: TaskSpec["status"] = "COMPLETED"): TaskSpec {
  return {
    task_id: taskId,
    creator_agent_id: "creator",
    task_type: "AUDIT_CONTRACT_CLAUSES",
    title: "Test audit task",
    description: "Synthetic contract check",
    required_capabilities: ["emit:claims"],
    required_scopes: ["read:contract"],
    input_schema_hash: "1".repeat(64),
    expected_output_schema_hash: "2".repeat(64),
    minimum_reputation: 0,
    minimum_effective_trust: 0,
    minimum_stake: 50,
    maximum_execution_time: 120,
    bid_deadline: 1_800_000_100_000,
    task_deadline: 1_800_000_500_000,
    priority: 50,
    maximum_candidates: 10,
    status,
    created_at: 1_800_000_000_000,
    updated_at: 1_800_000_050_000,
    specification_hash: "3".repeat(64),
    capability_schema_hash: "4".repeat(64),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Canonical JSON & Client-Side Ed25519 Signing", () => {
  it("produces canonical sorted JSON, rejects floats, and creates verifiable Ed25519 envelopes", async () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    expect(() => canonicalJson({ x: 1.5 })).toThrow(/safe integers/i);

    const seed = new Uint8Array(32).fill(7);
    const seedHex = Array.from(seed, (b) => b.toString(16).padStart(2, "0")).join("");
    const env = await signActionEnvelope({
      privateKeyInput: seedHex,
      agentId: "creator",
      keyEpoch: 1,
      scope: "manage:task",
      nonce: 1,
      taskId: "task_1",
      action: "create_task",
      payload: { title: "Audit" },
      timestampMs: 1_800_000_000_000,
    });
    const pub = await ed.getPublicKeyAsync(seed);
    const sigBytes = Uint8Array.from(atob(env.signature), (c) => c.charCodeAt(0));
    const msgBytes = await canonicalDigestBytes(env.body);
    expect(await ed.verifyAsync(sigBytes, msgBytes, pub)).toBe(true);
    expect(env.body.payload_hash).toBe(await canonicalDigestHex({ title: "Audit" }));

    const opEnv = await signOperatorEnvelope({
      privateKeyInput: seedHex,
      operatorId: "operator_01",
      nonce: 1,
      action: "freeze_network",
      targetId: "network",
      payload: { reason: "incident" },
      timestampMs: 1_800_000_000_000,
    });
    expect(opEnv.body.protocol).toBe("aegismesh.operator.v1");
  });
});

describe("API Client Error States & SSE Frame Guard", () => {
  it("classifies 401, 403, 409, and 423/503 network_frozen responses cleanly", async () => {
    for (const [status, code, expectFrozen] of [
      [401, "invalid_signature", false],
      [403, "missing_lease", false],
      [409, "replay", false],
      [423, "network_frozen", true],
      [503, "service_unavailable", true],
    ] as const) {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code, message: `msg_${code}` },
            request_id: "req_123",
          }),
          { status, headers: { "x-request-id": "req_123" } },
        ),
      );
      await expect(aegisApi.getHealth()).rejects.toMatchObject({
        name: "ApiError",
        status,
        code,
        isFrozen: expectFrozen,
      });
    }

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("ECONNREFUSED"));
    try {
      await aegisApi.getHealth();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe("network_unreachable");
    }
  });

  it("drops malformed SSE event payloads safely without crashing", () => {
    expect(parseLedgerEventFrame("not-json")).toBeNull();
    expect(parseLedgerEventFrame(JSON.stringify({ sequence_number: "bad" }))).toBeNull();
    const ok = parseLedgerEventFrame(
      JSON.stringify({
        sequence_number: 12,
        event_type: "AGENT_KILLED",
        actor_id: "rogue_scout",
        task_id: null,
        previous_hash: "a".repeat(64),
        payload_hash: "b".repeat(64),
        event_hash: "c".repeat(64),
        metadata: { operator_id: "operator_01" },
        timestamp: 1_800_000_000_000,
      }),
    );
    expect(ok?.sequence_number).toBe(12);
    expect(ok?.event_type).toBe("AGENT_KILLED");
  });
});

describe("Redesigned Hardware Views, Removed Visuals, INSUFFICIENT_EVIDENCE & Security Controls", () => {
  it("renders calm Disconnected standby state without circular orbital 3D or Mini 3D toggles", () => {
    const { rerender } = render(
      <NetworkOverview
        connected={false}
        loading={false}
        errorMessage="ECONNREFUSED"
        health={null}
        networkStatus={null}
        ledgerHead={null}
        verification={null}
        agents={[]}
        tasks={[]}
        streamStatus="disconnected"
        malformedStreamCount={0}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByTestId("overview-connection-status")).toHaveTextContent(/Disconnected/i);
    expect(screen.getByText(/Agent Trust & Security Collateral/i)).toBeInTheDocument();
    expect(screen.queryByTestId("aegis-world-fallback")).not.toBeInTheDocument();
    expect(screen.queryByText(/2D Schematic/i)).not.toBeInTheDocument();

    rerender(
      <NetworkOverview
        connected
        loading={false}
        errorMessage={null}
        health={{ status: "ok", service: "AegisMesh" }}
        networkStatus={{
          frozen: true,
          reason: "emergency_audit",
          updated_by: "operator_01",
          updated_at: 1_800_000_000_000,
        }}
        ledgerHead={{ sequence_number: 42, event_hash: "d".repeat(64) }}
        verification={{ valid: true, verified_count: 42, first_invalid: null }}
        agents={[makeListing("scout_01")]}
        tasks={[makeTask("audit_1")]}
        streamStatus="live"
        malformedStreamCount={1}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByText(/NETWORK PAUSED BY SECURITY CONTROLS/i)).toBeInTheDocument();
    expect(screen.getByText(/PAUSED \(423\)/i)).toBeInTheDocument();
    expect(screen.getByTestId("overview-connection-status")).toHaveTextContent(/Connected \(1 dropped\)/i);
  });

  it("replaces Live Execution DAG graph with Agent Handoff History and preserves INSUFFICIENT_EVIDENCE refusal", async () => {
    const exec: ExecutionView = {
      execution_id: "exec_1",
      task_id: "audit_refusal",
      assignment_id: "assign_1",
      adapter_name: "deterministic",
      status: "COMPLETED",
      primary_scout_id: "scout_01",
      final_scout_id: "backup_scout",
      verifier_id: "verifier_01",
      synthesizer_id: "synthesizer_01",
      backup_escalated: true,
      retry_count: 1,
      source_sha256: "e".repeat(64),
      memo_status: "INSUFFICIENT_EVIDENCE",
      failure_reason: null,
      memo: {
        memo_status: "INSUFFICIENT_EVIDENCE",
        task_id: "audit_refusal",
        agent_id: "synthesizer_01",
        source_sha256: "e".repeat(64),
        verified_claims: [],
        omitted_claim_ids: ["claim_bad_span"],
        policy_flags: [],
        receipt_references: ["rcpt_1"],
        summary: "INSUFFICIENT_EVIDENCE: no verified clauses",
      },
      steps: [],
      artifacts: [],
      receipts: [
        {
          receipt_id: "rcpt_1",
          task_id: "audit_refusal",
          from_agent: "backup_scout",
          to_agent: "verifier_01",
          artifact_hash: "1".repeat(64),
          verifier_verdict_hash: "2".repeat(64),
          ledger_sequence: 10,
          receipt_hash: "3".repeat(64),
          from_signature_reference: null,
          verdict_signature_reference: null,
          created_at: 1_800_000_000_000,
        },
      ],
      started_at: 1_800_000_000_000,
      completed_at: 1_800_000_001_000,
    };

    const steps = buildHandoffSteps(exec);
    expect(steps).toHaveLength(3);
    expect(steps[1].label).toBe("Backup Escalation");
    expect(steps[0].receiptId).toBe("rcpt_1");

    vi.spyOn(aegisApi, "listTaskExecutions").mockResolvedValue({
      items: [exec],
      limit: 25,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "getExecutionArtifacts").mockResolvedValue([]);

    const { container } = render(
      <ExecutionDagAndContracts
        connected
        frozen
        tasks={[makeTask("audit_refusal")]}
        onMutated={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/INSUFFICIENT_EVIDENCE Refusal Enforced/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Agent Handoff History \(3 steps\)/i)).toBeInTheDocument();
    expect(screen.getByText(/claim_bad_span/i)).toBeInTheDocument();
    expect(screen.getByText(/FREEZE ACTIVE \(WRITES WILL RETURN 423\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Live Execution DAG/i)).not.toBeInTheDocument();
    expect(container.querySelector(".react-flow")).toBeNull();
  });

  it("removes 9-node EigenTrust graph while keeping collateral charts, unverified review rejections, and Pause/Kill controls", async () => {
    const reviews: ReviewEdgeView[] = [
      {
        edge_id: "e1",
        task_id: "t1",
        reviewer_id: "sybil_1",
        subject_id: "sybil_2",
        receipt_id: null,
        rating_bp: 10000,
        effective_weight_bp: 0,
        verified: false,
        self_cluster_penalized: false,
        rejection_reason: "UNVERIFIED_PAIR",
        ledger_sequence: 5,
        created_at: 1_800_000_000_000,
      },
      {
        edge_id: "e2",
        task_id: "t1",
        reviewer_id: "verifier_01",
        subject_id: "scout_01",
        receipt_id: "rcpt_1",
        rating_bp: 9500,
        effective_weight_bp: 9500,
        verified: true,
        self_cluster_penalized: false,
        rejection_reason: null,
        ledger_sequence: 6,
        created_at: 1_800_000_000_000,
      },
    ];

    vi.spyOn(aegisApi, "getGovernanceReviews").mockResolvedValue({
      items: reviews,
      limit: 50,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "getGovernanceSlashes").mockResolvedValue({
      items: [],
      limit: 50,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "getAgent").mockResolvedValue({
      agent_id: "scout_01",
      owner_id: "owner_scout",
      public_key_ed25519: "A".repeat(44),
      display_name: "Scout",
      status: "ACTIVE",
      key_epoch: 1,
      created_at: 1,
      updated_at: 1,
      revoked_at: null,
      reputation: 0.9,
      stake_total: 500,
      stake_locked: 100,
      last_accepted_nonce: 2,
    });
    vi.spyOn(aegisApi, "getTrustHistory").mockResolvedValue({
      items: [],
      limit: 50,
      offset: 0,
      has_more: false,
    });

    const { container } = render(
      <TrustAndGovernance
        connected
        agents={[makeListing("scout_01")]}
        networkStatus={{ frozen: false, reason: null, updated_by: null, updated_at: 1 }}
        onMutated={() => {}}
      />,
    );

    const killBtn = screen.getByRole("button", { name: /Execute Kill Switch/i });
    expect(killBtn).toBeDisabled();
    expect(screen.getByRole("button", { name: /Pause Network/i })).toBeEnabled();
    await waitFor(() => {
      expect(screen.getByText(/Blocked: unverified interaction pair/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("checkbox"));
    expect(killBtn).toBeEnabled();
    expect(screen.queryByText(/EigenTrust Relationship Graph/i)).not.toBeInTheDocument();
    expect(container.querySelector(".react-flow")).toBeNull();
  });

  it("displays clear Selected Agent rationale and Why rejected explanations without probing /team 409 on COMPLETED tasks", async () => {
    const teamSpy = vi.spyOn(aegisApi, "getTaskTeam");
    vi.spyOn(aegisApi, "getTaskRanking").mockResolvedValue({
      discovery_id: "disc_1",
      task_id: "audit_completed",
      selected_agent: "scout_01",
      selected_score: 9250,
      ranked_candidates: [
        {
          agent_id: "scout_01",
          bid_id: "bid_1",
          score: 9250,
          workload: 0,
          components: {
            capability_fit: 10000,
            effective_trust: 9000,
            available_capacity: 10000,
            stake_sufficiency: 10000,
            historical_reliability: 5000,
          },
          rejection_reasons: [],
        },
      ],
      ranked_alternates: [],
      rejected_candidates: [
        {
          agent_id: "sibling_scout",
          bid_id: null,
          score: null,
          workload: 0,
          components: {
            capability_fit: 10000,
            effective_trust: 0,
            available_capacity: 10000,
            stake_sufficiency: 0,
            historical_reliability: 5000,
          },
          rejection_reasons: ["INSUFFICIENT_STAKE"],
        },
      ],
      score_breakdowns: {},
      rejection_reasons: { sibling_scout: ["INSUFFICIENT_STAKE"] },
      evaluated_candidate_count: 2,
      eligible_candidate_count: 1,
      ranking_policy_version: "aegismesh.rank.v1",
      ranking_configuration_hash: "1".repeat(64),
      evaluation_timestamp: 1_800_000_000_000,
      snapshot_hash: "3".repeat(64),
      decision_hash: "2".repeat(64),
    });
    vi.spyOn(aegisApi, "getTaskBids").mockResolvedValue({
      items: [],
      limit: 50,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "listTaskExecutions").mockResolvedValue({
      items: [],
      limit: 5,
      offset: 0,
      has_more: false,
    });

    render(<DiscoveryAuctionInspector connected tasks={[makeTask("audit_completed", "COMPLETED")]} />);

    await waitFor(() => {
      expect(screen.getByText(/Why selected:/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Why rejected: Available security deposit too low/i)).toBeInTheDocument();
    expect(teamSpy).not.toHaveBeenCalled();
  });

  it("renders ControlRoomApp shell with exact 6 customer-friendly navigation labels and verifies audit history", async () => {
    vi.spyOn(aegisApi, "getHealth").mockResolvedValue({ status: "ok", service: "AegisMesh" });
    vi.spyOn(aegisApi, "getNetworkStatus").mockResolvedValue({
      frozen: false,
      reason: null,
      updated_by: null,
      updated_at: 1_800_000_000_000,
    });
    vi.spyOn(aegisApi, "getLedgerHead").mockResolvedValue({
      sequence_number: 20,
      event_hash: "a".repeat(64),
    });
    vi.spyOn(aegisApi, "verifyLedger").mockResolvedValue({
      valid: true,
      verified_count: 20,
      first_invalid: null,
    });
    vi.spyOn(aegisApi, "searchAgents").mockResolvedValue({
      items: [makeListing("scout_01")],
      limit: 100,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "listTasks").mockResolvedValue({
      items: [makeTask("audit_1")],
      limit: 100,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "getLedgerEvents").mockResolvedValue({
      items: [],
      limit: 100,
      offset: 0,
      has_more: false,
    });

    render(<ControlRoomApp />);
    await waitFor(() => {
      expect(screen.getByText(/OPERATIONAL/i)).toBeInTheDocument();
    });

    for (const label of [
      "Overview",
      "Agents",
      "Agent Selection",
      "Contract Audits",
      "Trust & Security",
      "Activity & Audit History",
    ]) {
      expect(screen.getByRole("tab", { name: label })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: /Mini 3D/i })).not.toBeInTheDocument();

    vi.spyOn(aegisApi, "replayTaskTrace").mockResolvedValue({
      task_id: "audit_1",
      chain_valid: true,
      verified_event_count: 20,
      network_frozen: false,
      task_status: "COMPLETED",
      status_timeline: ["DRAFT", "OPEN", "COMPLETED"],
      event_types: ["TASK_CREATED", "EXECUTION_COMPLETED"],
      discovery_replays_valid: true,
      receipt_verifications_valid: true,
      receipt_ids: [],
      agent_reputations: { scout_01: 9000 },
      replay_hash: "f".repeat(64),
    });
    vi.spyOn(aegisApi, "getTaskTrace").mockResolvedValue({
      items: [],
      limit: 100,
      offset: 0,
      has_more: false,
    });

    fireEvent.click(screen.getByRole("tab", { name: /Activity & Audit History/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Verify Audit History/i })).toBeInTheDocument();
      expect(screen.getByText(/Deterministic Replay Hash/i)).toBeInTheDocument();
    });
  });

  it("proxies /api/* and /health cleanly, serves /favicon.ico 200, and returns 502 if upstream fails", async () => {
    const iconRes = faviconGet();
    expect(iconRes.status).toBe(200);
    expect(iconRes.headers.get("content-type")).toContain("image/svg+xml");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ frozen: false }), {
        status: 200,
        headers: { "content-type": "application/json", "x-request-id": "req_proxy_1" },
      }),
    );
    process.env.AEGIS_API_ORIGIN = "http://127.0.0.1:8765";
    const req = new NextRequest("http://127.0.0.1:3000/api/v1/governance/status?limit=5");
    const res = await proxyToBackend(req, "/api/v1/governance/status");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBe("req_proxy_1");
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://127.0.0.1:8765/api/v1/governance/status?limit=5",
      expect.objectContaining({ method: "GET", cache: "no-store" }),
    );

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const failRes = await proxyToBackend(new NextRequest("http://127.0.0.1:3000/health"), "/health");
    expect(failRes.status).toBe(502);
    const body = (await failRes.json()) as { error: { code: string } };
    expect(body.error.code).toBe("upstream_unreachable");
    delete process.env.AEGIS_API_ORIGIN;
  });
});

function BombChild(): never {
  throw new Error("Simulated WebGL runtime failure");
}

describe("AegisCoreCanvas Static Fallback, ErrorBoundary, Search Filter & InspectorDrawer", () => {
  it("renders static vector fallback when WebGL is unavailable and recovers inside ErrorBoundary", () => {
    const { rerender, unmount } = render(<AegisCoreCanvas connected frozen={false} />);
    expect(screen.getByTestId("aegis-core-fallback")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("WebGL unavailable"),
    );

    rerender(<AegisCoreCanvas forceFallback frozen connected={false} size="md" />);
    expect(screen.getByTestId("aegis-core-fallback")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Fallback forced"),
    );
    unmount();

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AegisCoreErrorBoundary frozen={false} connected>
        <BombChild />
      </AegisCoreErrorBoundary>,
    );
    expect(screen.getByTestId("aegis-core-fallback")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Error boundary recovery"),
    );
    errSpy.mockRestore();
  });

  it("renders claim span offsets and co-task receipt metadata inside InspectorDrawer", () => {
    render(
      <InspectorDrawer
        item={{
          kind: "claim",
          claim: {
            claim_id: "claim_01",
            category: "INDEMNITY",
            summary: "Uncapped supplier IP indemnity clause",
            start_offset: 12,
            end_offset: 48,
            quote: "Supplier liability shall not be capped",
            source_sha256: "a".repeat(64),
          },
          verdict: {
            claim_id: "claim_01",
            status: "PASS",
            offset_verified: true,
            source_verified: true,
            policy_flags: ["UNCAPPED_LIABILITY"],
            reasons: ["Verified exact substring slice"],
          },
          receipt: {
            receipt_id: "rcpt_span_1",
            task_id: "task_1",
            from_agent: "scout_01",
            to_agent: "verifier_01",
            artifact_hash: "b".repeat(64),
            verifier_verdict_hash: "c".repeat(64),
            ledger_sequence: 19,
            receipt_hash: "d".repeat(64),
            from_signature_reference: null,
            verdict_signature_reference: null,
            created_at: 1_800_000_000_000,
          },
        }}
        onClose={() => {}}
      />,
    );

    expect(screen.getByTestId("inspector-drawer")).toBeInTheDocument();
    expect(screen.getByText("[12..48]")).toBeInTheDocument();
    expect(screen.getByText(/TRUE \(EXACT\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Signed Co-Task Handoff Receipt #19/i)).toBeInTheDocument();
  });

  it("supports collapsible rail, global command search filter, and agent InspectorDrawer", async () => {
    vi.spyOn(aegisApi, "getHealth").mockResolvedValue({ status: "ok", service: "AegisMesh" });
    vi.spyOn(aegisApi, "getNetworkStatus").mockResolvedValue({
      frozen: false,
      reason: null,
      updated_by: null,
      updated_at: 1_800_000_000_000,
    });
    vi.spyOn(aegisApi, "getLedgerHead").mockResolvedValue({
      sequence_number: 180,
      event_hash: "a".repeat(64),
    });
    vi.spyOn(aegisApi, "verifyLedger").mockResolvedValue({
      valid: true,
      verified_count: 180,
      first_invalid: null,
    });
    vi.spyOn(aegisApi, "searchAgents").mockResolvedValue({
      items: [makeListing("scout_01"), makeListing("verifier_01")],
      limit: 100,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "listTasks").mockResolvedValue({
      items: [makeTask("audit_1")],
      limit: 100,
      offset: 0,
      has_more: false,
    });
    const eventsSpy = vi.spyOn(aegisApi, "getLedgerEvents").mockResolvedValue({
      items: [],
      limit: 100,
      offset: 80,
      has_more: false,
    });
    vi.spyOn(aegisApi, "getAgent").mockImplementation(async (agentId) => ({
      agent_id: agentId,
      owner_id: `owner_${agentId}`,
      public_key_ed25519: "Z".repeat(44),
      display_name: `${agentId} display`,
      status: "ACTIVE",
      key_epoch: 2,
      created_at: 1,
      updated_at: 1,
      revoked_at: null,
      reputation: 0.9,
      stake_total: 500,
      stake_locked: 0,
      last_accepted_nonce: 4,
    }));
    vi.spyOn(aegisApi, "getAgentTrust").mockImplementation(async (agentId) => ({
      agent_id: agentId,
      owner_id: `owner_${agentId}`,
      status: "ACTIVE",
      reputation: 0.9,
      effective_trust_bp: 9000,
      stake_total: 500,
      stake_locked: 0,
      available_stake: 500,
      defect_count: 0,
      key_epoch: 2,
      verified_edge_count: 1,
      rejected_edge_count: 0,
      self_cluster_penalized: false,
    }));
    vi.spyOn(aegisApi, "getAgentCapabilities").mockResolvedValue({
      items: [],
      limit: 50,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "getAgentLeases").mockResolvedValue({
      items: [
        {
          lease_id: "lease_v1",
          agent_id: "verifier_01",
          allowed_scope: "verify:claims",
          issued_at: 1,
          expires_at: 9_999_999_999_999,
          revoked_at: null,
          key_epoch: 2,
        },
      ],
      limit: 50,
      offset: 0,
      has_more: false,
    });

    render(<ControlRoomApp />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /View details verifier_01/i })).toBeInTheDocument();
    });
    expect(eventsSpy).toHaveBeenCalledWith(100, 80);

    const railBtn = screen.getByRole("button", { name: /Collapse navigation rail/i });
    expect(railBtn).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(railBtn);
    expect(screen.getByRole("button", { name: /Expand navigation rail/i })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    const searchInput = screen.getByRole("searchbox", { name: /Global command search/i });
    fireEvent.change(searchInput, { target: { value: "verifier_01" } });
    expect(screen.queryByRole("button", { name: /View details scout_01/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View details verifier_01/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /View details verifier_01/i }));
    await waitFor(() => {
      expect(screen.getByTestId("inspector-drawer")).toBeInTheDocument();
    });
    expect(screen.getByText("Z".repeat(44))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Close inspector drawer/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("inspector-drawer")).not.toBeInTheDocument();
    });

    vi.spyOn(aegisApi, "listTaskExecutions").mockResolvedValue({
      items: [],
      limit: 25,
      offset: 0,
      has_more: false,
    });
    vi.spyOn(aegisApi, "getExecutionArtifacts").mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: /New Contract Audit/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Sign & Submit Envelope/i })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText(/No completed or active contract audit run recorded yet/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByRole("combobox", { name: /Submission action mode/i }), {
      target: { value: "execute_task" },
    });
    expect(screen.getByText(/Autonomous Team Discovery/i)).toBeInTheDocument();
  });
});
