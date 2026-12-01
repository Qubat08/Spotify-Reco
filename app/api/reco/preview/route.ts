// Lien d'extrait Deezer neuf (ceux de Deezer expirent au bout d'environ 15 min). Aucun appel Spotify.
import { NextRequest, NextResponse } from "next/server";
import { freshPreview } from "@/lib/reco";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("dz"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "id Deezer manquant" }, { status: 400 });
  return NextResponse.json({ preview: await freshPreview(id) });
}
