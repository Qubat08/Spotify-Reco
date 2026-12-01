// Compteur d'appels à l'API Spotify depuis le démarrage (ou la dernière remise à zéro) : ?reset=1 pour repartir de 0.
// Aucune donnée personnelle ni jeton : seulement des noms de routes et des nombres.
import { NextRequest, NextResponse } from "next/server";
import { spotifyStats, resetSpotifyStats } from "@/lib/spotify";
import { recoSource } from "@/lib/lastfm";
import { searchCacheStats } from "@/lib/searchCache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("reset")) resetSpotifyStats();
  return NextResponse.json({ ...spotifyStats(), searchCache: searchCacheStats(), reco: recoSource() });
}
