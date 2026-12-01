// Enregistre « j'aime / j'aime pas » (ou « passer ») et renvoie la découverte suivante.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { nextReco, PLAYLIST_PREFIX, type Reco } from "@/lib/reco";
import { updateFeedback } from "@/lib/feedback";
import { recordHistory } from "@/lib/history";
import { RateLimitError } from "@/lib/spotify";
import { recoSource } from "@/lib/deezer";
import { debug, warn } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { track?: Reco; liked?: boolean | null; style?: string; playlist?: string; playlistName?: string } | null;
  const t = body?.track;
  if (!body || !t?.id || typeof t.name !== "string") return NextResponse.json({ error: "titre manquant" }, { status: 400 });

  const t0 = Date.now();
  debug("api", `POST /api/reco/feedback « ${t.artist} — ${t.name} » → ${body.liked === true ? "j'aime" : body.liked === false ? "j'aime pas" : "passer"}`);
  const pl = typeof body.playlist === "string" && /^[A-Za-z0-9]{10,40}$/.test(body.playlist) ? body.playlist : null;
  const style = pl ? `${PLAYLIST_PREFIX}${pl}` : typeof body.style === "string" && body.style.trim() ? body.style.trim().slice(0, 60) : undefined;
  let likes = 0;
  // Historique : les trois réponses, « passer » compris (aucun appel Spotify).
  const styleName = pl && typeof body.playlistName === "string" ? body.playlistName.slice(0, 100) : undefined;
  void recordHistory([{ action: body.liked === true ? "like" : body.liked === false ? "dislike" : "skip",
    id: t.id, name: t.name, artist: t.artist, image: t.image ?? null, url: t.url, why: t.why ?? "", style, styleName, at: new Date().toISOString() }]);
  if (typeof body.liked === "boolean") { // null = « passer » : rien n'est enregistré
    const f = await updateFeedback((f) => {
      f.answers = f.answers.filter((a) => a.id !== t.id);
      f.answers.unshift({
        id: t.id, name: t.name, artist: t.artist, image: t.image ?? null, url: t.url,
        liked: body.liked as boolean, why: t.why ?? "", style, at: new Date().toISOString(),
      });
    });
    likes = f.answers.filter((a) => a.liked).length;
  }
  try {
    const reco = await nextReco(token, style);
    const { source } = recoSource();
    debug("api", `/api/reco/feedback → ${reco ? "1 titre" : "aucun titre"} via ${source} (${Date.now() - t0} ms)`);
    return NextResponse.json({ reco, likes, source });
  } catch (e) {
    if (e instanceof RateLimitError) { warn("api", `/api/reco/feedback → pause Spotify ${e.retryAfter} s`); return NextResponse.json({ error: e.message, retryAfter: e.retryAfter, likes }, { status: 429 }); }
    console.error("[api] /api/reco/feedback → erreur :", e instanceof Error ? e.stack ?? e.message : e);
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
