// Création sur Spotify d'une playlist générée (seulement quand tu cliques sur « Créer sur Spotify »).
// 1. Chaque titre Deezer est retrouvé sur Spotify : d'abord la mémoire des recherches (0 appel),
//    sinon une recherche par ISRC (code unique de l'enregistrement), sinon par « artiste + titre ».
//    Les recherches respectent le budget du site (10 par minute) : 30 titres jamais vus ≈ 3 minutes.
// 2. Création de la playlist (ou mise à jour de celle déjà créée), puis ajout des titres dans l'ordre.
// Le travail tourne en arrière-plan ; la page suit l'avancement. Les titres déjà retrouvés sont gardés :
// en cas de pause imposée par Spotify, on reprend où on en était.
import { spotifyGet, spotifyFetch, RateLimitError } from "./spotify";
import { cachedSearch, storeSearch, countSearch } from "./searchCache";
import { norm } from "./feedback";
import { fmt, type Track } from "./taste";
import { api, addItems, createPlaylist, spotifyError } from "./playlist";
import { forgetTargets } from "./targets";
import { getDraft, updateDrafts, type GTrack } from "./genPlaylist";
import { momentLabel } from "./moments";
import { debug, warn } from "./log";

export type ExportJob = {
  draftId: string;
  status: "running" | "done" | "paused" | "error";
  step: "search" | "write";
  done: number;          // titres traités (retrouvés ou introuvables)
  total: number;
  searches: number;      // recherches Spotify réellement faites
  message?: string;
  retryAfter?: number;
  result?: { id: string; url: string; added: number; missing: { name: string; artist: string }[]; updated: boolean };
};

const G = globalThis as unknown as { __genExport?: Map<string, ExportJob> };
const jobs: Map<string, ExportJob> = G.__genExport ?? (G.__genExport = new Map());
export const exportStatus = (id: string) => jobs.get(id) ?? null;

async function findOnSpotify(t: GTrack, token: string, job: ExportJob): Promise<string | null> {
  const known = cachedSearch(t.artist, t.name);
  countSearch(known !== undefined);
  if (known !== undefined) return known?.id ?? null;
  // Une erreur (connexion expirée, réseau…) arrête l'export : le titre n'est surtout pas noté « introuvable ».
  const search = (q: string, limit: number) => { job.searches++; return spotifyGet<{ tracks: { items: Track[] } }>(`/search?type=track&limit=${limit}&q=${encodeURIComponent(q)}`, token); };
  let hit: Track | undefined;
  if (t.isrc) hit = (await search(`isrc:${t.isrc}`, 1)).tracks.items[0];
  if (!hit) { // même règle que les découvertes : le bon artiste (évite reprises et homonymes)
    const want = norm(t.artist.split(",")[0]);
    const same = (n: string) => n === want || (n.length > 3 && want.includes(n)) || (want.length > 3 && n.includes(want));
    hit = (await search(`track:${t.name} artist:${t.artist.split(",")[0]}`, 5)).tracks.items.find((x) => x.artists.some((a) => same(norm(a.name))));
  }
  storeSearch(t.artist, t.name, hit ? fmt(hit) : null);
  debug("playlists", `Spotify « ${t.artist} — ${t.name} » → ${hit ? hit.id : "introuvable"}`);
  return hit?.id ?? null;
}

