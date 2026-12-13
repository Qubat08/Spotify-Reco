<div align="center">

# 🎧 Spotify Reco

**Trouve ta prochaine obsession musicale.**

Un site perso, qui tourne en local, pour découvrir des titres d'artistes que tu ne connais pas encore,
à partir de tes goûts Spotify et des recommandations de Deezer.

![Next.js](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Desktop-2496ed?logo=docker&logoColor=white)
![Spotify](https://img.shields.io/badge/Spotify-Web%20API-1ed760?logo=spotify&logoColor=white)
![Deezer](https://img.shields.io/badge/Deezer-API-a238ff?logo=deezer&logoColor=white)
![Réalisé par IA](https://img.shields.io/badge/R%C3%A9alis%C3%A9%20par-IA%20(Claude)-d97757?logo=anthropic&logoColor=white)

<a href="docs/screenshots/decouvrir.jpg?v=2"><img src="docs/screenshots/apercu/decouvrir.jpg?v=2" alt="Page Découvrir" width="480"></a>

<sub>Captures réalisées avec des données fictives (artistes et titres inventés).</sub>

> 🤖 **Ce projet a été entièrement réalisé par une IA** ([Claude](https://claude.ai), via Claude Code), à partir des demandes de son propriétaire. [En savoir plus](#-réalisé-par-ia)

</div>

---

## Sommaire

- [Fonctionnalités](#-fonctionnalités)
- [Aperçu](#-aperçu)
- [Comment ça marche](#-comment-ça-marche)
- [Installation avec Docker](#-installation-avec-docker)
- [Configuration Spotify](#-configuration-spotify)
- [Tes données](#-tes-données)
- [Quota Spotify](#-quota-spotify)
- [Développement](#-développement)
- [Structure du projet](#-structure-du-projet)
- [Réalisé par IA](#-réalisé-par-ia)

## ✨ Fonctionnalités

| | |
|---|---|
| 🎯 **Questions de départ** | Styles écoutés, styles à bannir, artistes adorés et niveau d'aventure (« proche de mes goûts » ↔ « totalement nouveau »). Modifiables à tout moment. |
| 👤 **Tes goûts Spotify** | Artistes et titres du moment, genres dominants et derniers likes, sur l'accueil. |
| 💚 **J'aime / j'aime pas** | Une carte à la fois sur la page Découvrir. Chaque réponse affine les propositions suivantes, avec la raison affichée (« Parce que tu aimes… »). |
| 🎨 **Découverte par style** | Pastilles (Indie, Jazz, Électro…) ou n'importe quel style tapé à la main (shoegaze, city pop…). |
| 🎤 **Découverte par artiste** | Bascule « Artiste » dans le champ de recherche de Découvrir : tape un artiste (vérifié sur Deezer) et Découvrir ne propose que ses titres à lui que tu ne connais pas encore (titres populaires d'abord, puis le reste de ses albums ; plus de titres méconnus si tu aimes l'aventure). L'artiste reste en pastille pour y revenir. |
| 🎵 **Enrichis ma playlist** | Choisis une de tes playlists Spotify (ex. musiques de film) : Découvrir ne propose que des titres dans son esprit, absents de la playlist, à y ajouter d'un clic. La playlist est lue une fois puis gardée en cache (relue seulement si elle change). |
| ▶️ **Lecteur intégré** | Chaque carte Découvrir joue l'extrait Deezer de 30 s ; « 🎧 Écouter en entier » lance le titre complet via le Web Playback SDK (Spotify Premium). Lecture automatique des cartes désactivable. |
| 📂 **Playlists** | Ajout d'un titre ou de tous tes coups de cœur à une playlist existante, à une nouvelle, ou à tes Titres likés. |
| 🎛️ **Playlist sur mesure** | Page Playlists : « 30 titres pour courir / travailler / dîner… » (moments prêts ou texte libre, un ou plusieurs styles et/ou artistes facultatifs, mélange mes artistes / équilibré / découvertes). Avec la bascule **Style / Artiste** (comme dans Découvrir), un artiste choisi apporte uniquement ses propres titres (les plus populaires puis ceux de ses albums) ; avec des styles en plus, ses titres alternent avec ceux des styles. La playlist est préparée avec Deezer et tes goûts, gardée sur ton PC et retouchable (retirer, glisser-déposer, remplacer, épingler puis régénérer, ajouter un titre). Les boutons ⏮ / ⏭ du lecteur passent au titre précédent / suivant de la playlist (extrait 30 s, ou titre complet si tu écoutes en entier). Elle n'est créée (ou mise à jour) sur Spotify que sur ton clic. |
| 🧹 **Chasse aux doublons** | Page Doublons : repère le même morceau en double dans une playlist ou dans tes titres likés, même sous une autre fiche Spotify (remaster, version single / album, compilation). Les autres versions (live, remix…) sont signalées sans être cochées. Retrait après confirmation, à partir des copies en cache (très peu d'appels Spotify). |
| 🕘 **Historique des découvertes** | Tout ce que tu as aimé, refusé, passé ou ajouté depuis Découvrir, avec le taux de « j'aime » par style (et par playlist enrichie), tes artistes les plus aimés et une liste filtrable. « Continuer → » relance Découvrir sur un style. Accessible depuis le menu de ta photo de profil, en haut à droite (avec le thème et Déconnexion). Aucun appel Spotify. |
| 🚫 **Pas de doublons** | Les titres déjà likés, déjà dans tes playlists, les styles bannis et les artistes rejetés ne sont jamais proposés. |
| 🌗 **Thème clair ou sombre** | Au choix dans le menu de ta photo de profil : Clair, Sombre ou Auto (suit le réglage de ton appareil). Mémorisé dans ton navigateur. |
| ⌨️ **Clavier** | `←` j'aime pas · `→` j'aime · `↓` passer · `espace` écouter. |
| 🖥️ **Appli Spotify** | Les liens « Ouvrir dans Spotify » ouvrent directement l'application de bureau. |

## 📸 Aperçu

Clique sur une capture pour voir la page entière.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/screenshots/connexion.jpg"><img src="docs/screenshots/apercu/connexion.jpg" alt="Connexion" width="100%"></a><p align="center"><b>Connexion</b><br><sub>Un clic pour connecter ton compte Spotify.</sub></p></td>
    <td width="50%" valign="top"><a href="docs/screenshots/questions.jpg"><img src="docs/screenshots/apercu/questions.jpg" alt="Questions de départ" width="100%"></a><p align="center"><b>Questions de départ</b><br><sub>Tes styles, ce que tu bannis, ton goût de l'aventure.</sub></p></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/screenshots/style.jpg"><img src="docs/screenshots/apercu/style.jpg" alt="Découverte par style" width="100%"></a><p align="center"><b>Découverte par style</b><br><sub>Ici le jazz, en partant de tes goûts.</sub></p></td>
    <td valign="top"><a href="docs/screenshots/playlist.jpg"><img src="docs/screenshots/apercu/playlist.jpg" alt="Ajout à une playlist" width="100%"></a><p align="center"><b>Ajout à une playlist</b><br><sub>Recherche, nouvelle playlist ou Titres likés.</sub></p></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/screenshots/doublons.jpg"><img src="docs/screenshots/apercu/doublons.jpg" alt="Chasse aux doublons" width="100%"></a><p align="center"><b>Chasse aux doublons</b><br><sub>Même fiche en double, remaster, autres versions (live…), avec écoute de chaque version.</sub></p></td>
    <td valign="top"><a href="docs/screenshots/doublons-confirmation.jpg"><img src="docs/screenshots/apercu/doublons-confirmation.jpg" alt="Confirmation du retrait" width="100%"></a><p align="center"><b>Confirmation du retrait</b><br><sub>Rien n'est retiré sans ta validation.</sub></p></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/screenshots/playlists-sur-mesure.jpg"><img src="docs/screenshots/apercu/playlists-sur-mesure.jpg" alt="Playlist sur mesure" width="100%"></a><p align="center"><b>Playlist sur mesure</b><br><sub>« 20 titres pour une soirée », électro + Daft Punk + Justice : préparée dans le site, retouchable, créée sur Spotify d'un clic.</sub></p></td>
    <td valign="top"><a href="docs/screenshots/historique.jpg"><img src="docs/screenshots/apercu/historique.jpg" alt="Historique des découvertes" width="100%"></a><p align="center"><b>Historique des découvertes</b><br><sub>Tes réponses par style, tes artistes préférés et la liste complète, filtrable.</sub></p></td>
  </tr>
</table>

<details>
<summary><b>Voir l'accueil en entier</b></summary>
<br>
<p align="center"><img src="docs/screenshots/accueil.jpg" alt="Accueil" width="760"></p>
</details>

## 🧠 Comment ça marche

```
 Spotify (tes tops, tes likes, tes playlists)
        │
        ▼
 Tes goûts + tes réponses aux questions + tes j'aime / j'aime pas
        │
        ▼
 Deezer : artistes similaires, radio d'un artiste, playlists d'un style
        │
        ▼
 Filtre : déjà likés, déjà en playlist, styles bannis, artistes rejetés
        │
        ▼
 Carte avec l'extrait Deezer de 30 s ──▶ j'aime / j'aime pas
        │
        ▼
 Recherche Spotify seulement à la demande (« Écouter en entier », « J'aime », ajout)
```

Les recommandations viennent de l'API publique Deezer (gratuite, sans clé), car Spotify a fermé ses API de recommandation aux nouvelles applis
et Last.fm réserve désormais son API aux abonnés Pro.
Spotify sert à lire tes goûts, à jouer les titres et à gérer tes playlists.

## 🐳 Installation avec Docker

**Prérequis :** [Docker Desktop](https://www.docker.com/products/docker-desktop/), un compte **Spotify Premium** et les clés décrites [plus bas](#-configuration-spotify).

```bash
git clone https://github.com/Qubat08/Spotify-Reco.git
cd Spotify-Reco
cp .env.example .env.local      # puis remplis les clés
docker compose up -d --build
```

Ouvre ensuite **http://127.0.0.1:3000**. Utilise bien `127.0.0.1` et pas `localhost`, sinon la connexion Spotify échoue.

Le conteneur `spotify-reco` apparaît dans Docker Desktop, d'où tu peux le démarrer, l'arrêter ou lire son journal.

| Action | Commande |
|---|---|
| Arrêter | `docker compose stop` |
| Redémarrer | `docker compose restart` |
| Voir le journal | `docker compose logs -f` |
| Mettre à jour | `git pull` puis `docker compose up -d --build` |

Bon à savoir :
- Les clés de `.env.local` sont lues au démarrage et ne sont jamais copiées dans l'image.
- Le port n'est publié que sur `127.0.0.1`, le site n'est donc pas visible depuis le réseau.
- Le conteneur redémarre tout seul avec Docker Desktop (`restart: unless-stopped`).

## 🔑 Configuration Spotify

Toutes les clés vont dans `.env.local`, qui n'est jamais envoyé sur GitHub :

```ini
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
SPOTIFY_REDIRECT_URI=http://127.0.0.1:3000/api/auth/callback
```

**Spotify**
1. Crée une appli sur le [Spotify Developer Dashboard](https://developer.spotify.com/dashboard). Depuis 2026, il faut un compte Premium pour en créer une.
2. Coche **Web API** et **Web Playback SDK**.
3. Ajoute la Redirect URI exacte `http://127.0.0.1:3000/api/auth/callback` (Spotify refuse `localhost`).
4. Copie le Client ID et le Client Secret dans `.env.local`.

**Deezer** : aucune clé à créer.

<details>
<summary>Autorisations demandées à Spotify</summary>

- `user-top-read`, `user-library-read`, `user-library-modify` : tes tops et tes titres likés.
- `playlist-read-private`, `playlist-read-collaborative`, `playlist-modify-private`, `playlist-modify-public` : lire tes playlists et y ajouter des titres.
- `streaming`, `user-read-playback-state`, `user-modify-playback-state` : le lecteur intégré.
- `user-read-email`, `user-read-private` : ton nom et le type de compte (Premium).
</details>

## 💾 Tes données

Tout reste sur ton PC, dans le dossier `data/` (monté dans le conteneur, et exclu de Git) :

| Fichier | Contenu |
|---|---|
| `profile.json` | Tes réponses aux questions de départ |
| `feedback.json` | Tes j'aime / j'aime pas |
| `history.json` | Historique des découvertes (j'aime, j'aime pas, passés, ajouts), 5000 derniers événements |
| `*-cache.json` | Caches (likes, tops, playlists, recherches) pour limiter les appels à Spotify |
| `generated-playlists.json` | Tes playlists sur mesure (page Playlists) |
| `spotify-cooldown.json` | Pause éventuelle imposée par Spotify |

Pour repartir de zéro, supprime le contenu de `data/`.

## 🚦 Quota Spotify

Une appli Spotify en mode développement a un quota d'appels faible. Le site est conçu pour l'économiser :

- **Recherche à la demande** : une carte Découvrir ne coûte aucune recherche Spotify (extrait Deezer). Le titre n'est cherché qu'au clic sur « Écouter en entier », « J'aime » ou à l'ajout à une playlist. Un titre introuvable est écarté et n'est plus jamais reproposé.
- **Caches sur disque** : tops et profil 24 h, playlists 1 h, likes synchronisés par petits morceaux.
- **Garde-fou** : 3 appels en parallèle au plus, 20 appels par 30 s et 10 recherches par minute.
- **Pause automatique** : si Spotify répond « trop de requêtes » (429), seul le type d'appel concerné est mis en pause. Le reste du site continue.

Une carte passée ou rejetée ne coûte aucun appel Spotify ; un « J'aime » en coûte un ou deux. Le détail est visible sur **http://127.0.0.1:3000/api/spotify-stats**.

Une playlist sur mesure ne coûte rien tant qu'elle reste dans le site. À la création sur Spotify : une recherche par titre jamais vu (par ISRC, au rythme de 10 par minute), puis 2 ou 3 appels pour créer et remplir la playlist.

Le bouton « ↻ Actualiser depuis Spotify » de l'accueil force la mise à jour des caches.

## 🛠️ Développement

Sans Docker, avec [Node.js](https://nodejs.org) 20 ou plus :

```bash
npm install
npm run dev        # http://127.0.0.1:3000
```

Ne lance pas `npm run dev` et le conteneur en même temps, car ils utilisent tous les deux le port 3000.

**Stack :** Next.js 16 (App Router, sortie `standalone`), React 19, TypeScript, sans base de données (fichiers JSON).

## 📁 Structure du projet

```
app/
├── page.tsx              Accueil (profil, tops, derniers likes)
├── onboarding/           Questions de départ
├── decouvrir/            Cartes j'aime / j'aime pas, styles, choix de playlist
├── playlists/            Playlists sur mesure (génération, retouches, création sur Spotify)
├── doublons/             Chasse aux doublons (playlists et titres likés)
├── historique/           Historique des découvertes et stats par style
├── account-menu.tsx      Menu de la photo de profil (Historique, thème, Déconnexion)
├── player.tsx            Lecteur Web Playback partagé
└── api/
    ├── auth/             Connexion Spotify (OAuth)
    ├── reco/             Propositions, avis, likes, ajout en playlist, styles
    ├── playlists/        Playlists sur mesure : génération, retouches, recherche, export
    ├── doublons/         Analyse et retrait des doublons
    ├── player/           Lecture sur le lecteur intégré
    └── spotify-stats/    Compteurs d'appels Spotify
lib/
├── spotify.ts            Client Spotify central (file d'attente, budget, pauses)
├── deezer.ts             Client Deezer (source des découvertes)
├── log.ts                Logs de debug (DEBUG_RECO=0 pour les couper)
├── reco.ts               Moteur de recommandation
├── library.ts            Likes et playlists (cache + synchro)
├── duplicates.ts         Détection des doublons (titres nettoyés, ISRC, durées)
├── dedupe.ts             Analyse et retrait des doublons sur Spotify
├── history.ts            Journal des découvertes et statistiques par style
├── moments.ts            Moments proposés (courir, travailler, dîner…)
├── genPlaylist.ts        Génération et stockage des playlists sur mesure
├── genExport.ts          Création sur Spotify (recherche par ISRC, en arrière-plan)
└── profile.ts, feedback.ts, taste.ts, ...
data/                     Tes données (non versionné)
docs/screenshots/         Captures du README
```

## 🤖 Réalisé par IA

Ce projet a été entièrement réalisé par une IA, **Claude** (Anthropic), via Claude Code. Aucune ligne de code n'a été écrite à la main.

L'IA s'est chargée de tout :
- la conception et le choix de la technique ;
- le code, le design et le lecteur intégré ;
- les tests sur le PC, les corrections et l'optimisation des appels Spotify ;
- l'image Docker ;
- les pull requests, ce README et ses captures.

Le rôle humain a été de décrire les besoins, de créer les applis Spotify et Last.fm (abandonné depuis), de tester le site et de valider chaque étape.

## 🗺️ Feuille de route

- [x] Connexion Spotify
- [x] Lecture de tes goûts et questions de départ
- [x] Boucle j'aime / j'aime pas, lecteur intégré, playlists
- [x] Recommandations par style
- [x] Image Docker
- [x] Lecture automatique désactivable
- [x] Écarter les titres introuvables sur Spotify
- [x] Extrait Deezer par défaut, titre complet à la demande
- [x] Historique des découvertes avec stats par style
- [x] Playlists sur mesure (courir, travailler, dîner…)

---

<div align="center"><sub>Projet perso, non affilié à Spotify ni à Deezer.</sub></div>
