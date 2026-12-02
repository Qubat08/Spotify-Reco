// Retrouve un titre (artiste + nom, souvent venu de Deezer) sur Spotify.
// Les noms diffèrent souvent d'un service à l'autre : « (feat. …) », « - Remastered 2010 », « (Radio Edit) »,
// apostrophes, accents… La recherche se fait donc en plusieurs essais, du plus précis au plus large :
//  1. filtres Spotify exacts : track:<nom> artist:<artiste> ;
//  2. mêmes filtres avec le nom nettoyé (sans parenthèses, « - version », « feat. ») si différent ;
//  3. recherche libre « artiste nom nettoyé », en exigeant alors aussi un titre équivalent.
// Les essais 2 et 3 ne coûtent une recherche que si le précédent n'a rien donné.
// Une erreur Spotify (503, réseau…) remonte telle quelle : le titre n'est surtout pas noté « introuvable ».
import { spotifyGet } from "./spotify";
import type { Track } from "./taste";
import { norm } from "./feedback";

const firstArtist = (a: string) => a.split(",")[0].trim();

// Nom sans les ajouts de version, en gardant la casse et la ponctuation utiles à la recherche.
export function cleanTitle(name: string) {
  return name
    .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, "")          // (feat. …), (Live), [Remastered]…
    .replace(/\s+-\s+.*$/, "")                         // « - Remastered 2010 », « - Radio Edit »…
    .replace(/\s+(feat|ft|featuring)\.?\s.*$/i, "")    // feat. sans parenthèses
    .replace(/[‘’´`]/g, "'")
    .trim() || name;
}

const sameArtist = (want: string) => (n: string) =>
  n === want || (n.length > 3 && want.includes(n)) || (want.length > 3 && n.includes(want));
const sameTitle = (a: string, b: string) => {
  const x = norm(a).replace(/\s+/g, ""); const y = norm(b).replace(/\s+/g, "");
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x))));
};

export type SpotifySearch = (q: string, limit: number) => Promise<Track[]>;
export const searchWith = (token: string): SpotifySearch => async (q, limit) =>
  (await spotifyGet<{ tracks: { items: Track[] } }>(`/search?type=track&limit=${limit}&q=${encodeURIComponent(q)}`, token)).tracks.items;

export async function findTrack(artist: string, name: string, search: SpotifySearch): Promise<{ hit: Track | null; tries: number }> {
  const a = firstArtist(artist);
  const okArtist = (t: Track) => t.artists.some((x) => sameArtist(norm(a))(norm(x.name)));
  const clean = cleanTitle(name);
  let tries = 0;

  tries++;
  let items = await search(`track:${name} artist:${a}`, 5);
  let hit = items.find(okArtist);
  if (hit) return { hit, tries };

  if (clean !== name) {
    tries++;
    items = await search(`track:${clean} artist:${a}`, 5);
    hit = items.find(okArtist);
    if (hit) return { hit, tries };
  }

  tries++;
  items = await search(`${a} ${clean}`, 10);
  hit = items.find((t) => okArtist(t) && sameTitle(t.name, clean));
  return { hit: hit ?? null, tries };
}