const readable = (e: unknown) => {
  const m = e instanceof Error ? e.message.replace(/^Error: /, "") : String(e);
  if (/ 401[: ]|\(401\)/.test(m)) return "Ta connexion Spotify a expiré : reconnecte-toi, puis relance la création (les titres déjà retrouvés sont gardés).";
  if (/^Spotify \//.test(m)) return `Spotify a refusé une recherche (${m.match(/ (\d{3})[: ]/)?.[1] ?? "erreur"}). Réessaie dans un moment : les titres déjà retrouvés sont gardés.`;
  return m;
};

// Enregistre les ids trouvés dans la playlist générée (pour ne plus jamais les rechercher).
async function saveFound(draftId: string, found: Map<number, string | null>) {
  if (!found.size) return;
  await updateDrafts((ds) => {
    const d = ds.find((x) => x.id === draftId);
    if (!d) return;
    for (const t of d.tracks) if (found.has(t.dz)) t.sp = found.get(t.dz)!;
  });
}

// Remplace tout le contenu d'une playlist existante (PUT = remplacement, 100 titres max, puis ajouts).
async function replaceItems(token: string, id: string, uris: string[]) {
  const first = uris.slice(0, 100);
  let res = await api("PUT", `/playlists/${id}/items`, token, { uris: first });
  if (res.status === 405 || (res.status === 404 && !(await playlistExists(token, id)))) return false;
  if (res.status === 404) res = await api("PUT", `/playlists/${id}/tracks`, token, { uris: first });
  if (!res.ok) throw await spotifyError(res, "Mise à jour de la playlist");
  if (uris.length > 100) await addItems(token, id, uris.slice(100));
  return true;
}
async function playlistExists(token: string, id: string) {
  const res = await spotifyFetch("GET", `/playlists/${id}?fields=id`, token);
  return res.ok;
}

async function run(token: string, job: ExportJob) {
  const draft = await getDraft(job.draftId);
  if (!draft) { job.status = "error"; job.message = "Playlist introuvable."; return; }
  job.total = draft.tracks.length;
  const found = new Map<number, string | null>();
  try {
    // 1. Retrouver les titres sur Spotify
    for (const t of draft.tracks) {
      if (t.sp === undefined) {
        const id = await findOnSpotify(t, token, job);
        t.sp = id; found.set(t.dz, id);
        if (found.size % 5 === 0) { await saveFound(job.draftId, found); found.clear(); }
      }
      job.done++;
    }
    await saveFound(job.draftId, found); found.clear();

    // 2. Écrire sur Spotify
    job.step = "write";
    const uris = [...new Set(draft.tracks.filter((t) => t.sp).map((t) => `spotify:track:${t.sp}`))];
    const missing = draft.tracks.filter((t) => !t.sp).map((t) => ({ name: t.name, artist: t.artist }));
    if (!uris.length) throw new Error("Aucun titre de la playlist n'a été trouvé sur Spotify.");
    const description = `${momentLabel(draft.prompt.moment)}${draft.prompt.style ? ` · ${draft.prompt.style}` : ""} : ${uris.length} titres générés par Spotify Reco.`;
    let id = draft.spotify?.id ?? "";
    let updated = false;
    if (id && (await replaceItems(token, id, uris))) {
      updated = true;
      if (draft.spotify?.name !== draft.name) {
        const res = await api("PUT", `/playlists/${id}`, token, { name: draft.name, description });
        if (!res.ok) warn("playlists", `renommage de la playlist ${id} refusé (${res.status})`);
      }
    } else {
      id = await createPlaylist(token, draft.name, description);
      await addItems(token, id, uris);
    }
    forgetTargets();
    await updateDrafts((ds) => {
      const d = ds.find((x) => x.id === job.draftId);
      if (d) d.spotify = { id, name: draft.name, at: new Date().toISOString(), missing: missing.length, count: uris.length };
    });
    job.result = { id, url: `https://open.spotify.com/playlist/${id}`, added: uris.length, missing, updated };
    job.status = "done";
    debug("playlists", `export « ${draft.name} » → ${updated ? "mise à jour" : "création"} ${id} : ${uris.length} titres, ${missing.length} introuvable(s), ${job.searches} recherche(s) Spotify`);
  } catch (e) {
    await saveFound(job.draftId, found).catch(() => {});
    if (e instanceof RateLimitError) {
      job.status = "paused"; job.retryAfter = e.retryAfter;
      job.message = `Spotify demande une pause de ${e.retryAfter} s. Les titres déjà retrouvés sont gardés : relance ensuite pour finir.`;
    } else {
      job.status = "error";
      job.message = readable(e);
      warn("playlists", `export de ${job.draftId} en échec :`, job.message);
    }
  }
}

export function startExport(token: string, draftId: string): ExportJob {
  const cur = jobs.get(draftId);
  if (cur?.status === "running") return cur;
  const job: ExportJob = { draftId, status: "running", step: "search", done: 0, total: 0, searches: 0 };
  jobs.set(draftId, job);
  void run(token, job);
  return job;
}
