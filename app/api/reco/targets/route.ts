// Liste des destinations possibles pour tes coups de cœur : titres likés + tes playlists.
import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { RateLimitError } from "@/lib/spotify";
import { listTargets, ScopeError } from "@/lib/targets";

export const dynamic = "force-dynamic";

export async function GET() {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté", reconnect: true }, { status: 401 });
  try {
    return NextResponse.json({ targets: await listTargets(token) });
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 });
    console.error("[playlists]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: String(e), reconnect: e instanceof ScopeError }, { status: 500 });
  }
}
