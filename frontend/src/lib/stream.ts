"use client";

import { useEffect, useRef, useState } from "react";

import { getApiOrigin } from "./api";
import type { EventView } from "./types";

export type StreamStatus = "connecting" | "live" | "reconnecting" | "disconnected";

export function parseLedgerEventFrame(rawData: string): EventView | null {
  try {
    const parsed = JSON.parse(rawData) as Partial<EventView>;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.sequence_number !== "number" ||
      !Number.isInteger(parsed.sequence_number) ||
      typeof parsed.event_type !== "string" ||
      typeof parsed.event_hash !== "string" ||
      typeof parsed.previous_hash !== "string" ||
      typeof parsed.payload_hash !== "string" ||
      typeof parsed.timestamp !== "number"
    ) {
      return null;
    }
    return {
      sequence_number: parsed.sequence_number,
      event_hash: parsed.event_hash,
      event_type: parsed.event_type,
      actor_id: typeof parsed.actor_id === "string" ? parsed.actor_id : null,
      task_id: typeof parsed.task_id === "string" ? parsed.task_id : null,
      previous_hash: parsed.previous_hash,
      payload_hash: parsed.payload_hash,
      metadata:
        parsed.metadata && typeof parsed.metadata === "object"
          ? (parsed.metadata as Record<string, string | number>)
          : {},
      timestamp: parsed.timestamp,
    };
  } catch {
    return null;
  }
}

export function useLedgerStream(options: {
  enabled: boolean;
  initialEvents?: EventView[];
  afterSequence?: number;
}) {
  const { enabled, afterSequence = 0 } = options;
  const [status, setStatus] = useState<StreamStatus>(enabled ? "connecting" : "disconnected");
  const [events, setEvents] = useState<EventView[]>(options.initialEvents ?? []);
  const [malformedCount, setMalformedCount] = useState(0);
  const [lastHeartbeatSeq, setLastHeartbeatSeq] = useState<number | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cursorRef = useRef(afterSequence);

  useEffect(() => {
    cursorRef.current = Math.max(cursorRef.current, afterSequence);
  }, [afterSequence]);

  useEffect(() => {
    if (options.initialEvents && options.initialEvents.length > 0) {
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => e.sequence_number));
        const merged = [...prev];
        for (const item of options.initialEvents ?? []) {
          if (!seen.has(item.sequence_number)) {
            seen.add(item.sequence_number);
            merged.push(item);
          }
        }
        return merged.sort((a, b) => b.sequence_number - a.sequence_number).slice(0, 120);
      });
      const maxSeq = Math.max(...options.initialEvents.map((e) => e.sequence_number));
      cursorRef.current = Math.max(cursorRef.current, maxSeq);
    }
  }, [options.initialEvents]);

  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") {
      setStatus("disconnected");
      return;
    }

    let cancelled = false;
    let source: EventSource | null = null;
    let backoffMs = 1000;

    const connect = () => {
      if (cancelled) return;
      setStatus((prev) => (prev === "live" ? "live" : "connecting"));
      const origin = getApiOrigin();
      const url = `${origin}/api/v1/ledger/stream?after_sequence=${cursorRef.current}`;
      source = new EventSource(url);

      source.onopen = () => {
        if (cancelled) return;
        backoffMs = 1000;
        setStatus("live");
      };

      source.addEventListener("ledger", (msg) => {
        if (cancelled) return;
        const parsed = parseLedgerEventFrame((msg as MessageEvent<string>).data);
        if (!parsed) {
          setMalformedCount((c) => c + 1);
          return;
        }
        cursorRef.current = Math.max(cursorRef.current, parsed.sequence_number);
        setEvents((prev) => {
          if (prev.some((e) => e.sequence_number === parsed.sequence_number)) return prev;
          return [parsed, ...prev].slice(0, 120);
        });
      });

      source.addEventListener("heartbeat", (msg) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse((msg as MessageEvent<string>).data) as {
            sequence_number?: unknown;
          };
          if (typeof payload.sequence_number === "number") {
            setLastHeartbeatSeq(payload.sequence_number);
          }
          setStatus("live");
        } catch {
          setMalformedCount((c) => c + 1);
        }
      });

      source.onerror = () => {
        if (cancelled) return;
        source?.close();
        source = null;
        setStatus("reconnecting");
        retryTimerRef.current = setTimeout(() => {
          backoffMs = Math.min(backoffMs * 2, 10000);
          connect();
        }, backoffMs);
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      source?.close();
    };
  }, [enabled]);

  return { status, events, malformedCount, lastHeartbeatSeq };
}

