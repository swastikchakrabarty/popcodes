import { type NextRequest, NextResponse } from "next/server";

export function resolveBackendOrigin(): string {
  return (process.env.AEGIS_API_ORIGIN ?? "http://127.0.0.1:8000").replace(/\/$/, "");
}

export async function proxyToBackend(request: NextRequest, upstreamPath: string): Promise<Response> {
  const target = `${resolveBackendOrigin()}${upstreamPath}${request.nextUrl.search}`;
  const headers = new Headers();
  for (const name of ["content-type", "accept", "last-event-id"]) {
    const val = request.headers.get(name);
    if (val) headers.set(name, val);
  }

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.arrayBuffer();
  }

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
    });

    const outHeaders = new Headers();
    for (const name of ["content-type", "cache-control", "x-request-id", "x-accel-buffering"]) {
      const val = upstream.headers.get(name);
      if (val) outHeaders.set(name, val);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "upstream_unreachable",
          message: err instanceof Error ? err.message : "Backend API unreachable",
        },
        request_id: "proxy",
      },
      { status: 502 },
    );
  }
}

