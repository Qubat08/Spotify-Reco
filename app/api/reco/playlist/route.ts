import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { syncPlaylist } from "@/lib/playlist";

export const dynamic = "force-dynamic";

export async function POST() {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  try {
    return NextResponse.json(await syncPlaylist(token));
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
