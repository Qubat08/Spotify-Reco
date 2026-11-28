// Profil musical saisi dans les questions de départ, stocké en local dans data/profile.json.
import { promises as fs } from "fs";
import path from "path";

export type Profile = {
  styles: string[];        // styles écoutés en général
  bannedStyles: string[];  // styles à bannir
  artists: string[];       // quelques artistes aimés
  adventure: number;       // 1 = rester proche de mes goûts, 5 = découvertes très éloignées
  updatedAt: string;
};

export const STYLE_CHOICES = [
  "Rock", "Pop", "Hip-hop / Rap", "Électro", "Jazz", "Classique", "Metal", "Folk",
  "R&B / Soul", "Reggae", "Blues", "Funk", "Indie", "Chanson française", "Country", "Latino",
];

const FILE = path.join(process.cwd(), "data", "profile.json");

export async function readProfile(): Promise<Profile | null> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf-8"));
  } catch {
    return null;
  }
}

const cleanList = (v: unknown, max: number) =>
  Array.isArray(v)
    ? [...new Set(v.map((s) => String(s).trim()).filter(Boolean))].slice(0, max)
    : [];

export async function saveProfile(input: Partial<Profile>): Promise<Profile> {
  const styles = cleanList(input.styles, 20);
  const banned = cleanList(input.bannedStyles, 20).filter((s) => !styles.includes(s));
  const adventure = Math.min(5, Math.max(1, Math.round(Number(input.adventure) || 3)));
  const profile: Profile = {
    styles,
    bannedStyles: banned,
    artists: cleanList(input.artists, 10),
    adventure,
    updatedAt: new Date().toISOString(),
  };
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(profile, null, 2), "utf-8");
  return profile;
}
