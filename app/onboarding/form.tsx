"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Profile } from "@/lib/profile";

const ADVENTURE = ["", "Rester très proche de mes goûts", "Plutôt proche", "Un peu des deux", "Plutôt dépaysant", "Surprends-moi complètement"];

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="card step">
      <span className="step-num">{n}</span>
      <div className="step-body">
        <h2>{title}</h2>
        {hint && <p className="hint">{hint}</p>}
        {!hint && <div style={{ height: 12 }} />}
        {children}
      </div>
    </div>
  );
}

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
      <Step n={1} title="Quels styles écoutes-tu en général ?" hint="Choisis-en autant que tu veux.">
        <div className="chips">
          {choices.map((s) => (
            <button type="button" key={s} className={`chip ${styles.includes(s) ? "on" : ""}`}
              onClick={() => toggle(styles, setStyles, banned, setBanned, s)}>{s}</button>
          ))}
        </div>
      </Step>
      <Step n={2} title="Un style à bannir ?" hint="On n'en proposera jamais.">
        <div className="chips">
          {choices.map((s) => (
            <button type="button" key={s} className={`chip ${banned.includes(s) ? "ban" : ""}`}
              onClick={() => toggle(banned, setBanned, styles, setStyles, s)}>{s}</button>
          ))}
        </div>
      </Step>
      <Step n={3} title="Quelques artistes que tu adores ?" hint="Séparés par des virgules.">
        <input className="input" value={artists} onChange={(e) => setArtists(e.target.value)}
          placeholder="ex. The Beatles, Daft Punk, Angèle" />
      </Step>
      <Step n={4} title="Tu veux des découvertes plutôt…">
        <input className="range" type="range" min={1} max={5} value={adventure} onChange={(e) => setAdventure(Number(e.target.value))} />
        <div className="range-labels"><span>Proches de mes goûts</span><span>Totalement nouvelles</span></div>
        <p className="range-value">{ADVENTURE[adventure]}</p>
      </Step>
      <div className="form-actions">
        <Link className="btn secondary" href="/">Annuler</Link>
        <button className="btn" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</button>
      </div>
    </form>
  );
}
