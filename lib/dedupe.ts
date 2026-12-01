// Page Doublons : analyse d'une playlist ou des titres likés, et retrait des doublons choisis.
//
// Économie d'appels Spotify :
//  - analyse : uniquement à partir des copies en cache (playlist : 6 h puis vérification du snapshot_id ;
//    likes : mise à jour partielle habituelle) → en général 0 ou 1 appel ;
//  - retrait d'une playlist : 1 appel de vérification (la playlist n'a pas changé depuis l'analyse),
//    1 appel de retrait par tranche de 100 titres, et 1 appel par bloc de titres à remettre en place
//    (cas d'une même fiche présente plusieurs fois, voir plus bas) ;
//  - retrait des likes : 1 appel par tranche de 40 titres.
import { spotifyGet } from "./spotify";
import { api, spotifyError } from "./playlist";
import { readPlaylistSeed, replaceSeed, type SeedTrack } from "./playlistSeed";
import { likedTracks, forgetLiked } from "./library";
import { forgetTargets } from "./targets";
import { findDuplicates, type DupGroup } from "./duplicates";
import { debug } from "./log";

export type Analysis = { source: string; name: string; total: number; groups: DupGroup[]; at: number };

export async function analyse(token: string, source: string, check = false): Promise<Analysis> {
  if (source === "liked") {
    const { tracks, at } = await likedTracks(token, check);
    // Likes : rang 0 = le plus récent ; on garde par défaut le like le plus ancien.
    const groups = findDuplicates(tracks.map((t, pos) => ({ ...t, pos })), true);
    return { source, name: "Titres likés", total: tracks.length, groups, at };
  }
  const seed = await readPlaylistSeed(token, source, check);
  const groups = findDuplicates(seed.tracks.map((t, n) => ({ ...t, pos: t.pos ?? n })));
  return { source, name: seed.name, total: seed.tracks.length, groups, at: seed.at };
}

export class ChangedError extends Error {}
export type Removal = { pos: number; id: string };

export async function removeDuplicates(token: string, source: string, removal: Removal[]): Promise<number> {
  if (!removal.length) return 0;
  if (source === "liked") return removeLiked(token, removal.map((r) => r.id));
  return removeFromPlaylist(token, source, removal);
}

async function removeLiked(token: string, ids: string[]): Promise<number> {
  const { tracks } = await likedTracks(token);
  const known = new Set(tracks.map((t) => t.id));
  const list = [...new Set(ids)].filter((id) => known.has(id));
  for (let i = 0; i < list.length; i += 40) {
    const chunk = list.slice(i, i + 40);
    // Route récente (/me/library avec des URI), sinon l'ancienne (/me/tracks avec des id).
    let res = await api("DELETE", `/me/library?uris=${encodeURIComponent(chunk.map((id) => `spotify:track:${id}`).join(","))}`, token);
    if (res.status === 404 || res.status === 405 || res.status === 400) res = await api("DELETE", "/me/tracks", token, { ids: chunk });
    if (!res.ok) throw await spotifyError(res, "Retrait des titres likés");
    forgetLiked(chunk);
  }
  debug("doublons", `${list.length} titre(s) retiré(s) des likes`);
  return list.length;
}

// Spotify ne sait retirer une fiche que partout où elle apparaît dans la playlist. Pour une fiche présente
// plusieurs fois (même id), on retire donc toutes ses occurrences puis on remet celles qu'on garde à leur
// place exacte (leur date d'ajout devient celle du jour).
async function removeFromPlaylist(token: string, id: string, removal: Removal[]): Promise<number> {
  const before = await readPlaylistSeed(token, id);
  // La playlist doit être exactement celle qui a été analysée (sinon les positions ne correspondent plus).
  const info = await spotifyGet<{ snapshot_id: string }>(`/playlists/${id}?fields=snapshot_id`, token);
  if (info.snapshot_id !== before.snapshot) throw new ChangedError("La playlist a changé depuis l'analyse.");

  const byPos = new Map(before.tracks.map((t) => [t.pos ?? -1, t]));
  const drop = new Set<number>();
  for (const r of removal) {
    const t = byPos.get(r.pos);
    if (!t || t.id !== r.id) throw new ChangedError("La playlist a changé depuis l'analyse.");
    drop.add(r.pos);
  }
  const dropped = [...drop].sort((a, b) => a - b);
  const touched = new Set(dropped.map((p) => byPos.get(p)!.id!));
  // Nouvelle position d'un titre gardé = ancienne position − titres retirés avant lui.
  const newPos = (p: number) => { let n = 0; for (const d of dropped) { if (d < p) n++; else break; } return p - n; };
  const reinsert = before.tracks.filter((t) => t.id && touched.has(t.id) && !drop.has(t.pos!))
    .sort((a, b) => a.pos! - b.pos!).map((t) => ({ uri: `spotify:track:${t.id}`, at: newPos(t.pos!) }));

  let snapshot: string;
  try { snapshot = await applyRemoval(token, id, [...touched], reinsert, before.snapshot); }
  catch (e) { replaceSeed(id, before.tracks, ""); throw e; } // état incertain : relue à la prochaine analyse

  const after: SeedTrack[] = before.tracks.filter((t) => !drop.has(t.pos!)).map((t) => ({ ...t, pos: newPos(t.pos!) }));
  replaceSeed(id, after, snapshot);
  forgetTargets(); // nombre de titres affiché dans la liste des playlists
  debug("doublons", `« ${before.name} » : ${dropped.length} doublon(s) retiré(s), ${reinsert.length} titre(s) remis en place`);
  return dropped.length;
}

async function applyRemoval(token: string, id: string, touched: string[], reinsert: { uri: string; at: number }[], snapshot: string): Promise<string> {
  const uris = touched.map((tid) => `spotify:track:${tid}`);
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100);
    let res = await api("DELETE", `/playlists/${id}/items`, token, { items: chunk.map((uri) => ({ uri })), snapshot_id: snapshot });
    if (res.status === 404 || res.status === 405 || res.status === 400)
      res = await api("DELETE", `/playlists/${id}/tracks`, token, { tracks: chunk.map((uri) => ({ uri })), snapshot_id: snapshot });
    if (!res.ok) throw await spotifyError(res, "Retrait de la playlist");
    snapshot = (await res.json().catch(() => ({})))?.snapshot_id ?? snapshot;
  }
  // Remise en place, dans l'ordre des positions (les titres consécutifs partent en un seul appel).
  for (let i = 0; i < reinsert.length;) {
    let j = i + 1;
    while (j < reinsert.length && j - i < 100 && reinsert[j].at === reinsert[j - 1].at + 1) j++;
    const block = reinsert.slice(i, j);
    let res = await api("POST", `/playlists/${id}/items`, token, { uris: block.map((b) => b.uri), position: block[0].at });
    if (res.status === 404 || res.status === 405) res = await api("POST", `/playlists/${id}/tracks`, token, { uris: block.map((b) => b.uri), position: block[0].at });
    if (!res.ok) throw await spotifyError(res, "Remise en place d'un titre gardé");
    snapshot = (await res.json().catch(() => ({})))?.snapshot_id ?? snapshot;
    i = j;
  }
  return snapshot;
}
