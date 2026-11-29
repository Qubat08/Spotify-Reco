// Bouton « Actualiser » : relit tout de suite tes goûts, ton profil, tes likes et tes playlists
// (sinon ils sont gardés jusqu'à 24 h pour économiser les appels Spotify).
import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { appUrl, RateLimitError } from "@/lib/spotify";
import { readTaste, readMe } from "@/lib/taste";
import { staleLibrary } from "@/lib/library";
import { forgetTargets } from "@/lib/targets";

export const dynamic = "force-dynamic";

export async function POST() {
  const token = await getAccessToken().catch(() => null);
  if (!token) return NextResponse.redirect(appUrl("/"), 303);
  staleLibrary();
  forgetTargets();
  try { await Promise.all([readTaste(token, true), readMe(token, true)]); }
  catch (e) { if (!(e instanceof RateLimitError)) throw e; }
  return NextResponse.redirect(appUrl("/"), 303);
}
