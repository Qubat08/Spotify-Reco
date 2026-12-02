// Moteur de découvertes : part de tes goûts (Spotify + questions + j'aime/j'aime pas),
// demande à Deezer des titres proches et filtre. Les cartes sont servies depuis Deezer (extrait de 30 s) :
// on ne cherche le titre sur Spotify qu'à la demande (« Écouter en entier », « J'aime », ajout à une playlist).
import { spotifyGet, RateLimitError } from "./spotify";
import { cachedSearch, storeSearch, countSearch } from "./searchCache";
import { readTaste, fmt, type Taste, type TasteTrack, type Track } from "./taste";
import { readProfile } from "./profile";
import { readFeedback, updateFeedback, liked, norm, trackKey, type Feedback } from "./feedback";
import { readLibrary, type Library } from "./library";
import { similarTracks, similarArtists, artistTopTracks, artistTags, tagTopTracks, tagTopArtists, tagSimilar, recoSource, freshTrack, type DzInfo } from "./deezer";
import { debug, warn } from "./log";
import { readPlaylistSeed, type PlaylistSeed } from "./playlistSeed";

// Mode « Enrichis ma playlist » : passé dans le paramètre `style` sous la forme « playlist:<id Spotify> ».
export const PLAYLIST_PREFIX = "playlist:";
export const playlistOf = (style?: string) => (style?.startsWith(PLAYLIST_PREFIX) ? style.slice(PLAYLIST_PREFIX.length) : null);
// Mode « par artiste » : style = « artiste:<nom> » (recos construites uniquement autour de cet artiste).
export const ARTIST_PREFIX = "artiste:";
export const artistOf = (style?: string) => (style?.toLowerCase().startsWith(ARTIST_PREFIX) ? style.slice(ARTIST_PREFIX.length).trim() || null : null);

// id = id Spotify quand le titre a été retrouvé sur Spotify (spotify: true), sinon « dz:<id Deezer> ».
// seed = clé « artiste|titre » du titre aimé qui a servi de point de départ (s'il y en a un).
export type Reco = TasteTrack & { why: string; spotify?: boolean; dz?: number; seed?: string };
export const DZ_PREFIX = "dz:";
const spotifySearchUrl = (artist: string, name: string) => `https://open.spotify.com/search/${encodeURIComponent(`${firstArtistOf(artist)} ${name}`)}`;
function firstArtistOf(a: string) { return a.split(",")[0].trim(); }

// Pastilles de style (questions de départ) → styles (genres / playlists Deezer).
export const STYLE_TAGS: Record<string, string[]> = {
  "Rock": ["rock"], "Pop": ["pop"], "Hip-hop / Rap": ["hip-hop", "rap", "hip hop"], "Électro": ["electronic", "electro", "house", "techno"],
  "Jazz": ["jazz"], "Classique": ["classical"], "Metal": ["metal", "heavy metal"], "Folk": ["folk"],
  "R&B / Soul": ["rnb", "soul", "r&b"], "Reggae": ["reggae"], "Blues": ["blues"], "Funk": ["funk"],
  "Indie": ["indie", "indie rock", "indie pop"], "Chanson française": ["chanson francaise", "chanson", "french"],
  "Country": ["country"], "Latino": ["latin", "reggaeton"],
};

type Kind = "track" | "artist" | "style" | "near" | "gem";
type Candidate = { name: string; artist: string; score: number; why: string; sameArtistOk: boolean; kind?: Kind; dz?: DzInfo; seed?: string };

// Titres retirés des coups de cœur : ils ne servent plus de point de départ, et les cartes déjà
// préparées à partir d'eux (file d'attente en mémoire) sont écartées.
const removedKeys = (fb: Feedback) => new Set(fb.answers.filter((a) => a.removed).flatMap((a) => [a.id, trackKey(a.artist, a.name)]));
const fromRemoved = (c: { seed?: string }, removed: Set<string>) => !!c.seed && removed.has(c.seed);

const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const firstArtist = (a: string) => a.split(",")[0].trim();

// Style choisi (pastille ou texte libre) → styles (genres / playlists Deezer).
export function styleTags(style: string): string[] {
  const hit = Object.keys(STYLE_TAGS).find((k) => k.toLowerCase() === style.trim().toLowerCase());
  return hit ? STYLE_TAGS[hit] : [style.trim().toLowerCase()];
}
const pick = <T,>(a: T[], n: number) => shuffle(a).slice(0, n);
const rand = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

