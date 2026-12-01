// Détection des doublons dans une playlist ou dans tes titres likés (aucun appel Spotify : tout est calculé
// sur la copie gardée en cache).
//
// Un même morceau peut apparaître sous plusieurs fiches Spotify : remaster, version single / album,
// réédition sur une compilation, « (feat. …) », live, radio edit… On regroupe donc par
// « artiste principal + titre nettoyé », puis on qualifie chaque groupe :
//  - « exact »   : la même fiche Spotify ajoutée plusieurs fois (même id) ;
//  - « same »    : le même enregistrement sous des fiches différentes (même ISRC, ou mêmes mentions
//                  live/remix/… et durées à moins de 4 s d'écart) → on propose d'en garder un seul ;
//  - « variant » : le même morceau dans une autre version (live, remix, acoustique, radio edit…)
//                  → affiché, mais rien n'est coché d'office.
import { norm } from "./feedback";

export type DupInput = {
  pos: number;            // position réelle dans la playlist, ou rang dans les likes (0 = plus récent)
  id: string | null;
  name: string;
  artist: string;
  album?: string;
  ms?: number;
  isrc?: string;
  addedAt?: string;
  image?: string;
};
export type DupEntry = DupInput & { tags: string[]; keep: boolean };
export type DupKind = "exact" | "same" | "variant";
export type DupGroup = { key: string; kind: DupKind; title: string; artist: string; entries: DupEntry[] };

const flat = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Mentions qui changent la version (live, remix…) : le morceau reste le même, mais pas l'enregistrement.
const DISTINCT: [RegExp, string][] = [
  [/\b(live|en vivo|en directo|en concert|en public|unplugged|concert)\b/, "live"],
  [/\b(remix|rmx|rework|re ?edit|bootleg|vip)\b/, "remix"],
  [/\b(acoustic|acoustique|acustico|stripped)\b/, "acoustique"],
  [/\b(demo|maquette)\b/, "démo"],
  [/\b(instrumental|karaoke)\b/, "instrumental"],
  [/\b(sped up|slowed|nightcore|reverb)\b/, "accéléré / ralenti"],
  [/\b(radio edit|edit|short version|extended|club mix|dub)\b/, "edit"],
  [/\b(orchestral|symphonic|piano version|reprise|session|sessions|re ?recorded|taylor s version)\b/, "autre version"],
  [/\b(mix)\b/, "remix"],
];
// Mentions sans effet sur le morceau (remaster, version single, feat., bande originale…).
const NEUTRAL = /\b(remaster(ed)?|mono|stereo|deluxe|anniversary|bonus|expanded|edition|digital|restored|original|album|single|version|explicit|clean|feat|ft|featuring|with|from|bande originale|soundtrack|ost|theme|bof|\d{4})\b/;

type Part = { raw: string; distinct: string | null; neutral: boolean };

// Découpe « Titre (Live) - Remastered 2009 » en morceaux entre parenthèses / après un tiret.
function parts(name: string): Part[] {
  const segs: string[] = [];
  for (const m of name.matchAll(/[\(\[]([^\)\]]*)[\)\]]/g)) segs.push(m[1]);
  const noBrackets = name.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, "");
  const dash = noBrackets.split(/\s+[-–—]\s+/).slice(1);
  segs.push(...dash);
  const feat = noBrackets.match(/\s(feat|ft|featuring)\.?\s.*$/i);
  if (feat && !dash.length) segs.push(feat[0].trim());
  return segs.map((raw) => {
    const f = flat(raw);
    const d = DISTINCT.find(([re]) => re.test(f));
    // « Single Version », « Album Version », « Original Mix » : neutres malgré « version » / « mix ».
    const plain = /^(\d{4} )?(single|album|original|mono|stereo|remaster(ed)?)( \d{4})? (version|mix)$|^\d{4} (re)?mix$|^version (originale|album|single)$/.test(f);
    const distinct = d && !plain ? d[1] : null;
    return { raw: raw.trim(), distinct, neutral: !distinct && (plain || NEUTRAL.test(f)) };
  }).filter((p) => p.raw);
}

