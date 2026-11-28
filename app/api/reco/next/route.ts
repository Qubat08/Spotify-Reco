import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { nextReco } from "@/lib/reco";

export const dynamic = "force-dynamic";

export async function GET() {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  try {
    return NextResponse.json({ reco: await nextReco(token) });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
