// Donne le jeton d'accès au lecteur Spotify du navigateur (Web Playback SDK).
import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  return NextResponse.json({ access_token: token }, { headers: { "Cache-Control": "no-store" } });
}
