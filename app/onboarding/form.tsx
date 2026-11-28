"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Profile } from "@/lib/profile";

const ADVENTURE = ["", "Rester très proche de mes goûts", "Plutôt proche", "Un peu des deux", "Plutôt dépaysant", "Surprends-moi complètement"];

export default function OnboardingForm({ choices, initial }: { choices: string[]; initial: Profile | null }) {
  const router = useRouter();
  const [styles, setStyles] = useState<string[]>(initial?.styles ?? []);
  const [banned, setBanned] = useState<string[]>(initial?.bannedStyles ?? []);
  const [artists, setArtists] = useState((initial?.artists ?? []).join(", "));
  const [adventure, setAdventure] = useState(initial?.adventure ?? 3);
  const [saving, setSaving] = useState(false);

  const toggle = (list: string[], set: (v: string[]) => void, other: string[], setOther: (v: string[]) => void, s: string) => {
    if (list.includes(s)) set(list.filter((x) => x !== s));
    else { set([...list, s]); setOther(other.filter((x) => x !== s)); }
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ styles, bannedStyles: banned, artists: artists.split(","), adventure }),
    });
    router.push("/");
    router.refresh();
  }

  return (
    <form onSubmit={submit}>
      <div className="card">
        <h2>Quels styles de musique écoutes-tu en général ?</h2>
        <div className="chips">
          {choices.map((s) => (
            <button type="button" key={s} className={`chip ${styles.includes(s) ? "on" : ""}`}
              onClick={() => toggle(styles, setStyles, banned, setBanned, s)}>{s}</button>
          ))}
        </div>
      </div>
      <div className="card">
        <h2>Un style de musique à bannir ?</h2>
        <div className="chips">
          {choices.map((s) => (
            <button type="button" key={s} className={`chip ${banned.includes(s) ? "ban" : ""}`}
              onClick={() => toggle(banned, setBanned, styles, setStyles, s)}>{s}</button>
          ))}
        </div>
      </div>
      <div className="card">
        <h2>Quelques artistes que tu adores ?</h2>
        <input className="input" value={artists} onChange={(e) => setArtists(e.target.value)}
          placeholder="ex. The Beatles, Daft Punk, Angèle (séparés par des virgules)" />
      </div>
      <div className="card">
        <h2>Tu veux des découvertes plutôt…</h2>
        <input type="range" min={1} max={5} value={adventure} onChange={(e) => setAdventure(Number(e.target.value))} style={{ width: "100%" }} />
        <p>{ADVENTURE[adventure]}</p>
      </div>
      <div className="card">
        <button className="btn" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</button>
      </div>
    </form>
  );
}
