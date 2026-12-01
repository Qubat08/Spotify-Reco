// Page Doublons : GET ?source=liked|<id de playlist>[&check=1] analyse ; POST { source, remove } retire.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { RateLimitError } from "@/lib/spotify";
import { analyse, removeDuplicates, ChangedError, type Removal } from "@/lib/dedupe";

export const dynamic = "force-dynamic";

const validSource = (s: unknown): s is string => typeof s === "string" && (s === "liked" || /^[A-Za-z0-9]{10,40}$/.test(s));

function fail(e: unknown, what: string) {
  if (e instanceof RateLimitError) return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: 429 });
  console.error(`[doublons] ${what} :`, e instanceof Error ? e.message : e);
  const msg = e instanceof Error ? e.message : String(e);
  return NextResponse.json({ error: msg, reconnect: /\((401|403)\)/.test(msg) }, { status: 500 });
}

export async function GET(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté", reconnect: true }, { status: 401 });
  const source = req.nextUrl.searchParams.get("source");
  if (!validSource(source)) return NextResponse.json({ error: "source invalide" }, { status: 400 });
  try { return NextResponse.json(await analyse(token, source, req.nextUrl.searchParams.get("check") === "1")); }
  catch (e) { return fail(e, "analyse"); }
}

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté", reconnect: true }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { source?: unknown; remove?: unknown } | null;
  const remove = Array.isArray(body?.remove)
    ? (body!.remove as Removal[]).filter((r) => r && Number.isInteger(r.pos) && typeof r.id === "string" && /^[A-Za-z0-9]{22}$/.test(r.id))
    : [];
  if (!validSource(body?.source) || !remove.length) return NextResponse.json({ error: "demande invalide" }, { status: 400 });
  const source = body!.source as string;
  try {
    const removed = await removeDuplicates(token, source, remove);
    return NextResponse.json({ removed, analysis: await analyse(token, source) });
  } catch (e) {
    if (e instanceof ChangedError) {
      // La playlist a bougé : on la relit et on renvoie la nouvelle analyse à revérifier.
      try { return NextResponse.json({ changed: true, error: e.message, analysis: await analyse(token, source, true) }, { status: 409 }); }
      catch (e2) { return fail(e2, "relecture"); }
    }
    return fail(e, "retrait");
  }
}
