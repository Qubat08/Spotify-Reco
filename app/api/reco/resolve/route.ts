// Retrouve une carte Deezer sur Spotify, à la demande (« Écouter en entier », ajout à une playlist).
// Une recherche au plus par titre, gardée sur disque (y compris « introuvable »).
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { resolveReco, SpotifyDownError, type Reco } from "@/lib/reco";
import { RateLimitError } from "@/lib/spotify";
import { debug, warn } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { track?: Reco } | null;
  const t = body?.track;
  if (!t?.id || typeof t.name !== "string" || typeof t.artist !== "string") return NextResponse.json({ error: "titre manquant" }, { status: 400 });
  try {
    const reco = await resolveReco(t, token);
    debug("api", `/api/reco/resolve « ${t.artist} — ${t.name} » → ${reco ? `trouvé (${reco.id})` : "introuvable sur Spotify"}`);
    return NextResponse.json(reco ? { reco } : { notFound: true });
  } catch (e) {
    if (e instanceof RateLimitError) { warn("api", `/api/reco/resolve → recherche Spotify en pause ${e.retryAfter} s`); return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 }); }
    if (e instanceof SpotifyDownError) return NextResponse.json({ error: e.message }, { status: 503 });
    console.error("[api] /api/reco/resolve → erreur :", e instanceof Error ? e.stack ?? e.message : e);
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
