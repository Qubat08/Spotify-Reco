import Link from "next/link";

// Barre du haut, commune à toutes les pages.
export default function Nav({ user }: { user?: { name: string; image: string | null } | null }) {
  return (
    <header className="nav">
      <Link href="/" className="brand">
        <span className="brand-logo">♪</span>
        Spotify Reco
      </Link>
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
