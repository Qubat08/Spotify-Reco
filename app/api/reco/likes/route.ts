// Coups de cœur : retirer un titre (DELETE ?id=…) ou annuler ce retrait (POST).
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { updateFeedback, type Answer } from "@/lib/feedback";
import { recordHistory, forgetUnlike } from "@/lib/history";
import { removeFromPlaylist } from "@/lib/playlist";

export const dynamic = "force-dynamic";

export async function DELETE(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id manquant" }, { status: 400 });
  // Le titre reste « déjà vu » (jamais reproposé) mais n'est plus aimé, ni utilisé comme point de départ.
  let hit: Answer | undefined;
  await updateFeedback((f) => {
    for (const a of f.answers) if (a.id === id && a.liked) { a.liked = false; a.removed = true; hit = a; }
  });
  if (hit) void recordHistory([{ action: "unlike", id: hit.id, name: hit.name, artist: hit.artist, image: hit.image, url: hit.url, why: hit.why, style: hit.style, at: new Date().toISOString() }]);
  let fromPlaylist = false;
  let warning: string | undefined;
  try { fromPlaylist = await removeFromPlaylist(token, id); } catch (e) { warning = String(e); }
  return NextResponse.json({ ok: true, fromPlaylist, warning });
}

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string } | null;
  if (!body?.id) return NextResponse.json({ error: "id manquant" }, { status: 400 });
  await updateFeedback((f) => {
    for (const a of f.answers) if (a.id === body.id && a.removed) { a.liked = true; a.removed = false; }
  });
  await forgetUnlike(body.id);
  return NextResponse.json({ ok: true });
}
