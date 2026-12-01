// Ajoute des titres (par défaut : tous tes coups de cœur) à la destination choisie, sans doublon.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { RateLimitError } from "@/lib/spotify";
import { addToTarget, ScopeError, type AddTrack } from "@/lib/targets";
import { readFeedback } from "@/lib/feedback";
import { recordHistory } from "@/lib/history";

type From = { style?: string | null; playlist?: string | null; playlistName?: string | null };
type Sent = AddTrack & { image?: string | null; url?: string; why?: string };

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté", reconnect: true }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { target?: string; newName?: string; tracks?: Sent[]; from?: From } | null;
  if (!body || (!body.target && !body.newName?.trim())) return NextResponse.json({ error: "destination manquante" }, { status: 400 });
  const tracks = Array.isArray(body.tracks)
    ? body.tracks.filter((t) => t && typeof t.id === "string" && typeof t.name === "string").slice(0, 200)
    : undefined;
  try {
    const r = await addToTarget(token, { id: body.target, newName: body.newName }, tracks);
    await logAdds(r.addedTracks, tracks, body.from, r.target.id === "liked" ? "Titres likés" : r.target.name);
    return NextResponse.json({ added: r.added, skipped: r.skipped, target: r.target, url: r.url });
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 });
    // Trace côté serveur (statut et raison Spotify, jamais le jeton) pour pouvoir diagnostiquer.
    console.error(`[ajout] destination=${body.target ?? "(nouvelle)"} titres=${tracks?.length ?? "tous les coups de cœur"} :`, e instanceof Error ? e.stack ?? e.message : e);
    return NextResponse.json({ error: e instanceof Error ? e.message.replace(/^Error: /, "") : String(e), reconnect: e instanceof ScopeError }, { status: 500 });
  }
}

// Historique : un événement « ajouté » par titre réellement ajouté. Le style est celui de la réponse
// enregistrée pour ce titre, sinon celui de la page Découvrir au moment de l'ajout.
async function logAdds(added: AddTrack[], sent: Sent[] | undefined, from: From | undefined, target: string) {
  if (!added.length) return;
  const fb = await readFeedback();
  const answers = new Map(fb.answers.map((a) => [a.id, a]));
  const sentById = new Map((sent ?? []).map((t) => [t.id, t]));
  const pl = typeof from?.playlist === "string" && /^[A-Za-z0-9]{10,40}$/.test(from.playlist) ? from.playlist : null;
  const style = pl ? `playlist:${pl}` : typeof from?.style === "string" && from.style.trim() ? from.style.trim().slice(0, 60) : undefined;
  const styleName = pl && typeof from?.playlistName === "string" ? from.playlistName.slice(0, 100) : undefined;
  const at = new Date().toISOString();
  await recordHistory(added.map((t) => {
    const a = answers.get(t.id), s = sentById.get(t.id);
    const image = a?.image ?? (typeof s?.image === "string" ? s.image : null);
    const url = a?.url ?? (typeof s?.url === "string" ? s.url : `https://open.spotify.com/track/${t.id}`);
    const why = a?.why ?? (typeof s?.why === "string" ? s.why.slice(0, 200) : undefined);
    return { action: "add" as const, id: t.id, name: t.name, artist: t.artist, image, url, why,
      style: a ? a.style : style, styleName: a ? undefined : styleName, target, at };
  }));
}
