import Link from "next/link";

// Barre du haut, commune à toutes les pages.
export default function Nav({ user, active }: { user?: { name: string; image: string | null } | null; active?: "home" | "discover" | "playlists" | "dupes" }) {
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
          <span className="nav-name">{user.name}</span>
          {user.image
            ? <img className="avatar" src={user.image} alt="" />
            : <span className="avatar">{user.name.charAt(0).toUpperCase()}</span>}
          <a className="btn ghost" href="/api/auth/logout">Déconnexion</a>
        </div>
      )}
    </header>
  );
}