export async function resolveOnSpotify(c: { name: string; artist: string; why: string }, token: string): Promise<Reco | null> {
  // Déjà cherché ? (résultat gardé sur disque, y compris « introuvable ») : aucun appel Spotify.
  const known = cachedSearch(c.artist, c.name);
  countSearch(known !== undefined);
  if (known !== undefined) return known ? { ...known, why: c.why, spotify: true } : null;
  const q = `track:${c.name} artist:${c.artist}`;
  try {
    const r = await spotifyGet<{ tracks: { items: Track[] } }>(`/search?type=track&limit=5&q=${encodeURIComponent(q)}`, token);
    // On garde le premier résultat dont l'artiste correspond bien (évite les reprises et homonymes).
    const want = norm(c.artist);
    const same = (n: string) => n === want || (n.length > 3 && want.includes(n)) || (want.length > 3 && n.includes(want));
    const hit = r.tracks.items.find((t) => t.artists.some((a) => same(norm(a.name)))) ?? null;
    const track = hit ? fmt(hit) : null;
    storeSearch(c.artist, c.name, track);
    debug("reco", `recherche Spotify « ${c.artist} — ${c.name} » → ${track ? `trouvé (${track.id})` : `introuvable (${r.tracks.items.length} résultat(s) sans le bon artiste)`}`);
    return track ? { ...track, why: c.why, spotify: true } : null;
  } catch (e) {
    if (e instanceof RateLimitError) throw e; // recherche en pause : la file se rabat sur les titres déjà connus
    warn("reco", `recherche Spotify « ${c.artist} — ${c.name} » en échec :`, e instanceof Error ? e.message : e);
    return null;
  }
}


async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/* ---------- Mode « Enrichis ma playlist » : rester dans l'esprit d'une playlist ----------
 * Graines = artistes de la playlist (surtout les plus présents). Sources Deezer :
 *  1. radio de l'artiste (titres du même univers, d'autres artistes) ;
 *  2. artistes proches → leurs titres phares ;
 *  3. autres titres des artistes déjà dans la playlist (sauf si on veut beaucoup de nouveauté).
 * Aucun appel Spotify ici : la playlist vient du cache (lib/playlistSeed.ts). */
function playlistJobs(seed: PlaylistSeed, adventure: number): Promise<Candidate[]>[] {
  const label = `Pour « ${seed.name} »`;
  const counts = new Map<string, number>();
  for (const t of seed.tracks) { const a = firstArtist(t.artist); counts.set(a, (counts.get(a) ?? 0) + 1); }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]).map(([a]) => a);
  const pool = ranked.slice(0, 25);
  const seeds = [...new Set([...pick(pool.slice(0, 6), 2), ...pick(pool, 3)])].slice(0, 4);
  debug("reco", `playlist « ${seed.name} » : ${seed.tracks.length} titres, ${ranked.length} artistes ; graines : ${seeds.join(", ") || "aucune"}`);
  const jobs: Promise<Candidate[]>[] = [];

  for (const a of seeds.slice(0, 3)) {
    jobs.push(similarTracks(a, "", 30).then((list) => list.map((x) => ({
      name: x.name, artist: x.artist, dz: x.dz, sameArtistOk: true, kind: "track" as const,
      score: 0.9 + (x.match ?? 0) * 0.4 + Math.random() * 0.3,
      why: `${label} · dans l'esprit de ${a}`,
    }))));
  }

  for (const a of seeds.slice(0, 2)) {
    jobs.push((async () => {
      const sims = await similarArtists(a, 20);
      const zone = adventure <= 2 ? sims.slice(0, 8) : adventure >= 4 ? sims.slice(5, 20) : sims.slice(0, 14);
      const tops = await Promise.all(pick(zone, 3).map((p) => artistTopTracks(p.name, 6).then((ts) => ({ p, ts }))));
      return tops.flatMap(({ p, ts }) => pick(ts, 2).map((t) => ({
        name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: true, kind: "near" as const,
        score: 0.8 + p.match * 0.3 + Math.random() * 0.3,
        why: `${label} · proche de ${a}`,
      })));
    })());
  }

  if (adventure <= 3) {
    jobs.push((async () => {
      const tops = await Promise.all(pick(pool, 3).map((a) => artistTopTracks(a, 10).then((ts) => ({ a, ts }))));
      return tops.flatMap(({ a, ts }) => pick(ts, 2).map((t) => ({
        name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: true, kind: "artist" as const,
        score: 0.6 + Math.random() * 0.3,
        why: `${label} · un autre titre de ${a}`,
      })));
    })());
  }
  return jobs;
}

