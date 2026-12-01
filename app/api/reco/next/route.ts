import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { nextReco, PLAYLIST_PREFIX } from "@/lib/reco";
import { seedName } from "@/lib/playlistSeed";
import { RateLimitError } from "@/lib/spotify";
import { recoSource } from "@/lib/deezer";
import { debug, warn } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // Mode « Enrichis ma playlist » : ?playlist=<id Spotify> (prioritaire sur le style).
  const pl = req.nextUrl.searchParams.get("playlist")?.trim();
  const style = pl && /^[A-Za-z0-9]{10,40}$/.test(pl) ? `${PLAYLIST_PREFIX}${pl}` : req.nextUrl.searchParams.get("style")?.trim().slice(0, 60) || undefined;
  const t0 = Date.now();
  debug("api", `GET /api/reco/next style=${style ?? "(pour toi)"}`);
  const token = await getAccessToken().catch((e) => { warn("api", "jeton Spotify illisible :", e instanceof Error ? e.message : e); return null; });
  if (!token) { warn("api", "/api/reco/next : non connecté (cookie Spotify absent ou expiré)"); return NextResponse.json({ error: "non connecté" }, { status: 401 }); }
  try {
    const reco = await nextReco(token, style);
    const { source } = recoSource();
    debug("api", `/api/reco/next → ${reco ? "1 titre" : "aucun titre"} via ${source} (${Date.now() - t0} ms)`);
    return NextResponse.json({ reco, source, playlistName: pl ? seedName(pl) : undefined });
  } catch (e) {
    if (e instanceof RateLimitError) { warn("api", `/api/reco/next → pause Spotify ${e.retryAfter} s`); return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 }); }
    console.error("[api] /api/reco/next → erreur :", e instanceof Error ? e.stack ?? e.message : e);
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
