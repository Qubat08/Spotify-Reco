import { redirect } from "next/navigation";
import { getAccessToken } from "@/lib/session";
import { pickImage, readMe } from "@/lib/taste";
import { readHistory, buildView } from "@/lib/history";
import Nav from "../nav";
import History from "./history";

export const dynamic = "force-dynamic";

// Historique des découvertes : lu depuis data/history.json, aucun appel Spotify (hors profil en cache).
export default async function HistoriquePage() {
  const token = await getAccessToken().catch(() => null);
  if (!token) redirect("/");
  const [me, events] = await Promise.all([readMe(token), readHistory()]);
  return (
    <>
      <Nav active="history" user={{ name: me.display_name, image: pickImage(me.images) ?? me.images?.[0]?.url ?? null }} />
      <main>
        <section className="hero">
          <span className="eyebrow">Historique</span>
          <h1>Tes <span className="gradient-text">découvertes</span></h1>
          <p>Tout ce que tu as aimé, passé, refusé ou ajouté depuis Découvrir, et les styles qui te réussissent le mieux.</p>
        </section>
        <History view={buildView(events)} />
      </main>
    </>
  );
}
