function assertCanonicalValue(value: unknown, depth = 0): void {
  if (depth > 32) {
    throw new Error("JSON nesting exceeds AegisMesh limit of 32");
  }
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return;
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      throw new Error("AegisMesh canonical JSON permits safe integers only");
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertCanonicalValue(item, depth + 1);
    }
    return;
  }
  if (typeof value === "object") {
    for (const val of Object.values(value as Record<string, unknown>)) {
      assertCanonicalValue(val, depth + 1);
    }
    return;
  }
  throw new Error("Unsupported canonical JSON value");
}

function serializeSorted(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => serializeSorted(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys.map((key) => `${JSON.stringify(key)}:${serializeSorted(obj[key])}`);
  return `{${entries.join(",")}}`;
}

export function canonicalJson(value: unknown): string {
  assertCanonicalValue(value);
  return serializeSorted(value);
}

export async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return new Uint8Array(digest);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function canonicalDigestHex(value: unknown): Promise<string> {
  const encoded = new TextEncoder().encode(canonicalJson(value));
  return bytesToHex(await sha256Bytes(encoded));
}

export async function canonicalDigestBytes(value: unknown): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(canonicalJson(value));
  return sha256Bytes(encoded);
}

