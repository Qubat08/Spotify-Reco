"use client";
// Menu du compte : s'ouvre au clic sur la photo de profil (Historique, Déconnexion).
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

export default function AccountMenu({ name, image, active }: { name: string; image: string | null; active?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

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
          <a href="/api/auth/logout" role="menuitem" className="danger">⎋ Déconnexion</a>
        </div>
      )}
    </div>
  );
}