/* ---------- Mode « par artiste » : uniquement autour d'un artiste choisi ----------
 *  1. radio Deezer de l'artiste (titres du même univers, d'autres artistes) ;
 *  2. artistes proches → leurs titres phares (plus loin quand on est aventureux) ;
 *  3. quelques titres de l'artiste lui-même (sauf si on veut beaucoup de nouveauté). */
function artistJobs(artist: string, adventure: number): Promise<Candidate[]>[] {
  const label = `Autour de ${artist}`;
  const jobs: Promise<Candidate[]>[] = [];
  jobs.push(similarTracks(artist, "", 40).then((list) => list.map((x) => ({
    name: x.name, artist: x.artist, dz: x.dz, sameArtistOk: true, kind: "track" as const,
    score: 0.9 + (x.match ?? 0) * 0.4 + Math.random() * 0.3,
    why: `${label} · dans le même univers`,
  }))));
  jobs.push((async () => {
    const sims = await similarArtists(artist, 25);
    const zone = adventure <= 2 ? sims.slice(0, 8) : adventure >= 4 ? sims.slice(6, 25) : sims.slice(0, 15);
    const tops = await Promise.all(pick(zone, 5).map((p) => artistTopTracks(p.name, 6).then((ts) => ({ p, ts }))));
    return tops.flatMap(({ p, ts }) => pick(ts, 2).map((t) => ({
      name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: true, kind: "near" as const,
      score: 0.8 + p.match * 0.3 + Math.random() * 0.3,
      why: `${label} · artiste proche`,
    })));
  })());
  if (adventure <= 3) {
    jobs.push(artistTopTracks(artist, 15).then((ts) => pick(ts, 3).map((t) => ({
      name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: true, kind: "artist" as const,
      score: 0.6 + Math.random() * 0.3,
      why: `${label} · un de ses titres`,
    }))));
  }
  return jobs;
}

