import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { nextReco } from "@/lib/reco";
import { RateLimitError } from "@/lib/spotify";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const style = req.nextUrl.searchParams.get("style")?.trim().slice(0, 60) || undefined;
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  try {
    return NextResponse.json({ reco: await nextReco(token, style) });
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 });
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
