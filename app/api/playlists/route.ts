// Playlists générées : liste, génération, régénération, retouches et suppression.
// Aucun appel Spotify ici (Deezer + copies locales de tes goûts).
import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { readDrafts, generateDraft, regenerate, refillPool, saveEdits, deleteDraft, cleanPrompt } from "@/lib/genPlaylist";
import { exportStatus } from "@/lib/genExport";
import { warn } from "@/lib/log";

export const dynamic = "force-dynamic";

const loggedIn = async () => !!(await getAccessToken().catch(() => null));
const fail = (e: unknown) => {
  warn("playlists", e instanceof Error ? e.stack ?? e.message : e);
  return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
};

export async function GET() {
  if (!(await loggedIn())) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const drafts = await readDrafts();
  return NextResponse.json({ drafts: drafts.map((d) => ({ ...d, job: exportStatus(d.id) })) });
}

// { action: "generate", prompt } | { action: "regenerate", id, prompt? } | { action: "refill", id }
export async function POST(req: NextRequest) {
  if (!(await loggedIn())) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { action?: string; id?: string; prompt?: unknown } | null;
  try {
    if (body?.action === "generate") {
      const prompt = cleanPrompt(body.prompt);
      if (!prompt) return NextResponse.json({ error: "Indique un moment (ex. courir, travailler), un style ou un artiste." }, { status: 400 });
      const draft = await generateDraft(prompt);
      if (!draft.tracks.length) return NextResponse.json({ draft, error: prompt.artists?.length && !prompt.styles?.length
        ? "Deezer n'a trouvé aucun titre de cet artiste (ou tu les connais déjà tous en mode Découvertes)."
        : "Deezer n'a rien trouvé pour ce moment : essaie d'autres mots." });
      return NextResponse.json({ draft });
    }
    if (body?.action === "regenerate" && body.id) {
      const prompt = body.prompt ? cleanPrompt(body.prompt) ?? undefined : undefined;
      const draft = await regenerate(body.id, prompt);
      return draft ? NextResponse.json({ draft }) : NextResponse.json({ error: "Playlist introuvable." }, { status: 404 });
    }
    if (body?.action === "refill" && body.id) {
      const draft = await refillPool(body.id);
      return draft ? NextResponse.json({ draft }) : NextResponse.json({ error: "Playlist introuvable." }, { status: 404 });
    }
    return NextResponse.json({ error: "demande inconnue" }, { status: 400 });
  } catch (e) { return fail(e); }
}

// Retouches : { id, name?, tracks?, pool? }
export async function PUT(req: NextRequest) {
  if (!(await loggedIn())) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string; name?: unknown; tracks?: unknown; pool?: unknown } | null;
  if (!body?.id) return NextResponse.json({ error: "playlist manquante" }, { status: 400 });
  if (exportStatus(body.id)?.status === "running") return NextResponse.json({ error: "Création sur Spotify en cours : attends la fin pour modifier." }, { status: 409 });
  try {
    const draft = await saveEdits(body.id, body);
    return draft ? NextResponse.json({ draft }) : NextResponse.json({ error: "Playlist introuvable." }, { status: 404 });
  } catch (e) { return fail(e); }
}

export async function DELETE(req: NextRequest) {
  if (!(await loggedIn())) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "playlist manquante" }, { status: 400 });
  return NextResponse.json({ deleted: await deleteDraft(id) });
}