/* ---------- Mode « par style » : ce style, mais pour toi ---------- */
function styleJobs(style: string, adventure: number, likes: ReturnType<typeof liked>, artistPool: string[]): Promise<Candidate[]>[] {
  const tags = styleTags(style);
  const tag = tags[0];
  const matches = (artistTagList: string[]) => artistTagList.some((x) => tags.some((tg) => x === tg || x.includes(tg)));
  // Plus on est aventureux, plus on va loin dans les playlists Deezer (titres et artistes moins connus).
  const page = () => (adventure <= 2 ? 1 : adventure === 3 ? rand(1, 2) : rand(2, 5));
  const label = `Style : ${style}`;
  const jobs: Promise<Candidate[]>[] = [];

  // 1. Tes artistes (surtout ceux aimés dans ce style) → artistes proches qui jouent ce style.
  const likedHere = likes.filter((l) => l.style?.toLowerCase() === style.toLowerCase());
  const seeds = [...new Set([...likedHere.map((l) => firstArtist(l.artist)), ...pick(artistPool, 4)])].slice(0, 5);
  jobs.push((async () => {
    const sims = (await Promise.all(seeds.map((a) => similarArtists(a, 25).then((l) => l.map((x) => ({ ...x, seed: a })))))).flat();
    const zone = adventure <= 2 ? sims.filter((x) => x.match >= 0.3) : sims;
    const cands = pick(zone, 18);
    const withTags = await mapLimit(cands, 6, async (c) => ({ c, t: await artistTags(c.name) }));
    const inStyle = withTags.filter(({ t }) => matches(t)).slice(0, 5);
    const tops = await Promise.all(inStyle.map(({ c }) => artistTopTracks(c.name, 8).then((ts) => ({ c, ts }))));
    return tops.flatMap(({ c, ts }) => pick(adventure >= 4 ? ts.slice(2) : ts, 2).map((t) => ({
      name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: false, kind: "near" as const,
      score: 1 + c.match * 0.5 + Math.random() * 0.3,
      why: `${label} · proche de ${c.seed}`,
    })));
  })());

  // 2. Titres aimés dans ce style → titres similaires.
  for (const l of pick(likedHere, 2)) {
    jobs.push(similarTracks(firstArtist(l.artist), l.name, 30).then((list) => list.map((x) => ({
      name: x.name, artist: x.artist, dz: x.dz, sameArtistOk: adventure <= 2, kind: "track" as const,
      score: 0.8 + (x.match ?? 0) * 0.5 + Math.random() * 0.3,
      why: `${label} · parce que tu as aimé « ${l.name} »`, seed: trackKey(l.artist, l.name),
    }))));
  }

  // 3. Classement des titres du style (+ un style voisin pour varier quand on est aventureux).
  jobs.push((async () => {
    const sim = adventure >= 3 ? pick((await tagSimilar(tag)).slice(0, 6), 1) : [];
    const lists = await Promise.all([...new Set([tag, ...tags.slice(1, 2), ...sim])].map(async (tg) => ({ tg, ts: await tagTopTracks(tg, 50, page()) })));
    return lists.flatMap(({ tg, ts }) => pick(ts, tags.includes(tg) ? 10 : 4).map((t) => ({
      name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: adventure <= 2, kind: "style" as const,
      score: 0.6 + Math.random() * 0.4,
      why: tags.includes(tg) ? label : `${label} · tendance ${tg}`,
    })));
  })());

  // 4. Artistes du style moins connus (pépites) → un de leurs titres phares.
  jobs.push((async () => {
    const artists = await tagTopArtists(tag, 50, adventure <= 2 ? 1 : rand(2, adventure >= 4 ? 6 : 3));
    const tops = await Promise.all(pick(artists, 4).map((a) => artistTopTracks(a, 5)));
    return tops.flatMap((ts) => pick(ts, 1).map((t) => ({
      name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: false, kind: "gem" as const,
      score: 0.6 + Math.random() * 0.4,
      why: adventure >= 3 ? `${label} · pépite peu connue` : label,
    })));
  })());

  return jobs;
}

