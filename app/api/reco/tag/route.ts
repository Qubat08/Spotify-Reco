// Vérifie qu'un style tapé librement existe sur Last.fm et propose des styles voisins.
import { NextRequest, NextResponse } from "next/server";
import { tagInfo, tagSimilar, tagTopTracks } from "@/lib/lastfm";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 60);
  if (!q) return NextResponse.json({ ok: false });
  const [info, similar, tracks] = await Promise.all([tagInfo(q), tagSimilar(q), tagTopTracks(q, 5)]);
  // Un style « existe » s'il a des auditeurs et des titres associés.
  const ok = !!info && (info.reach > 0 || tracks.length > 0) && tracks.length > 0;
  return NextResponse.json({ ok, name: info?.name ?? q, similar: similar.slice(0, 6) });
}
