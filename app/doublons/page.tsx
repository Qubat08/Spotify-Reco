import { redirect } from "next/navigation";
import { getAccessToken } from "@/lib/session";
import { pickImage, readMe } from "@/lib/taste";
import Nav from "../nav";
import Duplicates from "./duplicates";

export const dynamic = "force-dynamic";

export default async function DoublonsPage() {
  const token = await getAccessToken().catch(() => null);
  if (!token) redirect("/");
  const me = await readMe(token);
  return (
    <>
      <Nav active="dupes" user={{ name: me.display_name, image: pickImage(me.images) ?? me.images?.[0]?.url ?? null }} />
      <main>
        <section className="hero">
          <span className="eyebrow">Ménage</span>
          <h1>Chasse aux <span className="gradient-text">doublons</span></h1>
          <p>Le même morceau en double dans une playlist ou dans tes titres likés, même sous une autre fiche Spotify
            (remaster, version single ou album, compilation, live…). Rien n&apos;est retiré sans ta confirmation.</p>
        </section>
        <Duplicates />
      </main>
    </>
  );
}