// Candidats Deezer déjà filtrés (déjà likés, déjà proposés, artistes rejetés, styles bannis…) :
// aucune recherche Spotify ici, elle se fait plus tard, un titre à la fois (voir la file plus bas).
export async function candidates(token: string, count = 8, exclude: Set<string> = new Set(), tasteOverride?: Taste, style?: string, adventureOverride?: number): Promise<{ list: Candidate[]; knownIds: Set<string>; known: Set<string> }> {
  const [taste, profile, fb] = await Promise.all([tasteOverride ?? readTaste(token), readProfile(), readFeedback()]);
  // Tous tes titres likés + la playlist Coups de cœur (pas seulement les 20 derniers likes).
  const lib = tasteOverride ? { ids: new Set<string>(), keys: new Set<string>() } : await readLibrary(token, fb.playlistId);
  const adventure = adventureOverride ?? profile?.adventure ?? 3;
  const closeness = (5 - adventure) / 4; // 1 = rester proche, 0 = très dépaysant
  const likes = liked(fb);

  // Ce qu'on ne propose jamais : titres déjà connus, déjà proposés ou déjà notés.
  const known = new Set<string>([...fb.proposed, ...exclude]);
  // Mode playlist : ses titres ne doivent jamais être proposés.
  const plId = playlistOf(style);
  const seed = plId ? await readPlaylistSeed(token, plId) : null;
  if (seed) { style = undefined; for (const t of seed.tracks) known.add(trackKey(t.artist, t.name)); }
  const chosenArtist = artistOf(style);
  if (chosenArtist) style = undefined;
  const focused = !!seed || !!chosenArtist; // playlist ou artiste choisi : on reste dans cet univers
  for (const t of [...taste.topTracks, ...taste.savedTracks, ...fb.answers]) known.add(trackKey(t.artist, t.name));
  for (const k of lib.keys) known.add(k);
  const knownIds = new Set<string>([...(seed?.tracks.map((t) => t.id).filter((x): x is string => !!x) ?? []), ...lib.ids, ...fb.answers.map((a) => a.id), ...taste.topTracks.map((t) => t.id), ...taste.savedTracks.map((t) => t.id)]);

  const knownArtists = new Set<string>([
    ...taste.topArtists.map((a) => norm(a.name)),
    ...[...taste.topTracks, ...taste.savedTracks].map((t) => norm(firstArtist(t.artist))),
    ...(profile?.artists ?? []).map(norm),
  ]);
  const dislikes = new Map<string, number>();
  for (const a of fb.answers) if (!a.liked && !a.removed) { const k = norm(firstArtist(a.artist)); dislikes.set(k, (dislikes.get(k) ?? 0) + 1); }
  const bannedArtists = new Set([...dislikes].filter(([, n]) => n >= 2).map(([k]) => k));
  // Un style banni reste possible si tu le choisis toi-même dans le mode « par style ».
  const chosenTags = style ? styleTags(style) : [];
  const bannedTags = (profile?.bannedStyles ?? []).flatMap((s) => STYLE_TAGS[s] ?? [s.toLowerCase()]).filter((t) => !chosenTags.includes(t));

  // ---- Graines ----
  const likedSeeds = shuffle(likes.slice(0, 15)).slice(0, 3);
  // Un titre retiré des coups de cœur ne sert plus de graine, même s'il reste dans tes titres Spotify.
  const removed = removedKeys(fb);
  const trackSeeds = shuffle([...taste.topTracks, ...taste.savedTracks].filter((t) => !removed.has(t.id) && !removed.has(trackKey(t.artist, t.name))))
    .slice(0, adventure <= 2 ? 4 : 2);
  const artistPool = [...new Set([...taste.topArtists.map((a) => a.name), ...(profile?.artists ?? []), ...likes.map((l) => firstArtist(l.artist))])];
  const artistSeeds = shuffle(artistPool).slice(0, adventure >= 4 ? 4 : 2);
  const styleSeeds = shuffle(profile?.styles ?? []).slice(0, adventure >= 3 ? 2 : 1);

  const jobs: Promise<Candidate[]>[] = [];
  if (seed) jobs.push(...playlistJobs(seed, adventure));
  else if (chosenArtist) jobs.push(...artistJobs(chosenArtist, adventure));
  else if (style) jobs.push(...styleJobs(style, adventure, likes, artistPool));
  else {

  // Titres similaires (le plus « proche »)
  for (const [t, weight, verb] of [
    ...likedSeeds.map((t) => [t, 1.5, "as aimé"] as const),
    ...trackSeeds.map((t) => [t, 1, "aimes"] as const),
  ]) {
    jobs.push(similarTracks(firstArtist(t.artist), t.name, 40).then((list) => list.map((s) => ({
      name: s.name, artist: s.artist, dz: s.dz, sameArtistOk: adventure <= 2, kind: "track" as const,
      score: weight * (closeness * (s.match ?? 0) + (1 - closeness) * (1 - (s.match ?? 0)) * 0.7) + Math.random() * 0.35,
      why: `Parce que tu ${verb} « ${t.name} » — ${firstArtist(t.artist)}`, seed: trackKey(t.artist, t.name),
    }))));
  }

  // Artistes similaires → leurs titres phares (plus « dépaysant » quand on va loin dans la liste)
  for (const a of artistSeeds) {
    jobs.push((async () => {
      const sims = await similarArtists(a, 20);
      const zone = adventure <= 2 ? sims.slice(0, 6) : adventure >= 4 ? sims.slice(6, 20) : sims.slice(2, 12);
      let picks = shuffle(zone).slice(0, 3);
      // Très aventureux : on fait un saut de plus (similaires des similaires).
      if (adventure === 5 && picks[0]) {
        const far = await similarArtists(picks[0].name, 15);
        picks = [...picks, ...shuffle(far.slice(5)).slice(0, 2)];
      }
      const tops = await Promise.all(picks.map((p) => artistTopTracks(p.name, 6).then((ts) => ({ p, ts }))));
      return tops.flatMap(({ p, ts }) => shuffle(ts).slice(0, 2).map((t) => ({
        name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: false, kind: "artist" as const,
        score: 0.45 + (adventure / 5) * 0.3 + p.match * 0.2 + Math.random() * 0.35,
        why: `Proche de ${a}`,
      })));
    })());
  }

  // Styles choisis dans les questions de départ
  for (const s of styleSeeds) {
    const tag = (STYLE_TAGS[s] ?? [s])[0];
    jobs.push(tagTopTracks(tag, 100).then((list) => shuffle(list.slice(adventure >= 4 ? 20 : 0)).slice(0, 6).map((t) => ({
      name: t.name, artist: t.artist, dz: t.dz, sameArtistOk: false, kind: "style" as const,
      score: 0.35 + (adventure / 5) * 0.35 + Math.random() * 0.35,
      why: `Style : ${s}`,
    }))));
  }
  } // fin du mode « Pour toi »

  // On mélange les sources (titres similaires / artistes proches / styles) pour varier les propositions,
  // dans une proportion qui dépend du goût de la découverte.
  const src = recoSource().source;
  debug("reco", `candidats ${seed ? `playlist « ${seed.name} »` : chosenArtist ? `artiste « ${chosenArtist} »` : style ? `style « ${style} »` : "« Pour toi »"} via ${src} : aventure=${adventure}, graines titres=${likedSeeds.length + trackSeeds.length} artistes=${artistSeeds.length} styles=${styleSeeds.length}, ${jobs.length} source(s) interrogée(s)`);
  const t0 = Date.now();
  const raw = (await Promise.all(jobs)).flat().sort((a, b) => b.score - a.score);
  const byKind: Record<Kind, Candidate[]> = { track: [], artist: [], style: [], near: [], gem: [] };
  for (const c of raw) byKind[c.kind ?? "artist"].push(c);
  const pattern: Kind[] = focused ? ["track", "near", "track", "artist", "near"]
    : style
    ? (adventure <= 2 ? ["near", "style", "track", "near", "style"] : adventure >= 4 ? ["gem", "near", "style", "gem", "track"] : ["near", "style", "gem", "track", "style"])
    : adventure <= 2 ? ["track", "track", "artist", "track", "style"]
    : adventure >= 4 ? ["artist", "style", "artist", "track"] : ["track", "artist", "style", "artist", "track"];
  const all: Candidate[] = [];
  for (let i = 0; all.length < raw.length; i++) {
    const k = pattern[i % pattern.length];
    const c = byKind[k].shift() ?? Object.values(byKind).find((l) => l.length)?.shift();
    if (c) all.push(c);
  }

  // ---- Filtres ----
  const seen = new Set<string>(); const perArtist = new Map<string, number>();
  const filtered: Candidate[] = [];
  for (const c of all) {
    const key = trackKey(c.artist, c.name); const ak = norm(c.artist);
    if (known.has(key) || seen.has(key) || bannedArtists.has(ak)) continue;
    if (!focused && knownArtists.has(ak) && !(c.sameArtistOk && adventure <= 2)) continue; // le but : de nouveaux artistes
    if ((perArtist.get(ak) ?? 0) >= 1) continue;
    seen.add(key); perArtist.set(ak, 1); filtered.push(c);
    if (filtered.length >= count * 3) break;
  }

  // Styles bannis : on regarde les genres Deezer de l'artiste.
  let allowed = filtered;
  if (bannedTags.length && !focused) { // en mode playlist / artiste, c'est ton choix qui définit le style
    const tags = await mapLimit(filtered, 6, (c) => artistTags(c.artist));
    allowed = filtered.filter((_, i) => !tags[i].some((t) => bannedTags.some((b) => t === b || t.includes(b))));
  }

  const kinds = Object.entries(raw.reduce<Record<string, number>>((m, c) => { m[c.kind ?? "artist"] = (m[c.kind ?? "artist"] ?? 0) + 1; return m; }, {})).map(([k, n]) => `${k}=${n}`).join(" ");
  debug("reco", `candidats bruts=${raw.length} (${kinds || "aucun"}) → après filtres (déjà connus/proposés, artistes connus ou rejetés)=${filtered.length} → après styles bannis=${allowed.length} (${Date.now() - t0} ms)`);
  if (!raw.length) warn("reco", `aucun candidat : la source ${src} n'a rien renvoyé.`);
  return { list: allowed, knownIds, known };
}

