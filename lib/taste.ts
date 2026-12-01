// Lit tes goûts sur Spotify : top artistes, top titres et derniers titres likés.
import { promises as fs } from "fs";
import path from "path";
import { spotifyGet, RateLimitError } from "./spotify";
import { recentLikes } from "./library";

type Image = { url: string; width?: number | null };
type Artist = { id: string; name: string; genres?: string[]; images?: Image[]; external_urls: { spotify: string } };
export type Track = {
  id: string;
  name: string;
  artists: { name: string }[];
  album?: { name: string; images?: Image[] };
  external_urls: { spotify: string };
};

export type TasteArtist = { name: string; url: string; image: string | null };
export type TasteTrack = { id: string; name: string; artist: string; album: string; url: string; image: string | null;
  preview?: string | null }; // preview : extrait Deezer de 30 s (cartes Découvrir)

export type Taste = {
  topArtists: TasteArtist[];
  topTracks: TasteTrack[];
  savedTracks: TasteTrack[];
  genres: { name: string; count: number }[];
};

// Spotify renvoie les images de la plus grande à la plus petite : on prend la plus petite d'au moins 160 px.
export function pickImage(images?: Image[]): string | null {
  if (!images?.length) return null;
  const ok = images.filter((i) => (i.width ?? 0) >= 160);
  return (ok.length ? ok[ok.length - 1] : images[0]).url;
}

export const fmt = (t: Track): TasteTrack => ({
  id: t.id,
  name: t.name,
  artist: t.artists.map((a) => a.name).join(", "),
  album: t.album?.name ?? "",
  url: t.external_urls.spotify,
  image: pickImage(t.album?.images),
});

// Tes goûts sont gardés sur ton PC (data/taste-cache.json) :
//  - tops artistes / titres : relus au plus une fois par jour (ils bougent lentement) ;
//  - derniers likes : tirés de la bibliothèque en cache (mise à jour partielle, voir library.ts) ;
//  - si Spotify impose une pause, on ressert la dernière copie (avec sa date).
const TASTE_FILE = path.join(process.cwd(), "data", "taste-cache.json");
const TOPS_TTL = 24 * 60 * 60 * 1000;
export async function readTasteCopy(): Promise<{ taste: Taste; at: number } | null> {
  try { return JSON.parse(await fs.readFile(TASTE_FILE, "utf-8")); } catch { return null; }
}

export async function readTaste(token: string, force = false): Promise<Taste & { copyFrom?: number }> {
  const copy = await readTasteCopy();
  const fresh = copy && !force && Date.now() - copy.at < TOPS_TTL;
  let tops: Omit<Taste, "savedTracks">;
  let copyFrom: number | undefined;
  if (fresh) tops = copy.taste;
  else {
    try {
      tops = await readTops(token);
      const toSave = { taste: { ...tops, savedTracks: copy?.taste.savedTracks ?? [] }, at: Date.now() };
      fs.mkdir(path.dirname(TASTE_FILE), { recursive: true }).then(() => fs.writeFile(TASTE_FILE, JSON.stringify(toSave), "utf-8")).catch(() => {});
    } catch (e) {
      if (!(e instanceof RateLimitError) || !copy) throw e;
      tops = copy.taste; copyFrom = copy.at;
    }
  }
  let savedTracks: TasteTrack[];
  try { savedTracks = await recentLikes(token); }
  catch (e) { if (!(e instanceof RateLimitError)) throw e; savedTracks = copy?.taste.savedTracks ?? []; copyFrom ??= copy?.at; }
  return { ...tops, savedTracks, ...(copyFrom ? { copyFrom } : {}) };
}

async function readTops(token: string): Promise<Omit<Taste, "savedTracks">> {
  const [artists, tracks] = await Promise.all([
    spotifyGet<{ items: Artist[] }>("/me/top/artists?limit=20&time_range=medium_term", token),
    spotifyGet<{ items: Track[] }>("/me/top/tracks?limit=20&time_range=medium_term", token),
  ]);

  // Spotify ne renvoie plus toujours les genres : on les compte quand ils sont là.
  const counts = new Map<string, number>();
  for (const a of artists.items) for (const g of a.genres ?? []) counts.set(g, (counts.get(g) ?? 0) + 1);
  const genres = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count }));

  return {
    topArtists: artists.items.map((a) => ({ name: a.name, url: a.external_urls.spotify, image: pickImage(a.images) })),
    topTracks: tracks.items.map(fmt),
    genres,
  };
}

// Ton profil Spotify (nom, photo) : gardé 24 h sur ton PC (data/me-cache.json).
export type Me = { id?: string; display_name: string; images?: { url: string; width?: number | null }[] };
const ME_FILE = path.join(process.cwd(), "data", "me-cache.json");
export async function readMe(token: string, force = false): Promise<Me> {
  let copy: (Me & { at?: number }) | null = null;
  try { copy = JSON.parse(await fs.readFile(ME_FILE, "utf-8")); } catch { /* pas encore de copie */ }
  if (copy && !force && copy.at && Date.now() - copy.at < 24 * 60 * 60 * 1000) return copy;
  try {
    const me = await spotifyGet<Me>("/me", token);
    fs.mkdir(path.dirname(ME_FILE), { recursive: true }).then(() => fs.writeFile(ME_FILE, JSON.stringify({ ...me, at: Date.now() }), "utf-8")).catch(() => {});
    return me;
  } catch (e) {
    if (!(e instanceof RateLimitError)) throw e;
    return copy ?? { display_name: "toi" };
  }
}
