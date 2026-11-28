// Moteur de découvertes : part de tes goûts (Spotify + questions + j'aime/j'aime pas),
// demande à Last.fm des titres proches, filtre, puis retrouve chaque titre sur Spotify.
import { spotifyGet } from "./spotify";
import { readTaste, fmt, type Taste, type TasteTrack, type Track } from "./taste";
import { readProfile } from "./profile";
import { readFeedback, updateFeedback, liked, norm, trackKey } from "./feedback";
import { readLibrary, type Library } from "./library";
import { similarTracks, similarArtists, artistTopTracks, artistTags, tagTopTracks } from "./lastfm";

export type Reco = TasteTrack & { why: string };

// Pastilles de style (questions de départ) → tags Last.fm.
export const STYLE_TAGS: Record<string, string[]> = {
  "Rock": ["rock"], "Pop": ["pop"], "Hip-hop / Rap": ["hip-hop", "rap", "hip hop"], "Électro": ["electronic", "electro", "house", "techno"],
  "Jazz": ["jazz"], "Classique": ["classical"], "Metal": ["metal", "heavy metal"], "Folk": ["folk"],
  "R&B / Soul": ["rnb", "soul", "r&b"], "Reggae": ["reggae"], "Blues": ["blues"], "Funk": ["funk"],
  "Indie": ["indie", "indie rock", "indie pop"], "Chanson française": ["chanson francaise", "chanson", "french"],
  "Country": ["country"], "Latino": ["latin", "reggaeton"],
};

type Kind = "track" | "artist" | "style";
type Candidate = { name: string; artist: string; score: number; why: string; sameArtistOk: boolean; kind?: Kind };

const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const firstArtist = (a: string) => a.split(",")[0].trim();

