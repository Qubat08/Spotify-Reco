import Link from "next/link";
import AccountMenu from "./account-menu";

type Active = "home" | "discover" | "playlists" | "history" | "dupes";

// Petites icônes au trait, utilisées surtout dans la barre d'onglets sur mobile.
const ICONS: Record<string, React.ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  discover: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /></>,
  playlists: <><path d="M4 6h11M4 11h11M4 16h7" /><circle cx="17.5" cy="17" r="2.5" /><path d="M20 17V8l-2.5 1" /></>,
  dupes: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
};
function Icon({ name }: { name: string }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

// Barre du haut, commune à toutes les pages (les liens passent en barre d'onglets en bas sur mobile).
export default function Nav({ user, active }: { user?: { name: string; image: string | null } | null; active?: Active }) {
  const links: { href: string; key: Active; label: string }[] = [
    { href: "/", key: "home", label: "Accueil" },
    { href: "/decouvrir", key: "discover", label: "Découvrir" },
    { href: "/playlists", key: "playlists", label: "Playlists" },
    { href: "/doublons", key: "dupes", label: "Doublons" },
  ];
  return (
    <header className="nav">
      <div className="nav-left">
        <Link href="/" className="brand">
          <span className="brand-logo" aria-hidden />
          <span>Spotify Reco</span>
        </Link>
        {user && (
          <nav className="nav-links">
            {links.map((l) => (
              <Link key={l.key} href={l.href} className={active === l.key ? "on" : ""} aria-current={active === l.key ? "page" : undefined}>
                <Icon name={l.key} />
                <span>{l.label}</span>
              </Link>
            ))}
          </nav>
        )}
      </div>
      {user && (
        <div className="nav-right">
          <AccountMenu name={user.name} image={user.image} active={active === "history"} />
        </div>
      )}
    </header>
  );
}
