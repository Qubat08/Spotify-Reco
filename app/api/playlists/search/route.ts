// Recherche de titres chez Deezer (pour ajouter un titre à la main) et extrait frais d'un titre.
import { NextRequest, NextResponse } from "next/server";
import { searchTracksFull, trackFull } from "@/lib/deezer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const dz = Number(req.nextUrl.searchParams.get("dz"));
  if (dz > 0) return NextResponse.json({ track: await trackFull(dz) });
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 100);
  if (!q) return NextResponse.json({ tracks: [] });
  return NextResponse.json({ tracks: await searchTracksFull(q, 10) });
}
