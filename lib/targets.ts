// Où ajouter tes coups de cœur : tes titres likés Spotify ou n'importe laquelle de tes playlists.
import { spotifyGet, spotifyFetch } from "./spotify";
import { readMe } from "./taste";
import { readFileSync, promises as fsp } from "fs";
import nodePath from "path";
import { readFeedback, updateFeedback, liked, trackKey } from "./feedback";
import { readLibrary, rememberInLibrary, forgetLibrary, type Library } from "./library";
import { api, addItems, createPlaylist, spotifyError } from "./playlist";
import { readPlaylistSeed, rememberInSeed } from "./playlistSeed";

export type Target = { id: string; name: string; image: string | null; count: number | null; kind: "liked" | "playlist" };
export type AddTrack = { id: string; name: string; artist: string };

// Erreur Spotify « autorisation manquante » : il faut se reconnecter pour obtenir les nouveaux droits.
export class ScopeError extends Error {}
const check = async (res: Response, what: string) => {
  if (res.status === 401) throw new ScopeError(`${what} : Spotify demande une nouvelle autorisation (${res.status}).`);
  if (!res.ok) throw await spotifyError(res, what);
};

type Pl = { id: string; name: string; collaborative: boolean; owner: { id: string }; images?: { url: string }[] | null;
  tracks?: { total: number }; items?: { total: number } };

// Liste de tes playlists gardée 1 h sur ton PC (data/playlists-cache.json) ; relue après création d'une playlist.
const TARGETS_FILE = nodePath.join(process.cwd(), "data", "playlists-cache.json");
const g = globalThis as unknown as { __targets?: { at: number; list: Target[] } };
function cachedTargets() {
  if (!g.__targets) { try { g.__targets = JSON.parse(readFileSync(TARGETS_FILE, "utf-8")); } catch { /* aucun */ } }
  return g.__targets;
}

export async function listTargets(token: string, force = false): Promise<Target[]> {
  const c = cachedTargets();
  if (c && !force && Date.now() - c.at < 60 * 60 * 1000) return c.list;
  let me = await readMe(token);
  if (!me.id) me = await readMe(token, true); // ancienne copie sans identifiant
  const out: Target[] = [{ id: "liked", name: "Titres likés", image: null, count: null, kind: "liked" }];
  for (let offset = 0; offset < 500; offset += 50) {
    const res = await spotifyFetch("GET", `/me/playlists?limit=50&offset=${offset}`, token);
    await check(res, "Lecture de tes playlists");
    const page = (await res.json()) as { items: (Pl | null)[]; next: string | null };
    for (const p of page.items) {
      if (!p || !(p.owner?.id === me.id || p.collaborative)) continue; // seulement celles où tu peux ajouter des titres
      out.push({ id: p.id, name: p.name, image: p.images?.[p.images.length - 1]?.url ?? p.images?.[0]?.url ?? null,
        count: p.items?.total ?? p.tracks?.total ?? null, kind: "playlist" });
    }
    if (!page.next) break;
  }
  g.__targets = { at: Date.now(), list: out };
  fsp.writeFile(TARGETS_FILE, JSON.stringify(g.__targets), "utf-8").catch(() => {});
  return out;
}

export function forgetTargets() { if (g.__targets) g.__targets.at = 0; }

async function saveToLibrary(token: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    // Route récente (/me/library avec des URI), sinon l'ancienne (/me/tracks avec des id).
    let res = await api("PUT", `/me/library?uris=${encodeURIComponent(chunk.map((id) => `spotify:track:${id}`).join(","))}`, token);
    if (res.status === 404 || res.status === 405 || res.status === 400) res = await api("PUT", "/me/tracks", token, { ids: chunk });
    await check(res, "Ajout aux titres likés");
  }
}

export async function addToTarget(token: string, target: { id?: string; newName?: string }, tracks?: AddTrack[]):
  Promise<{ added: number; skipped: number; target: { id: string; name: string }; url: string; addedTracks: AddTrack[] }> {
  const fb = await readFeedback();
  const list = tracks?.length ? tracks : liked(fb).slice().reverse(); // par défaut : tous les coups de cœur, du plus ancien au plus récent

  // Cible : nouvelle playlist, titres likés ou playlist existante
  let id = target.id ?? "";
  let name = "";
  if (target.newName) {
    name = target.newName.trim().slice(0, 100);
    try { id = await createPlaylist(token, name); forgetTargets(); }
    catch (e) { if (/\((401|403)\)/.test(String(e))) throw new ScopeError(String(e)); throw e; }
  }
  if (!id) throw new Error("Aucune destination choisie.");

  // Ce qui s'y trouve déjà (par id et par « artiste + titre », pour ignorer les autres versions du même morceau)
  let present: Library;
  if (id === "liked") present = await readLibrary(token, fb.playlistId);
  else {
    present = { ids: new Set(), keys: new Set() };
    if (!target.newName) {
      // Contenu de la playlist depuis le cache partagé avec le mode « Enrichis ma playlist » (relu seulement s'il a changé).
      const seed = await readPlaylistSeed(token, id);
      for (const t of seed.tracks) { if (t.id) present.ids.add(t.id); present.keys.add(trackKey(t.artist, t.name)); }
    }
  }
  const seen = new Set<string>();
  const toAdd = list.filter((t) => {
    const k = trackKey(t.artist, t.name);
    if (present.ids.has(t.id) || present.keys.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (toAdd.length) {
    if (id === "liked") {
      await saveToLibrary(token, toAdd.map((t) => t.id));
      for (const t of toAdd) rememberInLibrary(t.id, t.artist, t.name);
    } else {
      try { await addItems(token, id, toAdd.map((t) => `spotify:track:${t.id}`)); }
      catch (e) { if (/\(401\)/.test(String(e))) throw new ScopeError(String(e)); throw e; }
      for (const t of toAdd) rememberInSeed(id, { id: t.id, name: t.name, artist: t.artist });
      // La playlist « Spotify Reco – Coups de cœur » garde son suivi (pour pouvoir retirer un titre plus tard).
      if (id === fb.playlistId) {
        await updateFeedback((f) => { f.inPlaylist = [...new Set([...f.inPlaylist, ...toAdd.map((t) => t.id)])]; });
        forgetLibrary();
      }
    }
  }

  if (!name) {
    if (id === "liked") name = "Titres likés";
    else {
      // Nom tiré de la liste de playlists en cache (aucun appel) ; sinon une seule lecture.
      name = cachedTargets()?.list.find((t) => t.id === id)?.name ?? "";
      if (!name) { try { name = (await spotifyGet<{ name: string }>(`/playlists/${id}?fields=name`, token)).name; } catch { name = "ta playlist"; } }
    }
  }
  return {
    added: toAdd.length, skipped: list.length - toAdd.length, target: { id, name }, addedTracks: toAdd,
    url: id === "liked" ? "spotify:collection:tracks" : `spotify:playlist:${id}`,
  };
}
