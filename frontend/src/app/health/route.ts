import type { NextRequest } from "next/server";

import { proxyToBackend } from "@/lib/serverProxy";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  return proxyToBackend(request, "/health");
}