// Version « tout de suite » (utilisée pour les essais) : candidats puis recherche Spotify jusqu'à `count` titres.
export async function generate(token: string, count = 8, exclude: Set<string> = new Set(), tasteOverride?: Taste, style?: string, adventureOverride?: number): Promise<Reco[]> {
  const { list, knownIds, known } = await candidates(token, count, exclude, tasteOverride, style, adventureOverride);
  const out: Reco[] = [];
  for (const c of list) {
    if (out.length >= count) break;
    const r = await resolveOnSpotify(c, token).catch(() => null);
    if (r && !knownIds.has(r.id) && !known.has(trackKey(r.artist, r.name)) && !out.some((o) => o.id === r.id)) out.push(r);
  }
  return out;
}

/* ---------- Files d'attente côté serveur (une par mode / style) ----------
 * La file garde des candidats Deezer. Une carte ne coûte AUCUN appel Spotify : elle est servie avec
 * l'extrait Deezer de 30 s. Si le titre a déjà été cherché sur Spotify (cache disque), on reprend le
 * résultat : trouvé → carte « Spotify » (écoute complète immédiate) ; introuvable → écarté d'office. */
type Q = { cands: Candidate[]; ready: Reco[]; filling: Promise<void> | null; resolving: Promise<void> | null };
const g = globalThis as unknown as { __recoQueues3?: Map<string, Q> };
const queues: Map<string, Q> = g.__recoQueues3 ?? (g.__recoQueues3 = new Map());
const qKey = (style?: string) => (style ?? "").trim().toLowerCase();
function getQueue(style?: string): Q {
  const k = qKey(style);
  let q = queues.get(k);
  if (!q) { q = { cands: [], ready: [], filling: null, resolving: null }; queues.set(k, q); }
  return q;
}

