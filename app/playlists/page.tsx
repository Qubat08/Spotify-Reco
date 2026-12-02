import { redirect } from "next/navigation";
import { getAccessToken } from "@/lib/session";
import { pickImage, readMe, readTasteCopy } from "@/lib/taste";
import { readProfile, STYLE_CHOICES } from "@/lib/profile";
import { readDrafts } from "@/lib/genPlaylist";
import { exportStatus } from "@/lib/genExport";
import Nav from "../nav";
import Builder from "./builder";

export const dynamic = "force-dynamic";

export default async function PlaylistsPage() {
  const token = await getAccessToken().catch(() => null);
  if (!token) redirect("/");
  const [me, profile, drafts, copy] = await Promise.all([readMe(token), readProfile(), readDrafts(), readTasteCopy()]);
  const banned = new Set(profile?.bannedStyles ?? []);
  const styles = [...new Set([...(profile?.styles ?? []), ...STYLE_CHOICES])].filter((s) => !banned.has(s));
  // Suggestions du mode Artiste : tes artistes du moment et ceux cités à l'inscription (copies locales, aucun appel Spotify).
  const artists = [...new Map([...(copy?.taste.topArtists ?? []).map((a) => a.name), ...(profile?.artists ?? [])].map((a) => [a.toLowerCase(), a])).values()];
  return (
    <>
      <Nav active="playlists" user={{ name: me.display_name, image: pickImage(me.images) ?? me.images?.[0]?.url ?? null }} />
      <main>
        <section className="hero">
          <span className="eyebrow">Playlist sur mesure</span>
          <h1>Une playlist <span className="gradient-text">pour chaque moment</span></h1>
          <p>Dis combien de titres et pour quoi faire : courir, travailler, dîner… Ajoute des styles ou des artistes si tu veux. La playlist est préparée ici, tu la retouches
            (retirer, déplacer, remplacer, ajouter), et elle n&apos;est créée sur Spotify que lorsque tu le décides.</p>
        </section>
        <Builder initialDrafts={drafts.map((d) => ({ ...d, job: exportStatus(d.id) }))} styles={styles} artists={artists} />
      </main>
    </>
  );
}
