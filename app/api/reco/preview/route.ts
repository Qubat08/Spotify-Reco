// Lien d'extrait Deezer neuf (ceux de Deezer expirent au bout d'environ 15 min). Aucun appel Spotify.
import { NextRequest, NextResponse } from "next/server";
import { freshPreview } from "@/lib/reco";
import { searchTracksFull, trackByIsrc } from "@/lib/deezer";
import { trackKey } from "@/lib/feedback";

export const dynamic = "force-dynamic";

// ?dz=<id Deezer>  ou  ?artist=…&name=… (titre Spotify de l'Historique : on cherche son équivalent sur Deezer).
// &isrc=… en plus (page Doublons) : d'abord l'enregistrement exact, sinon la recherche artiste + titre.
export async function GET(req: NextRequest) {
  const isrc = req.nextUrl.searchParams.get("isrc")?.trim();
  if (isrc) {
    const hit = await trackByIsrc(isrc);
    if (hit?.preview) return NextResponse.json({ preview: hit.preview, dz: hit.dz });
  }
  const artist = req.nextUrl.searchParams.get("artist")?.trim().slice(0, 200);
  const name = req.nextUrl.searchParams.get("name")?.trim().slice(0, 200);
  if (artist && name) {
    const first = artist.split(",")[0].trim();
    const want = trackKey(artist, name);
    let list = await searchTracksFull(`artist:"${first}" track:"${name}"`, 8);
    if (!list.length) list = await searchTracksFull(`${first} ${name}`, 8);
    const hit = list.find((t) => trackKey(t.artist, t.name) === want) ?? list.find((t) => trackKey(t.artist, "x") === trackKey(first, "x"));
    if (!hit) return NextResponse.json({ preview: null });
    return NextResponse.json({ preview: (await freshPreview(hit.dz)) ?? hit.preview, dz: hit.dz });
  }
  const id = Number(req.nextUrl.searchParams.get("dz"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "id Deezer manquant" }, { status: 400 });
  return NextResponse.json({ preview: await freshPreview(id), dz: id });
}
