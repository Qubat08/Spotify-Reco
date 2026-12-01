// Création (ou mise à jour) sur Spotify d'une playlist générée : POST lance, GET suit l'avancement.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { startExport, exportStatus } from "@/lib/genExport";
import { getDraft } from "@/lib/genPlaylist";
import { spotifyCooldownUntil } from "@/lib/spotify";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté", reconnect: true }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string } | null;
  if (!body?.id || !(await getDraft(body.id))) return NextResponse.json({ error: "Playlist introuvable." }, { status: 404 });
  const pause = spotifyCooldownUntil();
  if (pause) return NextResponse.json({ error: `Spotify impose une pause : réessaie dans ${Math.ceil((pause - Date.now()) / 1000)} s.`, retryAfter: Math.ceil((pause - Date.now()) / 1000) }, { status: 429 });
  return NextResponse.json({ job: startExport(token, body.id) });
}

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  return NextResponse.json({ job: exportStatus(id) });
}
