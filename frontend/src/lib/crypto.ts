import * as ed from "@noble/ed25519";

import { canonicalDigestBytes, canonicalDigestHex } from "./canonical";
import type { ActionEnvelope, OperatorEnvelope } from "./types";

function decodeBase64(b64: string): Uint8Array {
  const binary = globalThis.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return globalThis.btoa(binary);
}

export function parsePrivateSeed(secretInput: string): Uint8Array {
  const trimmed = secretInput.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) {
      out[i] = Number.parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  const raw = decodeBase64(trimmed);
  if (raw.length === 32) {
    return raw;
  }
  if (raw.length === 64) {
    return raw.slice(0, 32);
  }
  throw new Error("Ed25519 private seed must be 32-byte base64 or 64-char hex");
}

export async function signStatement(secretInput: string, statement: unknown): Promise<string> {
  const seed = parsePrivateSeed(secretInput);
  const digest = await canonicalDigestBytes(statement);
  const sig = await ed.signAsync(digest, seed);
  return encodeBase64(sig);
}

export async function signActionEnvelope<T extends Record<string, unknown>>(params: {
  privateKeyInput: string;
  agentId: string;
  keyEpoch: number;
  scope: string;
  nonce: number;
  taskId: string;
  action: string;
  payload: T;
  timestampMs?: number;
}): Promise<ActionEnvelope<T>> {
  const payloadHash = await canonicalDigestHex(params.payload);
  const body = {
    protocol: "aegismesh.action.v1" as const,
    agent_id: params.agentId,
    key_epoch: params.keyEpoch,
    scope: params.scope,
    nonce: params.nonce,
    timestamp_ms: params.timestampMs ?? Date.now(),
    task_id: params.taskId,
    payload_hash: payloadHash,
    action: params.action,
  };
  const signature = await signStatement(params.privateKeyInput, body);
  return { body, payload: params.payload, signature };
}

export async function signOperatorEnvelope<T extends Record<string, unknown>>(params: {
  privateKeyInput: string;
  operatorId: string;
  nonce: number;
  action:
    | "kill_agent"
    | "freeze_network"
    | "unfreeze_network"
    | "recompute_trust"
    | "slash_agent";
  targetId: string;
  payload: T;
  timestampMs?: number;
}): Promise<OperatorEnvelope<T>> {
  const payloadHash = await canonicalDigestHex(params.payload);
  const body = {
    protocol: "aegismesh.operator.v1" as const,
    operator_id: params.operatorId,
    nonce: params.nonce,
    timestamp_ms: params.timestampMs ?? Date.now(),
    action: params.action,
    target_id: params.targetId,
    payload_hash: payloadHash,
  };
  const signature = await signStatement(params.privateKeyInput, body);
  return { body, payload: params.payload, signature };
}

