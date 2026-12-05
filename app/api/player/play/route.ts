// Lance un titre sur le lecteur du navigateur (appareil « Spotify Reco »).
// Passe par le serveur pour être compté et protégé par le budget d'appels (prioritaire : pas d'attente).
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { spotifyFetch, RateLimitError } from "@/lib/spotify";
import { warn } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { deviceId?: string; trackId?: string } | null;
  if (!body?.deviceId || !body.trackId || !/^[A-Za-z0-9]+$/.test(body.trackId)) return NextResponse.json({ error: "paramètres manquants" }, { status: 400 });
  try {
    const res = await spotifyFetch("PUT", `/me/player/play?device_id=${encodeURIComponent(body.deviceId)}`, token,
      { uris: [`spotify:track:${body.trackId}`] }, { urgent: true });
    if (!res.ok) warn("player", `lecture de ${body.trackId} refusée par Spotify : ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
    return NextResponse.json({ ok: res.ok }, { status: res.ok ? 200 : res.status });
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 });
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