// Ajoute des candidats (Deezer seulement, gratuit côté Spotify hors goûts/bibliothèque en cache).
function fillCandidates(token: string, style?: string): Promise<void> {
  const queue = getQueue(style);
  if (!queue.filling) {
    const inQueue = new Set([...queue.cands, ...queue.ready].map((c) => trackKey(c.artist, c.name)));
    queue.filling = candidates(token, 10, inQueue, undefined, style || undefined)
      .then(({ list }) => { queue.cands.push(...list); debug("reco", `file « ${qKey(style) || "pour toi"} » : +${list.length} candidat(s), total ${queue.cands.length}`); })
      .catch((e) => { console.error("Découvertes :", e instanceof Error ? e.stack ?? e.message : e); if (e instanceof RateLimitError) throw e; })
      .finally(() => { queue.filling = null; });
  }
  return queue.filling;
}

// Un titre est-il toujours nouveau ? (tu as pu le liker dans Spotify entre-temps)
function stillNew(r: Reco, lib: Library, answered: Set<string>, proposed: Set<string>) {
  const k = trackKey(r.artist, r.name);
  return !lib.ids.has(r.id) && !lib.keys.has(k) && !answered.has(r.id) && !proposed.has(k);
}

// Candidat Deezer → carte, sans appel Spotify (null : déjà connu comme introuvable sur Spotify, ou rien à écouter).
function toReco(c: Candidate): Reco | null | "introuvable" {
  const known = cachedSearch(c.artist, c.name);
  if (known === null) return "introuvable";
  if (known) return { ...known, why: c.why, spotify: true, dz: c.dz?.id, preview: c.dz?.preview ?? null, image: known.image ?? c.dz?.image ?? null, seed: c.seed };
  if (!c.dz) return null;
  return { id: `${DZ_PREFIX}${c.dz.id}`, name: c.name, artist: c.artist, album: c.dz.album, image: c.dz.image,
    url: spotifySearchUrl(c.artist, c.name), preview: c.dz.preview, why: c.why, dz: c.dz.id, seed: c.seed };
}

