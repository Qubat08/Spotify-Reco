// Enregistre « j'aime / j'aime pas » (ou « passer ») et renvoie la découverte suivante.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { nextReco, resolveReco, PLAYLIST_PREFIX, DZ_PREFIX, SpotifyDownError, type Reco } from "@/lib/reco";
import { updateFeedback } from "@/lib/feedback";
import { recordHistory } from "@/lib/history";
import { RateLimitError } from "@/lib/spotify";
import { recoSource } from "@/lib/deezer";
import { debug, warn } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { track?: Reco; liked?: boolean | null; style?: string; playlist?: string; playlistName?: string; next?: boolean } | null;
  let t = body?.track;
  if (!body || !t?.id || typeof t.name !== "string" || typeof t.artist !== "string") return NextResponse.json({ error: "titre manquant" }, { status: 400 });

  const t0 = Date.now();
  debug("api", `POST /api/reco/feedback « ${t.artist} — ${t.name} » → ${body.liked === true ? "j'aime" : body.liked === false ? "j'aime pas" : "passer"}`);
  const pl = typeof body.playlist === "string" && /^[A-Za-z0-9]{10,40}$/.test(body.playlist) ? body.playlist : null;
  const style = pl ? `${PLAYLIST_PREFIX}${pl}` : typeof body.style === "string" && body.style.trim() ? body.style.trim().slice(0, 60) : undefined;
  let likes = 0;
  // « J'aime » sur une carte Deezer : on retrouve le titre sur Spotify (il faut son id pour l'ajouter à une playlist).
  // Introuvable → la carte est écartée sans être enregistrée comme aimée.
  let notFound = false;
  if (body.liked === true && t.id.startsWith(DZ_PREFIX)) {
    try {
      const r = await resolveReco(t, token);
      if (r) t = { ...r, why: t.why ?? "" }; else notFound = true;
    } catch (e) {
      if (e instanceof RateLimitError) { warn("api", `/api/reco/feedback → recherche Spotify en pause ${e.retryAfter} s (j'aime non enregistré)`); return NextResponse.json({ error: e.message, retryAfter: e.retryAfter, keep: true }, { status: 429 }); }
      // Spotify ne répond pas : le « J'aime » n'est pas enregistré et la carte reste (rien n'est noté « introuvable »).
      if (e instanceof SpotifyDownError) { warn("api", `/api/reco/feedback → Spotify ne répond pas (j'aime non enregistré)`); return NextResponse.json({ error: e.message, keep: true }, { status: 503 }); }
      throw e;
    }
    debug("api", `j'aime « ${t.artist} — ${t.name} » → ${notFound ? "introuvable sur Spotify, écarté" : `trouvé sur Spotify (${t.id})`}`);
  }
  const track = t;
  // Historique : les trois réponses, « passer » compris (un « J'aime » introuvable sur Spotify compte comme « passer »).
  const styleName = pl && typeof body.playlistName === "string" ? body.playlistName.slice(0, 100) : undefined;
  void recordHistory([{ action: body.liked === true && !notFound ? "like" : body.liked === false ? "dislike" : "skip",
    id: track.id, name: track.name, artist: track.artist, image: track.image ?? null, url: track.url, why: track.why ?? "", style, styleName, at: new Date().toISOString() }]);
  if (typeof body.liked === "boolean" && !notFound) { // null = « passer » : rien n'est enregistré
    const f = await updateFeedback((f) => {
      f.answers = f.answers.filter((a) => a.id !== track.id);
      f.answers.unshift({
        id: track.id, name: track.name, artist: track.artist, image: track.image ?? null, url: track.url,
        liked: body.liked as boolean, why: track.why ?? "", style, at: new Date().toISOString(),
      });
    });
    likes = f.answers.filter((a) => a.liked).length;
  }
  // next: false = la page demande la carte suivante de son côté (en parallèle) : on ne sert que le résultat du « J'aime ».
  if (body.next === false) {
    debug("api", `/api/reco/feedback → réponse enregistrée sans carte suivante (${Date.now() - t0} ms)`);
    return NextResponse.json({ likes, liked: body.liked === true && !notFound ? track : undefined, notFound: notFound || undefined });
  }
  try {
    const reco = await nextReco(token, style);
    const { source } = recoSource();
    debug("api", `/api/reco/feedback → ${reco ? "1 titre" : "aucun titre"} via ${source} (${Date.now() - t0} ms)`);
    return NextResponse.json({ reco, likes, source, liked: body.liked === true && !notFound ? track : undefined, notFound: notFound || undefined });
  } catch (e) {
    if (e instanceof RateLimitError) { warn("api", `/api/reco/feedback → pause Spotify ${e.retryAfter} s`); return NextResponse.json({ error: e.message, retryAfter: e.retryAfter, likes }, { status: 429 }); }
    console.error("[api] /api/reco/feedback → erreur :", e instanceof Error ? e.stack ?? e.message : e);
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
