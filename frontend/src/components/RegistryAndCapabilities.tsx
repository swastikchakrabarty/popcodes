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
  const limit = 10;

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
        page.items.slice(0, 8).map(async (agent) => {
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
    <div className="space-y-5">
      <section className="aegis-bay p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6]/10 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-semibold text-[#EEF2F6]">
              <Shield className="h-4 w-4 text-[#C7A978]" />
              Agent Registry &amp; Identity Directory
            </h2>
            <p className="text-sm text-[#9AA4B2]">
              Server-derived lifecycle (`ACTIVE | PROBATION | QUARANTINED | REVOKED`) decoupled from
              heartbeat presence (`ONLINE | BUSY | OFFLINE | DRAINING`).
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - limit))}
              className="rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 text-[#EEF2F6] hover:border-[#E4C491] disabled:opacity-40"
            >
              Prev
            </button>
            <span className="font-mono tabular-nums text-[#9AA4B2]">offset={offset}</span>
            <button
              type="button"
              disabled={!hasMore || loading}
              onClick={() => setOffset(offset + limit)}
              className="rounded border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 py-1 text-[#EEF2F6] hover:border-[#E4C491] disabled:opacity-40"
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
            className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6]"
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
            className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6]"
          >
            <option value="">All Presence</option>
            <option value="ONLINE">ONLINE</option>
            <option value="BUSY">BUSY</option>
            <option value="OFFLINE">OFFLINE</option>
            <option value="DRAINING">DRAINING</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#9AA4B2]" />
            <input
              type="text"
              placeholder="Capability"
              value={capabilityFilter}
              onChange={(e) => {
                setOffset(0);
                setCapabilityFilter(e.target.value);
              }}
              className="w-full rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] py-1.5 pl-8 pr-2 text-sm text-[#EEF2F6] placeholder:text-[#9AA4B2]"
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
            className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6] placeholder:text-[#9AA4B2]"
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
            className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6] placeholder:text-[#9AA4B2]"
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
            className="rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2.5 py-1.5 text-sm text-[#EEF2F6] placeholder:text-[#9AA4B2]"
          />

          <div className="flex gap-1.5">
            <select
              aria-label="Sort agents by"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="w-full rounded-lg border border-[#EEF2F6]/15 bg-[#0B0D10] px-2 py-1.5 text-sm text-[#EEF2F6]"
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
              className="rounded-lg border border-[#C7A978]/35 bg-[#0B0D10] px-2.5 font-mono text-xs text-[#E4C491]"
            >
              {direction.toUpperCase()}
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded border border-[#EF4444]/45 bg-[#93000A]/30 px-3 py-2 font-mono text-xs text-[#FFB4AB]">
            {error}
          </p>
        )}

        {!connected ? (
          <div className="mt-4 flex items-center justify-center rounded border border-dashed border-[#EEF2F6]/15 bg-[#0B0D10] p-6 text-sm text-[#9AA4B2]">
            Standby mode · Registry Vault awaits live API uplink.
          </div>
        ) : filteredListings.length === 0 ? (
          <p className="mt-4 rounded border border-dashed border-[#EEF2F6]/15 p-6 text-center text-sm text-[#9AA4B2]">
            {loading ? "Loading agents..." : "No agents matched active registry filters."}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="aegis-well overflow-x-auto lg:col-span-2">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#EEF2F6]/10 bg-[#1F242B] text-xs uppercase tracking-wider text-[#9AA4B2]">
                  <tr>
                    <th className="px-3 py-2.5">Agent Identity</th>
                    <th className="px-3 py-2.5">Lifecycle / Presence</th>
                    <th className="px-3 py-2.5 text-right">Trust</th>
                    <th className="px-3 py-2.5 text-right">Stake</th>
                    <th className="px-3 py-2.5 text-right">Slots</th>
                    <th className="px-3 py-2.5 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]/8">
                  {filteredListings.map((agent) => {
                    const selected = agent.agent_id === selectedAgentId;
                    return (
                      <tr
                        key={agent.agent_id}
                        onClick={() => setSelectedAgentId(agent.agent_id)}
                        className={`cursor-pointer transition-colors ${
                          selected ? "bg-[#C7A978]/12" : "hover:bg-[#1F242B]"
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#EEF2F6]">{agent.agent_id}</div>
                          <div className="text-[#9AA4B2]">owner: {agent.owner_id}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {agent.active_scopes.slice(0, 3).map((sc) => (
                              <span
                                key={sc}
                                className="rounded bg-[#171B20] px-1.5 py-0.5 text-[#9AA4B2]"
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
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#E4C491]">
                          {agent.reputation} bp
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#34D399]">
                          {agent.available_stake}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#EEF2F6]">
                          {agent.workload}/{agent.maximum_concurrency}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            aria-label={`View details ${agent.agent_id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void openAgentDrawer(agent);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-[#C7A978]/40 bg-[#0B0D10] px-2.5 py-1 text-xs font-medium text-[#E4C491] transition hover:border-[#E4C491]"
                          >
                            View details
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="aegis-well p-4">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
                  <KeyRound className="h-3.5 w-3.5 text-[#C7A978]" />
                  Identity Card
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
                    className="font-mono text-xs text-[#E4C491] hover:underline"
                  >
                    Open Drawer -&gt;
                  </button>
                )}
              </div>
              {detailLoading || !agentDetail ? (
                <p className="mt-4 text-sm text-[#9AA4B2]">
                  {detailLoading ? "Loading identity telemetry..." : "Select an agent row."}
                </p>
              ) : (
                <div className="mt-3 space-y-3 text-sm">
                  <div className="space-y-1.5 font-mono text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#9AA4B2]">Display Name</span>
                      <span className="text-[#EEF2F6]">{agentDetail.display_name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9AA4B2]">Ed25519 Key</span>
                      <span className="text-[#E4C491]">{shortHash(agentDetail.public_key_ed25519)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9AA4B2]">Key Epoch / Nonce</span>
                      <span className="tabular-nums text-[#EEF2F6]">
                        epoch #{agentDetail.key_epoch} · nonce #{agentDetail.last_accepted_nonce}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9AA4B2]">Stake (Locked / Total)</span>
                      <span className="tabular-nums text-[#34D399]">
                        {agentDetail.stake_locked} / {agentDetail.stake_total}
                      </span>
                    </div>
                    {agentTrust && (
                      <div className="flex justify-between">
                        <span className="text-[#9AA4B2]">Defects / Reviews</span>
                        <span className="tabular-nums text-[#F59E0B]">
                          {agentTrust.defect_count} defects · {agentTrust.verified_edge_count} verified
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="font-mono text-xs font-semibold text-[#9AA4B2]">
                      Capability Leases ({agentLeases.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {agentLeases.map((lease) => {
                        const revoked = lease.revoked_at !== null;
                        return (
                          <li
                            key={lease.lease_id}
                            className="flex items-center justify-between rounded border border-[#EEF2F6]/10 bg-[#171B20] px-2.5 py-1 font-mono text-xs"
                          >
                            <span className="text-[#EEF2F6]">{lease.allowed_scope}</span>
                            <span className={revoked ? "text-[#EF4444]" : "text-[#34D399]"}>
                              {revoked ? "REVOKED" : `epoch ${lease.key_epoch}`}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div>
                    <p className="font-mono text-xs font-semibold text-[#9AA4B2]">
                      Declared Capabilities ({agentCaps.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {agentCaps.map((cap) => (
                        <li
                          key={cap.capability_id}
                          className="rounded border border-[#EEF2F6]/10 bg-[#171B20] px-2.5 py-1.5 font-mono text-xs text-[#9AA4B2]"
                        >
                          <div className="font-semibold text-[#C7A978]">{cap.capability_name}</div>
                          <div>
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

      <section className="aegis-bay p-4">
        <div className="border-b border-[#EEF2F6]/10 pb-3">
          <h2 className="font-display flex items-center gap-2 text-lg font-semibold text-[#EEF2F6]">
            <Layers className="h-4 w-4 text-[#34D399]" />
            Capability Explorer
          </h2>
          <p className="text-sm text-[#9AA4B2]">
            Live schema digests, granted scope bindings, and lease expiration indicators across visible
            agents.
          </p>
        </div>

        {!connected || catalogRows.length === 0 ? (
          <p className="mt-4 text-sm text-[#9AA4B2]">
            {connected
              ? "No declared capabilities indexed."
              : "Standby mode · awaiting capability schema index."}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#EEF2F6]/10 text-[#9AA4B2]">
                <tr>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Capability</th>
                  <th className="py-2 pr-3">Input Schema Hash</th>
                  <th className="py-2 pr-3">Output Schema Hash</th>
                  <th className="py-2 pr-3">Lease Status</th>
                  <th className="py-2">Expires At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]/8">
                {catalogRows.flatMap(({ agent, capabilities, leases }) =>
                  capabilities.map((cap) => {
                    const lease = leases.find((l) => l.allowed_scope === cap.capability_name);
                    const isRevoked = lease?.revoked_at !== null && lease !== undefined;
                    const isExpired = lease ? lease.expires_at < nowEpochMs : false;
                    return (
                      <tr key={cap.capability_id} className="text-[#EEF2F6] hover:bg-[#1F242B]">
                        <td className="py-2 pr-3 font-semibold text-[#E4C491]">{agent.agent_id}</td>
                        <td className="py-2 pr-3">{cap.capability_name}</td>
                        <td className="py-2 pr-3 text-[#9AA4B2]">{shortHash(cap.input_schema_hash)}</td>
                        <td className="py-2 pr-3 text-[#9AA4B2]">
                          {shortHash(cap.output_schema_hash)}
                        </td>
                        <td className="py-2 pr-3">
                          {!lease ? (
                            <span className="text-[#9AA4B2]">UNLEASED</span>
                          ) : isRevoked ? (
                            <span className="text-[#EF4444]">REVOKED</span>
                          ) : isExpired ? (
                            <span className="text-[#F59E0B]">EXPIRED</span>
                          ) : (
                            <span className="text-[#34D399]">VALID</span>
                          )}
                        </td>
                        <td className="py-2 tabular-nums text-[#9AA4B2]">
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