export async function resolveOnSpotify(c: Candidate, token: string): Promise<Reco | null> {
  const q = `track:${c.name} artist:${c.artist}`;
  try {
    const r = await spotifyGet<{ tracks: { items: Track[] } }>(`/search?type=track&limit=5&q=${encodeURIComponent(q)}`, token);
    // On garde le premier résultat dont l'artiste correspond bien (évite les reprises et homonymes).
    const want = norm(c.artist);
    const same = (n: string) => n === want || (n.length > 3 && want.includes(n)) || (want.length > 3 && n.includes(want));
    const hit = r.tracks.items.find((t) => t.artists.some((a) => same(norm(a.name)))) ?? null;
    return hit ? { ...fmt(hit), why: c.why } : null;
  } catch {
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

export async function generate(token: string, count = 8, exclude: Set<string> = new Set(), tasteOverride?: Taste): Promise<Reco[]> {
  const [taste, profile, fb] = await Promise.all([tasteOverride ?? readTaste(token), readProfile(), readFeedback()]);
  // Tous tes titres likés + la playlist Coups de cœur (pas seulement les 20 derniers likes).
  const lib = tasteOverride ? { ids: new Set<string>(), keys: new Set<string>() } : await readLibrary(token, fb.playlistId);
  const adventure = profile?.adventure ?? 3;
  const closeness = (5 - adventure) / 4; // 1 = rester proche, 0 = très dépaysant
  const likes = liked(fb);

  // Ce qu'on ne propose jamais : titres déjà connus, déjà proposés ou déjà notés.
  const known = new Set<string>([...fb.proposed, ...exclude]);
  for (const t of [...taste.topTracks, ...taste.savedTracks, ...fb.answers]) known.add(trackKey(t.artist, t.name));
  for (const k of lib.keys) known.add(k);
  const knownIds = new Set<string>([...lib.ids, ...fb.answers.map((a) => a.id), ...taste.topTracks.map((t) => t.id), ...taste.savedTracks.map((t) => t.id)]);

  const knownArtists = new Set<string>([
    ...taste.topArtists.map((a) => norm(a.name)),
    ...[...taste.topTracks, ...taste.savedTracks].map((t) => norm(firstArtist(t.artist))),
    ...(profile?.artists ?? []).map(norm),
  ]);
  const dislikes = new Map<string, number>();
  for (const a of fb.answers) if (!a.liked) { const k = norm(firstArtist(a.artist)); dislikes.set(k, (dislikes.get(k) ?? 0) + 1); }
  const bannedArtists = new Set([...dislikes].filter(([, n]) => n >= 2).map(([k]) => k));
  const bannedTags = (profile?.bannedStyles ?? []).flatMap((s) => STYLE_TAGS[s] ?? [s.toLowerCase()]);

  // ---- Graines ----
  const likedSeeds = shuffle(likes.slice(0, 15)).slice(0, 3);
  const trackSeeds = shuffle([...taste.topTracks, ...taste.savedTracks]).slice(0, adventure <= 2 ? 4 : 2);
  const artistPool = [...new Set([...taste.topArtists.map((a) => a.name), ...(profile?.artists ?? []), ...likes.map((l) => firstArtist(l.artist))])];
  const artistSeeds = shuffle(artistPool).slice(0, adventure >= 4 ? 4 : 2);
  const styleSeeds = shuffle(profile?.styles ?? []).slice(0, adventure >= 3 ? 2 : 1);

  const jobs: Promise<Candidate[]>[] = [];

  // Titres similaires (le plus « proche »)
  for (const [t, weight, verb] of [
    ...likedSeeds.map((t) => [t, 1.5, "as aimé"] as const),
    ...trackSeeds.map((t) => [t, 1, "aimes"] as const),
  ]) {
    jobs.push(similarTracks(firstArtist(t.artist), t.name, 40).then((list) => list.map((s) => ({
      name: s.name, artist: s.artist, sameArtistOk: adventure <= 2, kind: "track" as const,
      score: weight * (closeness * (s.match ?? 0) + (1 - closeness) * (1 - (s.match ?? 0)) * 0.7) + Math.random() * 0.35,
      why: `Parce que tu ${verb} « ${t.name} » — ${firstArtist(t.artist)}`,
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
        name: t.name, artist: t.artist, sameArtistOk: false, kind: "artist" as const,
        score: 0.45 + (adventure / 5) * 0.3 + p.match * 0.2 + Math.random() * 0.35,
        why: `Proche de ${a}`,
      })));
    })());
  }

  // Styles choisis dans les questions de départ
  for (const s of styleSeeds) {
    const tag = (STYLE_TAGS[s] ?? [s])[0];
    jobs.push(tagTopTracks(tag, 100).then((list) => shuffle(list.slice(adventure >= 4 ? 20 : 0)).slice(0, 6).map((t) => ({
      name: t.name, artist: t.artist, sameArtistOk: false, kind: "style" as const,
      score: 0.35 + (adventure / 5) * 0.35 + Math.random() * 0.35,
      why: `Style : ${s}`,
    }))));
  }

  // On mélange les sources (titres similaires / artistes proches / styles) pour varier les propositions,
  // dans une proportion qui dépend du goût de la découverte.
  const raw = (await Promise.all(jobs)).flat().sort((a, b) => b.score - a.score);
  const byKind: Record<Kind, Candidate[]> = { track: [], artist: [], style: [] };
  for (const c of raw) byKind[c.kind ?? "artist"].push(c);
  const pattern: Kind[] = adventure <= 2 ? ["track", "track", "artist", "track", "style"]
    : adventure >= 4 ? ["artist", "style", "artist", "track"] : ["track", "artist", "style", "artist", "track"];
  const all: Candidate[] = [];
  for (let i = 0; all.length < raw.length; i++) {
    const k = pattern[i % pattern.length];
    const c = byKind[k].shift() ?? byKind.track.shift() ?? byKind.artist.shift() ?? byKind.style.shift();
    if (c) all.push(c);
  }

  // ---- Filtres ----
  const seen = new Set<string>(); const perArtist = new Map<string, number>();
  const filtered: Candidate[] = [];
  for (const c of all) {
    const key = trackKey(c.artist, c.name); const ak = norm(c.artist);
    if (known.has(key) || seen.has(key) || bannedArtists.has(ak)) continue;
    if (knownArtists.has(ak) && !(c.sameArtistOk && adventure <= 2)) continue; // le but : de nouveaux artistes
    if ((perArtist.get(ak) ?? 0) >= 1) continue;
    seen.add(key); perArtist.set(ak, 1); filtered.push(c);
    if (filtered.length >= count * 3) break;
  }

  // Styles bannis : on regarde les tags Last.fm de l'artiste.
  let allowed = filtered;
  if (bannedTags.length) {
    const tags = await mapLimit(filtered, 6, (c) => artistTags(c.artist));
    allowed = filtered.filter((_, i) => !tags[i].some((t) => bannedTags.some((b) => t === b || t.includes(b))));
  }

  // ---- Correspondance Spotify ----
  const out: Reco[] = [];
  for (let i = 0; i < allowed.length && out.length < count; i += 6) {
    const batch = await mapLimit(allowed.slice(i, i + 6), 6, (c) => resolveOnSpotify(c, token));
    // 2e contrôle sur le titre trouvé dans Spotify (son id et son vrai nom) : déjà liké ou dans la playlist → écarté.
    for (const r of batch) {
      if (!r || out.length >= count || out.some((o) => o.id === r.id)) continue;
      if (knownIds.has(r.id) || known.has(trackKey(r.artist, r.name))) continue;
      out.push(r);
    }
  }
  return out;
}

