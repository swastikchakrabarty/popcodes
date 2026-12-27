"use client";

import { ExternalLink, KeyRound, Layers, Search, Shield } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { aegisApi, ApiError } from "@/lib/api";
import type {
  AgentView,
  CapabilityView,
  LeaseView,
  Lifecycle,
  Listing,
  Presence,
  TrustAgentView,
} from "@/lib/types";
import type { InspectorItem } from "./InspectorDrawer";
import { formatMs, LifecycleBadge, PresenceBadge, shortHash } from "./StatusBadges";

interface RegistryAndCapabilitiesProps {
  connected: boolean;
  globalQuery?: string;
  onInspectItem?: (item: InspectorItem) => void;
  onSelectAgentId?: (agentId: string) => void;
}

interface AgentCapabilitiesEntry {
  agent: Listing;
  capabilities: CapabilityView[];
  leases: LeaseView[];
}

export function RegistryAndCapabilities({
  connected,
  globalQuery = "",
  onInspectItem,
}: RegistryAndCapabilitiesProps) {
  const [statusFilter, setStatusFilter] = useState<Lifecycle | "">("");
  const [presenceFilter, setPresenceFilter] = useState<Presence | "">("");
  const [capabilityFilter, setCapabilityFilter] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [minRep, setMinRep] = useState("");
  const [minStake, setMinStake] = useState("");
  const [sortBy, setSortBy] = useState<
    "agent_id" | "reputation" | "available_stake" | "workload" | "available_capacity"
  >("agent_id");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [offset, setOffset] = useState(0);
  const limit = 8;

  const [listings, setListings] = useState<Listing[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [agentDetail, setAgentDetail] = useState<AgentView | null>(null);
  const [agentTrust, setAgentTrust] = useState<TrustAgentView | null>(null);
  const [agentCaps, setAgentCaps] = useState<CapabilityView[]>([]);
  const [agentLeases, setAgentLeases] = useState<LeaseView[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const [catalogRows, setCatalogRows] = useState<AgentCapabilitiesEntry[]>([]);

  const loadAgents = useCallback(async () => {
    if (!connected) {
      setListings([]);
      setCatalogRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const page = await aegisApi.searchAgents({
        status: statusFilter || undefined,
        availability: presenceFilter || undefined,
        capability: capabilityFilter.trim() || undefined,
        owner_id: ownerFilter.trim() || undefined,
        minimum_reputation: minRep ? Number.parseInt(minRep, 10) : undefined,
        minimum_stake: minStake ? Number.parseInt(minStake, 10) : undefined,
        sort: sortBy,
        direction,
        limit,
        offset,
      });
      setListings(page.items);
      setHasMore(page.has_more);

      if (page.items.length > 0 && !page.items.some((a) => a.agent_id === selectedAgentId)) {
        setSelectedAgentId(page.items[0].agent_id);
      }

      const capEntries = await Promise.all(
        page.items.slice(0, 6).map(async (agent) => {
          const [capsPage, leasesPage] = await Promise.all([
            aegisApi.getAgentCapabilities(agent.agent_id, 25, 0),
            aegisApi.getAgentLeases(agent.agent_id, 25, 0),
          ]);
          return {
            agent,
            capabilities: capsPage.items,
            leases: leasesPage.items,
          };
        }),
      );
      setCatalogRows(capEntries);
    } catch (err) {
      setError(err instanceof ApiError ? `${err.code}: ${err.message}` : "Failed to load agents");
    } finally {
      setLoading(false);
    }
  }, [
    connected,
    statusFilter,
    presenceFilter,
    capabilityFilter,
    ownerFilter,
    minRep,
    minStake,
    sortBy,
    direction,
    offset,
    selectedAgentId,
  ]);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  useEffect(() => {
    if (!connected || !selectedAgentId) {
      setAgentDetail(null);
      setAgentTrust(null);
      setAgentCaps([]);
      setAgentLeases([]);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    void Promise.all([
      aegisApi.getAgent(selectedAgentId),
      aegisApi.getAgentTrust(selectedAgentId),
      aegisApi.getAgentCapabilities(selectedAgentId, 50, 0),
      aegisApi.getAgentLeases(selectedAgentId, 50, 0),
    ])
      .then(([detail, trust, caps, leases]) => {
        if (cancelled) return;
        setAgentDetail(detail);
        setAgentTrust(trust);
        setAgentCaps(caps.items);
        setAgentLeases(leases.items);
      })
      .catch(() => {
        if (!cancelled) {
          setAgentDetail(null);
          setAgentTrust(null);
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, selectedAgentId]);

  const nowEpochMs = Date.now();
  const q = globalQuery.trim().toLowerCase();
  const filteredListings = q
    ? listings.filter(
        (a) =>
          a.agent_id.toLowerCase().includes(q) ||
          a.owner_id.toLowerCase().includes(q) ||
          a.status.toLowerCase().includes(q) ||
          a.active_scopes.some((sc) => sc.toLowerCase().includes(q)),
      )
    : listings;

  async function openAgentDrawer(agent: Listing) {
    setSelectedAgentId(agent.agent_id);
    if (!onInspectItem) return;
    if (agentDetail && agentDetail.agent_id === agent.agent_id) {
      onInspectItem({
        kind: "agent",
        listing: agent,
        detail: agentDetail,
        trust: agentTrust,
        caps: agentCaps,
        leases: agentLeases,
      });
      return;
    }
    try {
      const [detail, trust, caps, leases] = await Promise.all([
        aegisApi.getAgent(agent.agent_id),
        aegisApi.getAgentTrust(agent.agent_id),
        aegisApi.getAgentCapabilities(agent.agent_id, 50, 0),
        aegisApi.getAgentLeases(agent.agent_id, 50, 0),
      ]);
      onInspectItem({
        kind: "agent",
        listing: agent,
        detail,
        trust,
        caps: caps.items,
        leases: leases.items,
      });
    } catch {
      onInspectItem({ kind: "agent", listing: agent });
    }
  }

  return (
    <div className="space-y-6">
      <section className="aegis-glass p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(255,232,198,0.10)] pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-sm font-semibold text-[#e8e1dd]">
              <Shield className="h-4 w-4 text-[#f5b971]" />
              Agent Registry &amp; Identity Directory
            </h2>
            <p className="text-xs text-[#9f8e7e]">
              Server-derived lifecycle (`ACTIVE | PROBATION | QUARANTINED | REVOKED`) strictly
              decoupled from heartbeat presence (`ONLINE | BUSY | OFFLINE | DRAINING`).
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - limit))}
              className="rounded-lg border border-[rgba(255,232,198,0.12)] bg-[#141210]/80 px-2.5 py-1 text-[#d7c3b2] transition hover:border-[#f5b971]/45 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="font-mono tabular-nums text-[#9f8e7e]">offset={offset}</span>
            <button
              type="button"
              disabled={!hasMore || loading}
              onClick={() => setOffset(offset + limit)}
              className="rounded-lg border border-[rgba(255,232,198,0.12)] bg-[#141210]/80 px-2.5 py-1 text-[#d7c3b2] transition hover:border-[#f5b971]/45 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-7">
          <select
            aria-label="Filter by lifecycle status"
            value={statusFilter}
            onChange={(e) => {
              setOffset(0);
              setStatusFilter(e.target.value as Lifecycle | "");
            }}
            className="rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 px-2.5 py-1.5 text-xs text-[#e8e1dd]"
          >
            <option value="">All Lifecycles</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="PROBATION">PROBATION</option>
            <option value="QUARANTINED">QUARANTINED</option>
            <option value="REVOKED">REVOKED</option>
          </select>

          <select
            aria-label="Filter by availability"
            value={presenceFilter}
            onChange={(e) => {
              setOffset(0);
              setPresenceFilter(e.target.value as Presence | "");
            }}
            className="rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 px-2.5 py-1.5 text-xs text-[#e8e1dd]"
          >
            <option value="">All Presence</option>
            <option value="ONLINE">ONLINE</option>
            <option value="BUSY">BUSY</option>
            <option value="OFFLINE">OFFLINE</option>
            <option value="DRAINING">DRAINING</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#9f8e7e]" />
            <input
              type="text"
              placeholder="Capability (e.g. emit:claims)"
              value={capabilityFilter}
              onChange={(e) => {
                setOffset(0);
                setCapabilityFilter(e.target.value);
              }}
              className="w-full rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 py-1.5 pl-8 pr-2 text-xs text-[#e8e1dd] placeholder:text-[#9f8e7e]"
            />
          </div>

          <input
            type="text"
            placeholder="Owner ID filter"
            value={ownerFilter}
            onChange={(e) => {
              setOffset(0);
              setOwnerFilter(e.target.value);
            }}
            className="rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 px-2.5 py-1.5 text-xs text-[#e8e1dd] placeholder:text-[#9f8e7e]"
          />

          <input
            type="number"
            min={0}
            max={10000}
            placeholder="Min Rep (bp)"
            value={minRep}
            onChange={(e) => {
              setOffset(0);
              setMinRep(e.target.value);
            }}
            className="rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 px-2.5 py-1.5 text-xs text-[#e8e1dd] placeholder:text-[#9f8e7e]"
          />

          <input
            type="number"
            min={0}
            placeholder="Min Stake"
            value={minStake}
            onChange={(e) => {
              setOffset(0);
              setMinStake(e.target.value);
            }}
            className="rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 px-2.5 py-1.5 text-xs text-[#e8e1dd] placeholder:text-[#9f8e7e]"
          />

          <div className="flex gap-1.5">
            <select
              aria-label="Sort agents by"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="w-full rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#141210]/85 px-2 py-1.5 text-xs text-[#e8e1dd]"
            >
              <option value="agent_id">Sort: ID</option>
              <option value="reputation">Sort: Trust</option>
              <option value="available_stake">Sort: Stake</option>
              <option value="available_capacity">Sort: Capacity</option>
              <option value="workload">Sort: Workload</option>
            </select>
            <button
              type="button"
              onClick={() => setDirection((d) => (d === "asc" ? "desc" : "asc"))}
              className="rounded-xl border border-[rgba(255,232,198,0.12)] bg-[#1d1b19] px-2 font-mono text-xs text-[#d7c3b2]"
            >
              {direction.toUpperCase()}
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-xl border border-[#f87171]/45 bg-[#3a1614]/60 px-3 py-2 font-mono text-xs text-[#fecaca]">
            {error}
          </p>
        )}

        {!connected ? (
          <div className="mt-4 flex items-center justify-center rounded-xl border border-dashed border-[rgba(255,232,198,0.14)] bg-[#141210]/50 p-6 text-xs text-[#9f8e7e]">
            Standby mode · Registry Vault awaits live API uplink.
          </div>
        ) : filteredListings.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-[rgba(255,232,198,0.14)] p-6 text-center text-xs text-[#9f8e7e]">
            {loading ? "Loading agents..." : "No agents matched active registry filters."}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="aegis-glass-subtle overflow-x-auto lg:col-span-2">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[rgba(255,232,198,0.10)] bg-[#1d1b19]/80 text-[10px] uppercase tracking-wider text-[#9f8e7e]">
                  <tr>
                    <th className="px-3 py-2.5">Agent Identity</th>
                    <th className="px-3 py-2.5">Lifecycle / Presence</th>
                    <th className="px-3 py-2.5 text-right">Trust</th>
                    <th className="px-3 py-2.5 text-right">Stake</th>
                    <th className="px-3 py-2.5 text-right">Slots</th>
                    <th className="px-3 py-2.5 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(255,232,198,0.07)]">
                  {filteredListings.map((agent) => {
                    const selected = agent.agent_id === selectedAgentId;
                    return (
                      <tr
                        key={agent.agent_id}
                        onClick={() => setSelectedAgentId(agent.agent_id)}
                        className={`cursor-pointer transition-colors ${
                          selected ? "bg-[#f5b971]/10" : "hover:bg-[#1d1b19]/60"
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#e8e1dd]">{agent.agent_id}</div>
                          <div className="text-[10px] text-[#9f8e7e]">owner: {agent.owner_id}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {agent.active_scopes.slice(0, 3).map((sc) => (
                              <span
                                key={sc}
                                className="rounded-md bg-[#2c2927]/80 px-1.5 py-0.5 text-[10px] text-[#d7c3b2]"
                              >
                                {sc}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col items-start gap-1">
                            <LifecycleBadge status={agent.status} />
                            <PresenceBadge availability={agent.availability} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#f5b971]">
                          {agent.reputation} bp
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#34d399]">
                          {agent.available_stake}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#e8e1dd]">
                          {agent.workload}/{agent.maximum_concurrency}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            aria-label={`Inspect ${agent.agent_id} details`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void openAgentDrawer(agent);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#f5b971]/45 bg-[#f5b971]/12 px-2.5 py-1 text-[10px] font-medium text-[#ffddb8] transition hover:bg-[#f5b971]/22"
                          >
                            Details
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="aegis-glass-subtle p-4">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#d7c3b2]">
                  <KeyRound className="h-3.5 w-3.5 text-[#f5b971]" />
                  Identity Card Inspector
                </h3>
                {agentDetail && onInspectItem && (
                  <button
                    type="button"
                    onClick={() => {
                      const listing = listings.find((a) => a.agent_id === agentDetail.agent_id);
                      if (listing) {
                        onInspectItem({
                          kind: "agent",
                          listing,
                          detail: agentDetail,
                          trust: agentTrust,
                          caps: agentCaps,
                          leases: agentLeases,
                        });
                      }
                    }}
                    className="font-mono text-[10px] text-[#f5b971] hover:underline"
                  >
                    Open Drawer -&gt;
                  </button>
                )}
              </div>
              {detailLoading || !agentDetail ? (
                <p className="mt-4 text-xs text-[#9f8e7e]">
                  {detailLoading ? "Loading identity telemetry..." : "Select an agent row."}
                </p>
              ) : (
                <div className="mt-3 space-y-3 text-xs">
                  <div className="space-y-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[#9f8e7e]">Display Name</span>
                      <span className="text-[#e8e1dd]">{agentDetail.display_name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9f8e7e]">Ed25519 Key</span>
                      <span className="text-[#f5b971]">{shortHash(agentDetail.public_key_ed25519)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9f8e7e]">Key Epoch / Nonce</span>
                      <span className="tabular-nums text-[#e8e1dd]">
                        epoch #{agentDetail.key_epoch} · nonce #{agentDetail.last_accepted_nonce}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9f8e7e]">Stake (Locked / Total)</span>
                      <span className="tabular-nums text-[#34d399]">
                        {agentDetail.stake_locked} / {agentDetail.stake_total}
                      </span>
                    </div>
                    {agentTrust && (
                      <div className="flex justify-between">
                        <span className="text-[#9f8e7e]">Defects / Reviews</span>
                        <span className="tabular-nums text-[#fbbf24]">
                          {agentTrust.defect_count} defects · {agentTrust.verified_edge_count} verified
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="font-mono text-[11px] font-semibold text-[#d7c3b2]">
                      Capability Leases ({agentLeases.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {agentLeases.map((lease) => {
                        const revoked = lease.revoked_at !== null;
                        return (
                          <li
                            key={lease.lease_id}
                            className="flex items-center justify-between rounded-lg border border-[rgba(255,232,198,0.08)] bg-[#0b0a09]/85 px-2.5 py-1 font-mono text-[11px]"
                          >
                            <span className="text-[#e8e1dd]">{lease.allowed_scope}</span>
                            <span className={revoked ? "text-[#f87171]" : "text-[#34d399]"}>
                              {revoked ? "REVOKED" : `epoch ${lease.key_epoch}`}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div>
                    <p className="font-mono text-[11px] font-semibold text-[#d7c3b2]">
                      Declared Capabilities ({agentCaps.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {agentCaps.map((cap) => (
                        <li
                          key={cap.capability_id}
                          className="rounded-lg border border-[rgba(255,232,198,0.08)] bg-[#0b0a09]/85 px-2.5 py-1.5 font-mono text-[10px] text-[#d7c3b2]"
                        >
                          <div className="font-semibold text-[#f5b971]">{cap.capability_name}</div>
                          <div className="text-[#9f8e7e]">
                            in: {shortHash(cap.input_schema_hash)} · out:{" "}
                            {shortHash(cap.output_schema_hash)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="aegis-glass p-4">
        <div className="border-b border-[rgba(255,232,198,0.10)] pb-3">
          <h2 className="font-display flex items-center gap-2 text-sm font-semibold text-[#e8e1dd]">
            <Layers className="h-4 w-4 text-[#34d399]" />
            Capability Explorer
          </h2>
          <p className="text-xs text-[#9f8e7e]">
            Live schema hashes, granted scope bindings, and lease expiration indicators across
            visible agents.
          </p>
        </div>

        {!connected || catalogRows.length === 0 ? (
          <p className="mt-4 text-xs text-[#9f8e7e]">
            {connected
              ? "No declared capabilities indexed."
              : "Standby mode · awaiting capability schema index."}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[rgba(255,232,198,0.10)] text-[11px] text-[#9f8e7e]">
                <tr>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Capability</th>
                  <th className="py-2 pr-3">Input Schema Hash</th>
                  <th className="py-2 pr-3">Output Schema Hash</th>
                  <th className="py-2 pr-3">Lease Status</th>
                  <th className="py-2">Expires At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(255,232,198,0.07)]">
                {catalogRows.flatMap(({ agent, capabilities, leases }) =>
                  capabilities.map((cap) => {
                    const lease = leases.find((l) => l.allowed_scope === cap.capability_name);
                    const isRevoked = lease?.revoked_at !== null && lease !== undefined;
                    const isExpired = lease ? lease.expires_at < nowEpochMs : false;
                    return (
                      <tr key={cap.capability_id} className="text-[#e8e1dd] hover:bg-[#1d1b19]/60">
                        <td className="py-2 pr-3 font-semibold text-[#f5b971]">{agent.agent_id}</td>
                        <td className="py-2 pr-3">{cap.capability_name}</td>
                        <td className="py-2 pr-3 text-[#9f8e7e]">{shortHash(cap.input_schema_hash)}</td>
                        <td className="py-2 pr-3 text-[#9f8e7e]">
                          {shortHash(cap.output_schema_hash)}
                        </td>
                        <td className="py-2 pr-3">
                          {!lease ? (
                            <span className="text-[#9f8e7e]">UNLEASED</span>
                          ) : isRevoked ? (
                            <span className="text-[#f87171]">REVOKED</span>
                          ) : isExpired ? (
                            <span className="text-[#fbbf24]">EXPIRED</span>
                          ) : (
                            <span className="text-[#34d399]">VALID</span>
                          )}
                        </td>
                        <td className="py-2 tabular-nums text-[#9f8e7e]">
                          {lease ? formatMs(lease.expires_at) : "—"}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
