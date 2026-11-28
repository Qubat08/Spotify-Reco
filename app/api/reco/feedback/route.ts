// Enregistre « j'aime / j'aime pas » (ou « passer ») et renvoie la découverte suivante.
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { nextReco, type Reco } from "@/lib/reco";
import { updateFeedback } from "@/lib/feedback";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { track?: Reco; liked?: boolean | null } | null;
  const t = body?.track;
  if (!body || !t?.id || typeof t.name !== "string") return NextResponse.json({ error: "titre manquant" }, { status: 400 });

  let likes = 0;
  if (typeof body.liked === "boolean") { // null = « passer » : rien n'est enregistré
    const f = await updateFeedback((f) => {
      f.answers = f.answers.filter((a) => a.id !== t.id);
      f.answers.unshift({
        id: t.id, name: t.name, artist: t.artist, image: t.image ?? null, url: t.url,
        liked: body.liked as boolean, why: t.why ?? "", at: new Date().toISOString(),
      });
    });
    likes = f.answers.filter((a) => a.liked).length;
  }
  try {
    return NextResponse.json({ reco: await nextReco(token), likes });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
