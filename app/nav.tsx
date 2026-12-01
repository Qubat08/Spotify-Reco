import Link from "next/link";
import AccountMenu from "./account-menu";

// Barre du haut, commune à toutes les pages.
export default function Nav({ user, active }: { user?: { name: string; image: string | null } | null; active?: "home" | "discover" | "playlists" | "history" | "dupes" }) {
  return (
    <header className="nav">
      <div className="nav-left">
        <Link href="/" className="brand">
          <span className="brand-logo">♪</span>
          Spotify Reco
        </Link>
        {user && (
          <nav className="nav-links">
            <Link href="/" className={active === "home" ? "on" : ""}>Accueil</Link>
            <Link href="/decouvrir" className={active === "discover" ? "on" : ""}>Découvrir</Link>
            <Link href="/playlists" className={active === "playlists" ? "on" : ""}>Playlists</Link>
            <Link href="/doublons" className={active === "dupes" ? "on" : ""}>Doublons</Link>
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
