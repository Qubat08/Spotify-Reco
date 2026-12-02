// Vérifie qu'un artiste tapé à la main existe sur Deezer (mode « par artiste » de Découvrir). Aucun appel Spotify.
import { NextRequest, NextResponse } from "next/server";
import { findArtist } from "@/lib/deezer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 50);
  if (!q) return NextResponse.json({ ok: false, others: [] });
  const { found, others } = await findArtist(q);
  return NextResponse.json({ ok: !!found, name: found?.name ?? null, image: found?.image ?? null, others });
}
