// Ajoute des titres (par défaut : tous tes coups de cœur) à la destination choisie, sans doublon.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { addToTarget, ScopeError, type AddTrack } from "@/lib/targets";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté", reconnect: true }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { target?: string; newName?: string; tracks?: AddTrack[] } | null;
  if (!body || (!body.target && !body.newName?.trim())) return NextResponse.json({ error: "destination manquante" }, { status: 400 });
  const tracks = Array.isArray(body.tracks)
    ? body.tracks.filter((t) => t && typeof t.id === "string" && typeof t.name === "string").slice(0, 200)
    : undefined;
  try {
    return NextResponse.json(await addToTarget(token, { id: body.target, newName: body.newName }, tracks));
  } catch (e) {
    return NextResponse.json({ error: String(e), reconnect: e instanceof ScopeError }, { status: 500 });
  }
}
