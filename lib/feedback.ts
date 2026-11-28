// Tes réponses « j'aime / j'aime pas » sur les découvertes, stockées en local dans data/feedback.json.
import { promises as fs } from "fs";
import path from "path";

export type Answer = {
  id: string;            // id Spotify du titre
  name: string;
  artist: string;
  image: string | null;
  url: string;
  liked: boolean;
  why: string;           // pourquoi il avait été proposé
  removed?: boolean;     // retiré des coups de cœur (reste « déjà vu », ne compte pas comme un rejet)
  style?: string;        // style choisi sur la page Découvrir (absent = mode « Pour toi »)
  at: string;
};

export type Feedback = {
  answers: Answer[];          // plus récent en premier
  proposed: string[];         // clés « artiste|titre » déjà proposées (jamais reproposées)
  playlistId?: string;        // playlist « Spotify Reco – Coups de cœur »
  inPlaylist: string[];       // ids déjà ajoutés à la playlist
};

const FILE = path.join(process.cwd(), "data", "feedback.json");

export async function readFeedback(): Promise<Feedback> {
  try {
    const f = JSON.parse(await fs.readFile(FILE, "utf-8"));
    return { answers: f.answers ?? [], proposed: f.proposed ?? [], playlistId: f.playlistId, inPlaylist: f.inPlaylist ?? [] };
  } catch {
    return { answers: [], proposed: [], inPlaylist: [] };
  }
}

// Les écritures passent l'une après l'autre pour ne jamais s'écraser.
let chain: Promise<unknown> = Promise.resolve();
export function updateFeedback(fn: (f: Feedback) => void | Promise<void>): Promise<Feedback> {
  const run = chain.then(async () => {
    const f = await readFeedback();
    await fn(f);
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(f, null, 2), "utf-8");
    return f;
  });
  chain = run.catch(() => {});
  return run;
}

export const liked = (f: Feedback) => f.answers.filter((a) => a.liked);

// Clé pour reconnaître un même titre entre Spotify et Last.fm (sans accents, « remaster », etc.).
export const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\s*[\(\[].*?[\)\]]/g, "")          // (feat. …), (Live), [Remastered]…
    .replace(/\s+-\s+.*$/, "")                    // « - Remastered 2010 », « - Radio Edit »…
    .replace(/\s+(feat|ft|featuring)\.?\s.*$/, "")  // feat. sans parenthèses
    .replace(/[^a-z0-9]+/g, " ").trim();
export const trackKey = (artist: string, name: string) => `${norm(artist.split(",")[0])}|${norm(name)}`;
