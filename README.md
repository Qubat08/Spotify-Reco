# Spotify Reco

Site perso (en local) qui propose des découvertes musicales à partir de tes goûts Spotify,
avec des recommandations fournies par Last.fm.

## Installation

1. Installe [Node.js](https://nodejs.org) 20 ou plus récent.
2. Dans ce dossier : `npm install`
3. Copie `.env.example` en `.env.local` et remplis :
   - `SPOTIFY_CLIENT_ID` et `SPOTIFY_CLIENT_SECRET` : sur le [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), dans les « Settings » de ton appli.
   - `LASTFM_API_KEY` : sur [last.fm/api/account/create](https://www.last.fm/api/account/create).
   - Dans l'appli Spotify, la Redirect URI doit être exactement `http://127.0.0.1:3000/api/auth/callback` (Spotify refuse `localhost`).
4. Lance `npm run dev` puis ouvre **http://127.0.0.1:3000** (pas `localhost`, sinon les cookies de connexion ne suivent pas).

## Lancer avec Docker (Docker Desktop)

1. Installe [Docker Desktop](https://www.docker.com/products/docker-desktop/) et lance-le.
2. Remplis `.env.local` comme ci-dessus (les clés ne sont jamais copiées dans l'image : elles sont lues au lancement).
3. Dans ce dossier : `docker compose up -d --build`
4. Ouvre **http://127.0.0.1:3000**. Le conteneur `spotify-reco` apparaît dans Docker Desktop (démarrer / arrêter / journal).

- Tes données (profil, « j'aime / j'aime pas », caches) restent dans le dossier `data/` de ton PC.
- Après une mise à jour du code : `git pull` puis `docker compose up -d --build`.
- Le site ne doit pas tourner en même temps avec `npm run dev` (même port 3000).

## Feuille de route

1. Mise en place et connexion Spotify ✅
2. Lecture de tes goûts (top artistes/titres, titres likés) + questions de départ (styles écoutés, style à bannir…) ✅
3. Boucle « j'aime / j'aime pas » avec Last.fm (page Découvrir), lecteur Spotify intégré, ajout à une playlist ✅
4. Recommandations par style (pastilles ou n'importe quel style Last.fm, ex. « shoegaze ») ✅

## Où sont stockées tes données ?

Tes réponses aux questions de départ sont enregistrées dans `data/profile.json`, et tes « j'aime / j'aime pas » dans `data/feedback.json`, sur ton PC uniquement (ce dossier n'est pas envoyé sur GitHub).