/* ---------- File d'attente côté serveur : la prochaine découverte est toujours prête ---------- */
type Q = { items: Reco[]; filling: Promise<void> | null };
const g = globalThis as unknown as { __recoQueue?: Q };
// v2 : file vidée une fois pour écarter les titres préparés avant le filtrage de la bibliothèque.
const g2 = g as unknown as { __recoQueueV?: number };
if (g2.__recoQueueV !== 2) { g.__recoQueue = undefined; g2.__recoQueueV = 2; }
const queue: Q = g.__recoQueue ?? (g.__recoQueue = { items: [], filling: null });

function fill(token: string): Promise<void> {
  if (!queue.filling) {
    const inQueue = new Set(queue.items.map((r) => trackKey(r.artist, r.name)));
    queue.filling = generate(token, 8, inQueue)
      .then((recos) => { queue.items.push(...recos); })
      .catch((e) => { console.error("Découvertes :", e); })
      .finally(() => { queue.filling = null; });
  }
  return queue.filling;
}

// Un titre de la file est-il toujours nouveau ? (tu as pu le liker dans Spotify entre-temps)
function stillNew(r: Reco, lib: Library, answered: Set<string>, proposed: Set<string>) {
  const k = trackKey(r.artist, r.name);
  return !lib.ids.has(r.id) && !lib.keys.has(k) && !answered.has(r.id) && !proposed.has(k);
}

export async function nextReco(token: string): Promise<Reco | null> {
  let r: Reco | null = null;
  // Jusqu'à 4 tournées de génération (graines tirées au hasard à chaque fois) avant d'abandonner.
  for (let attempt = 0; attempt < 4 && !r; attempt++) {
    if (!queue.items.length) await fill(token);
    const fb = await readFeedback();
    const lib = await readLibrary(token, fb.playlistId);
    const answered = new Set(fb.answers.map((a) => a.id));
    const proposed = new Set(fb.proposed);
    while (queue.items.length && !r) {
      const c = queue.items.shift()!;
      if (stillNew(c, lib, answered, proposed)) r = c;
    }
  }
  if (r) await updateFeedback((f) => { f.proposed = [trackKey(r.artist, r.name), ...f.proposed].slice(0, 2000); });
  if (queue.items.length < 4) void fill(token); // on prépare la suite en arrière-plan
  return r;
}

// Après un changement de réponses aux questions, on repart d'une file neuve.
export function resetQueue() { queue.items = []; }