// Trouve le prochain titre affichable (aucun appel Spotify).
async function resolveOne(token: string, style?: string): Promise<Reco | null> {
  const queue = getQueue(style);
  const fb = await readFeedback();
  const lib = await readLibrary(token, fb.playlistId);
  const answered = new Set(fb.answers.map((a) => a.id));
  const proposed = new Set([...fb.proposed, ...queue.ready.map((r) => trackKey(r.artist, r.name))]);
  const plId = playlistOf(style);
  if (plId) { // déjà dans la playlist (même titre sous un autre nom chez Spotify) : écarté
    const seed = await readPlaylistSeed(token, plId);
    for (const t of seed.tracks) { proposed.add(trackKey(t.artist, t.name)); if (t.id) answered.add(t.id); }
  }
  const removed = removedKeys(fb);
  let refills = 0; let hidden = 0;
  while (true) {
    if (!queue.cands.length) {
      if (refills++ >= 2) break;
      await fillCandidates(token, style);
      if (!queue.cands.length) continue;
    }
    const c = queue.cands.shift()!;
    if (fromRemoved(c, removed)) continue; // préparé à partir d'un titre retiré des coups de cœur
    const r = toReco(c);
    if (r === "introuvable") { hidden++; continue; }
    if (r && stillNew(r, lib, answered, proposed)) {
      if (hidden) debug("reco", `${hidden} titre(s) écarté(s) : introuvables sur Spotify (déjà cherchés)`);
      return r;
    }
  }
  debug("reco", `aucun titre trouvé (recharges=${refills}, introuvables écartés=${hidden}, candidats restants=${queue.cands.length})`);
  return null;
}

// Prépare un seul titre d'avance, en arrière-plan.
function prefetch(token: string, style?: string) {
  const queue = getQueue(style);
  if (queue.resolving || queue.ready.length >= 1) return;
  queue.resolving = resolveOne(token, style)
    .then((r) => { if (r) queue.ready.push(r); })
    .catch((e) => debug("reco", "préchargement interrompu :", e instanceof Error ? e.message : e))
    .finally(() => { queue.resolving = null; });
}

export async function nextReco(token: string, style?: string): Promise<Reco | null> {
  const queue = getQueue(style);
  if (queue.resolving && !queue.ready.length) await queue.resolving; // la prochaine était déjà en préparation
  const fb = await readFeedback();
  const lib = await readLibrary(token, fb.playlistId);
  const answered = new Set(fb.answers.map((a) => a.id));
  const proposed = new Set(fb.proposed);
  let r: Reco | null = null;
  const removed = removedKeys(fb);
  while (queue.ready.length && !r) { const c = queue.ready.shift()!; if (!fromRemoved(c, removed) && stillNew(c, lib, answered, proposed)) r = c; }
  if (!r) r = await resolveOne(token, style);
  // Les liens d'extrait Deezer expirent vite (~15 min) : on en reprend un neuf (1 appel Deezer, gratuit).
  if (r?.dz) { const f = await freshTrack(r.dz); if (f) r = { ...r, preview: f.preview ?? r.preview ?? null }; }
  debug("reco", `prochain titre ${style ? `(style « ${style} »)` : "(pour toi)"} → ${r ? `« ${r.artist} — ${r.name} » [${r.why}] ${r.spotify ? "(déjà connu sur Spotify)" : "(extrait Deezer)"}` : "aucun"} ; file : ${queue.cands.length} candidat(s), ${queue.ready.length} prêt(s)`);
  if (r) { const k = trackKey(r.artist, r.name); await updateFeedback((f) => { f.proposed = [k, ...f.proposed].slice(0, 2000); }); }
  prefetch(token, style);
  if (queue.cands.length < 4) void fillCandidates(token, style).catch(() => {});
  return r;
}

// Retrouve une carte Deezer sur Spotify (« Écouter en entier », « J'aime », ajout) : 1 recherche au plus,
// gardée sur disque. null = introuvable sur Spotify. RateLimitError si la recherche Spotify est en pause.
export async function resolveReco(r: Reco, token: string): Promise<Reco | null> {
  if (!r.id.startsWith(DZ_PREFIX)) return r; // déjà un titre Spotify
  const found = await resolveOnSpotify({ name: r.name, artist: r.artist, why: r.why }, token);
  return found ? { ...found, preview: r.preview ?? null, dz: r.dz, image: found.image ?? r.image } : null;
}

// Lien d'extrait neuf (le précédent a expiré).
export async function freshPreview(dzId: number) { return (await freshTrack(dzId))?.preview ?? null; }

// Après un changement de réponses aux questions, on repart de files neuves.
export function resetQueue() { queues.clear(); }