// Titres génériques (« Main Theme », « Intro »…) : même nom et même artiste, mais morceaux différents.
// Deux fiches sans mention live/remix… qui les distingue et de durées très différentes (> 10 s) ne sont
// donc pas reliées ; on garde ensemble les fiches reliées de proche en proche.
type Item = { entry: DupEntry; distinct: string };
function split(list: Item[]): Item[][] {
  const linked = (a: Item, b: Item) => {
    if (a.entry.id === b.entry.id) return true;
    if (a.entry.isrc && a.entry.isrc === b.entry.isrc) return true;
    if (a.distinct !== b.distinct) return true; // live / remix du même morceau
    return !a.entry.ms || !b.entry.ms || Math.abs(a.entry.ms - b.entry.ms) <= 10_000;
  };
  const parent = list.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) if (linked(list[i], list[j])) parent[find(i)] = find(j);
  const byRoot = new Map<number, Item[]>();
  list.forEach((x, i) => { const r = find(i); byRoot.set(r, [...(byRoot.get(r) ?? []), x]); });
  return [...byRoot.values()];
}

// keepLast : garder par défaut la plus grande position (likes : le plus ancien like) au lieu de la plus petite.
export function findDuplicates(tracks: DupInput[], keepLast = false): DupGroup[] {
  const groups = new Map<string, { entry: DupEntry; distinct: string }[]>();
  for (const t of tracks) {
    if (!t.id || !t.name) continue; // fichiers locaux : impossibles à retirer proprement
    const ps = parts(t.name);
    // Mentions inconnues (« Part 2 », « Interlude »…) : elles distinguent des morceaux différents.
    const other = ps.filter((p) => !p.distinct && !p.neutral).map((p) => flat(p.raw)).sort().join("+");
    const artist = norm(t.artist.split(",")[0]) || flat(t.artist);
    const title = norm(t.name) || flat(t.name);
    if (!title) continue;
    const key = `${artist}|${title}|${other}`;
    const distinct = [...new Set(ps.map((p) => p.distinct).filter(Boolean))].sort().join("+");
    const list = groups.get(key) ?? [];
    list.push({ entry: { ...t, tags: ps.map((p) => p.raw), keep: true }, distinct });
    groups.set(key, list);
  }

  const out: DupGroup[] = [];
  for (const [key0, all] of groups) {
    if (all.length < 2) continue;
    for (const [n, list] of split(all).entries()) {
      if (list.length < 2) continue;
      const key = `${key0}#${n}`;
      // Celui qu'on garde par défaut : le plus ancien ajout (première position / plus ancien like),
      // en préférant une version « simple » (sans live/remix) si le groupe mélange les versions.
      const sorted = list.slice().sort((a, b) => (keepLast ? b.entry.pos - a.entry.pos : a.entry.pos - b.entry.pos));
      const ref = sorted.find((x) => !x.distinct) ?? sorted[0];
      const sameRecording = (x: typeof ref) => {
        if (x.entry.id === ref.entry.id) return true;
        if (x.entry.isrc && ref.entry.isrc && x.entry.isrc === ref.entry.isrc) return true;
        if (x.distinct !== ref.distinct) return false;
        if (x.entry.ms && ref.entry.ms) return Math.abs(x.entry.ms - ref.entry.ms) <= 4000;
        return true;
      };
      const kind: DupKind = list.every((x) => x.entry.id === ref.entry.id) ? "exact"
        : list.every(sameRecording) ? "same" : "variant";
      // Coché « à retirer » d'office : seulement les vrais doublons (même enregistrement) ; jamais les autres versions.
      const entries = list.map((x) => ({ ...x.entry, keep: x === ref || !sameRecording(x) }))
        .sort((a, b) => a.pos - b.pos);
      out.push({ key, kind, title: ref.entry.name, artist: ref.entry.artist.split(",")[0], entries });
    }
  }
  const order: Record<DupKind, number> = { exact: 0, same: 1, variant: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
}
