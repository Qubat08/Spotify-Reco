// Ajoute des titres (par défaut : tous tes coups de cœur) à la destination choisie, sans doublon.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { RateLimitError } from "@/lib/spotify";
import { addToTarget, ScopeError, type AddTrack } from "@/lib/targets";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté", reconnect: true }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { target?: string; newName?: string; tracks?: AddTrack[] } | null;
  if (!body || (!body.target && !body.newName?.trim())) return NextResponse.json({ error: "destination manquante" }, { status: 400 });
  const tracks = Array.isArray(body.tracks)
    ? body.tracks.filter((t) => t && typeof t.id === "string" && typeof t.name === "string").slice(0, 200)
    : undefined;
  try {
    return NextResponse.json(await addToTarget(token, { id: body.target, newName: body.newName }, tracks));
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 });
    // Trace côté serveur (statut et raison Spotify, jamais le jeton) pour pouvoir diagnostiquer.
    console.error(`[ajout] destination=${body.target ?? "(nouvelle)"} titres=${tracks?.length ?? "tous les coups de cœur"} :`, e instanceof Error ? e.stack ?? e.message : e);
    return NextResponse.json({ error: e instanceof Error ? e.message.replace(/^Error: /, "") : String(e), reconnect: e instanceof ScopeError }, { status: 500 });
  }
}
