import { redirect } from "next/navigation";
import { getAccessToken } from "@/lib/session";
import { spotifyGet } from "@/lib/spotify";
import { pickImage } from "@/lib/taste";
import { readFeedback, liked } from "@/lib/feedback";
import { readProfile, STYLE_CHOICES } from "@/lib/profile";
import Nav from "../nav";
import Discover from "./discover";

type Me = { display_name: string; images?: { url: string; width?: number | null }[] };

export const dynamic = "force-dynamic";

export default async function DecouvrirPage({ searchParams }: { searchParams: Promise<{ style?: string }> }) {
  const { style } = await searchParams;
  const token = await getAccessToken().catch(() => null);
  if (!token) redirect("/");
  const [me, fb, profile] = await Promise.all([spotifyGet<Me>("/me", token), readFeedback(), readProfile()]);
  // Pastilles de style : les tiens d'abord, puis les autres ; les styles bannis sont masqués.
  const mine = profile?.styles ?? [];
  const banned = new Set(profile?.bannedStyles ?? []);
  const styles = [...mine, ...STYLE_CHOICES.filter((s) => !mine.includes(s))].filter((s) => !banned.has(s));
  const likes = liked(fb).map((a) => ({ id: a.id, name: a.name, artist: a.artist, album: "", url: a.url, image: a.image, why: a.why }));

  return (
    <>
      <Nav active="discover" user={{ name: me.display_name, image: pickImage(me.images) ?? me.images?.[0]?.url ?? null }} />
      <main>
        <Discover initialLikes={likes} playlistUrl={fb.playlistId ? `https://open.spotify.com/playlist/${fb.playlistId}` : null}
          pendingInPlaylist={liked(fb).filter((a) => !fb.inPlaylist.includes(a.id)).length}
          styles={styles} initialStyle={style?.trim().slice(0, 60) || null} />
      </main>
    </>
  );
}
