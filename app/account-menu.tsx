"use client";
// Menu du compte : s'ouvre au clic sur la photo de profil (Historique, thème, Déconnexion).
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

type Theme = "light" | "dark" | "auto";
const THEME_KEY = "spotifyReco.theme";
const THEMES: { key: Theme; label: string }[] = [
  { key: "light", label: "Clair" },
  { key: "dark", label: "Sombre" },
  { key: "auto", label: "Auto" },
];

// Applique le thème sur <html> ; « Auto » suit le réglage de l'appareil.
function applyTheme(t: Theme) {
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export default function AccountMenu({ name, image, active }: { name: string; image: string | null; active?: boolean }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>("auto");
  const ref = useRef<HTMLDivElement>(null);

  // Thème mémorisé dans le navigateur ; en « Auto », suit les changements de l'appareil.
  useEffect(() => {
    try { const t = localStorage.getItem(THEME_KEY); if (t === "light" || t === "dark") setTheme(t); } catch { /* ignoré */ }
  }, []);
  useEffect(() => {
    if (theme !== "auto") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("auto");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);
  const chooseTheme = (t: Theme) => {
    setTheme(t);
    try { if (t === "auto") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch { /* ignoré */ }
    applyTheme(t);
  };

  // Fermé par un clic ailleurs ou par Échap.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onClick); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div className="account" ref={ref}>
      <button className={`account-btn ${open || active ? "on" : ""}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <span className="nav-name">{name}</span>
        {image ? <img className="avatar" src={image} alt="" /> : <span className="avatar">{name.charAt(0).toUpperCase()}</span>}
        <span className="account-caret">▾</span>
      </button>
      {open && (
        <div className="account-menu" role="menu">
          <Link href="/historique" role="menuitem" className={active ? "on" : ""} onClick={() => setOpen(false)}>🕘 Historique des découvertes</Link>
          <div className="theme-pick">
            <span id="theme-label">Thème</span>
            <div className="theme-seg" role="radiogroup" aria-labelledby="theme-label">
              {THEMES.map((t) => (
                <button key={t.key} type="button" role="radio" aria-checked={theme === t.key} className={theme === t.key ? "on" : ""}
                  onClick={() => chooseTheme(t.key)}>{t.label}</button>
              ))}
            </div>
          </div>
          <a href="/api/auth/logout" role="menuitem" className="danger">⎋ Déconnexion</a>
        </div>
      )}
    </div>
  );
}
