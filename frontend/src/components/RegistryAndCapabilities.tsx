"use client";

import { KeyRound, Layers, Search, Shield } from "lucide-react";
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
import { formatMs, LifecycleBadge, PresenceBadge, shortHash } from "./StatusBadges";

interface RegistryAndCapabilitiesProps {
  connected: boolean;
  onSelectAgentId?: (agentId: string) => void;
}

interface AgentCapabilitiesEntry {
  agent: Listing;
  capabilities: CapabilityView[];
  leases: LeaseView[];
}

export function RegistryAndCapabilities({ connected }: RegistryAndCapabilitiesProps) {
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

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-800 bg-[#0d131f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Shield className="h-4 w-4 text-cyan-400" />
              Agent Registry & Identity Cards
            </h2>
            <p className="text-xs text-slate-400">
              Server-derived lifecycle (`ACTIVE | PROBATION | QUARANTINED | REVOKED`) stays separate
              from heartbeat presence (`ONLINE | BUSY | OFFLINE | DRAINING`).
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - limit))}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="font-mono text-slate-400">offset={offset}</span>
            <button
              type="button"
              disabled={!hasMore || loading}
              onClick={() => setOffset(offset + limit)}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300 disabled:opacity-40"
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
            className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 text-xs text-slate-200"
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
            className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="">All Presence</option>
            <option value="ONLINE">ONLINE</option>
            <option value="BUSY">BUSY</option>
            <option value="OFFLINE">OFFLINE</option>
            <option value="DRAINING">DRAINING</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              placeholder="Capability (e.g. emit:claims)"
              value={capabilityFilter}
              onChange={(e) => {
                setOffset(0);
                setCapabilityFilter(e.target.value);
              }}
              className="w-full rounded border border-slate-700 bg-[#06090f] py-1.5 pl-8 pr-2 text-xs text-slate-200 placeholder:text-slate-500"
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
            className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500"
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
            className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500"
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
            className="rounded border border-slate-700 bg-[#06090f] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500"
          />

          <div className="flex gap-1.5">
            <select
              aria-label="Sort agents by"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="w-full rounded border border-slate-700 bg-[#06090f] px-2 py-1.5 text-xs text-slate-200"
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
              className="rounded border border-slate-700 bg-slate-900 px-2 font-mono text-xs text-slate-300"
            >
              {direction.toUpperCase()}
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 font-mono text-xs text-rose-300">
            {error}
          </p>
        )}

        {!connected ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            Disconnected / No Data — connect backend to inspect agent identities.
          </p>
        ) : listings.length === 0 ? (
          <p className="mt-4 rounded border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            {loading ? "Loading agents..." : "No agents matched active registry filters."}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-2">
              {listings.map((agent) => {
                const selected = agent.agent_id === selectedAgentId;
                return (
                  <button
                    key={agent.agent_id}
                    type="button"
                    onClick={() => setSelectedAgentId(agent.agent_id)}
                    className={`rounded-lg border p-3 text-left transition ${
                      selected
                        ? "border-cyan-500 bg-[#121b2b]"
                        : "border-slate-800 bg-[#080d16] hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-semibold text-slate-100">
                          {agent.agent_id}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">owner: {agent.owner_id}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <LifecycleBadge status={agent.status} />
                        <PresenceBadge availability={agent.availability} />
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-800/80 pt-2 font-mono text-[11px]">
                      <div>
                        <span className="text-slate-500">TRUST</span>
                        <p className="text-cyan-300">{agent.reputation} bp</p>
                      </div>
                      <div>
                        <span className="text-slate-500">FREE STAKE</span>
                        <p className="text-emerald-300">{agent.available_stake}</p>
                      </div>
                      <div>
                        <span className="text-slate-500">SLOTS</span>
                        <p className="text-slate-200">
                          {agent.workload}/{agent.maximum_concurrency}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {agent.active_scopes.slice(0, 4).map((sc) => (
                        <span
                          key={sc}
                          className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                        >
                          {sc}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#080d16] p-3.5">
              <h3 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-300">
                <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
                Identity Card Inspector
              </h3>
              {detailLoading || !agentDetail ? (
                <p className="mt-4 text-xs text-slate-400">
                  {detailLoading ? "Loading identity telemetry..." : "Select an agent card."}
                </p>
              ) : (
                <div className="mt-3 space-y-3 text-xs">
                  <div className="space-y-1 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Display Name</span>
                      <span className="text-slate-200">{agentDetail.display_name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Ed25519 Key</span>
                      <span className="text-cyan-300">{shortHash(agentDetail.public_key_ed25519)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Key Epoch / Nonce</span>
                      <span className="text-slate-200">
                        epoch #{agentDetail.key_epoch} · nonce #{agentDetail.last_accepted_nonce}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Stake (Locked / Total)</span>
                      <span className="text-emerald-300">
                        {agentDetail.stake_locked} / {agentDetail.stake_total}
                      </span>
                    </div>
                    {agentTrust && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Defects / Reviews</span>
                        <span className="text-amber-300">
                          {agentTrust.defect_count} defects · {agentTrust.verified_edge_count} verified
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="font-mono text-[11px] font-semibold text-slate-400">
                      Capability Leases ({agentLeases.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {agentLeases.map((lease) => {
                        const revoked = lease.revoked_at !== null;
                        return (
                          <li
                            key={lease.lease_id}
                            className="flex items-center justify-between rounded border border-slate-800 bg-[#0d131f] px-2 py-1 font-mono text-[11px]"
                          >
                            <span className="text-slate-200">{lease.allowed_scope}</span>
                            <span
                              className={
                                revoked ? "text-rose-400" : "text-emerald-400"
                              }
                            >
                              {revoked ? "REVOKED" : `epoch ${lease.key_epoch}`}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div>
                    <p className="font-mono text-[11px] font-semibold text-slate-400">
                      Declared Capabilities ({agentCaps.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {agentCaps.map((cap) => (
                        <li
                          key={cap.capability_id}
                          className="rounded border border-slate-800 bg-[#0d131f] px-2 py-1 font-mono text-[10px] text-slate-300"
                        >
                          <div className="font-semibold text-cyan-300">{cap.capability_name}</div>
                          <div className="text-slate-500">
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

      <section className="rounded-lg border border-slate-800 bg-[#0d131f] p-4">
        <div className="border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Layers className="h-4 w-4 text-emerald-400" />
            Capability Explorer
          </h2>
          <p className="text-xs text-slate-400">
            Live schema hashes, granted scope bindings, and lease expiration indicators across visible
            agents.
          </p>
        </div>

        {!connected || catalogRows.length === 0 ? (
          <p className="mt-4 text-xs text-slate-400">
            {connected ? "No declared capabilities indexed." : "Disconnected / No Data"}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-slate-800 text-[11px] text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Capability</th>
                  <th className="py-2 pr-3">Input Schema Hash</th>
                  <th className="py-2 pr-3">Output Schema Hash</th>
                  <th className="py-2 pr-3">Lease Status</th>
                  <th className="py-2">Expires At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {catalogRows.flatMap(({ agent, capabilities, leases }) =>
                  capabilities.map((cap) => {
                    const lease = leases.find((l) => l.allowed_scope === cap.capability_name);
                    const isRevoked = lease?.revoked_at !== null && lease !== undefined;
                    const isExpired = lease ? lease.expires_at < nowEpochMs : false;
                    return (
                      <tr key={cap.capability_id} className="text-slate-200">
                        <td className="py-2 pr-3 font-semibold text-cyan-300">{agent.agent_id}</td>
                        <td className="py-2 pr-3">{cap.capability_name}</td>
                        <td className="py-2 pr-3 text-slate-400">{shortHash(cap.input_schema_hash)}</td>
                        <td className="py-2 pr-3 text-slate-400">
                          {shortHash(cap.output_schema_hash)}
                        </td>
                        <td className="py-2 pr-3">
                          {!lease ? (
                            <span className="text-slate-500">UNLEASED</span>
                          ) : isRevoked ? (
                            <span className="text-rose-400">REVOKED</span>
                          ) : isExpired ? (
                            <span className="text-amber-400">EXPIRED</span>
                          ) : (
                            <span className="text-emerald-400">VALID</span>
                          )}
                        </td>
                        <td className="py-2 text-slate-400">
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
