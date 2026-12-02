# Plex pour wako

Add-on [wako](https://wako.app) qui ajoute un bouton **Lire sur Plex** sur les fiches des films et des épisodes
quand ils sont dans **ta** bibliothèque Plex.

- Connexion avec ton compte Plex via un code sur [plex.tv/link](https://plex.tv/link), sans mot de passe à taper dans wako.
  Une configuration manuelle (adresse + jeton) est aussi possible.
- Trouve automatiquement la meilleure adresse du serveur : réseau local, puis internet, puis le relais Plex.
- Reconnaît les films et les séries par leurs identifiants IMDb/TMDB/TVDB, même si ta bibliothèque Plex est en français et wako en anglais.
- Reprend là où tu t'étais arrêté dans Plex, et te laisse choisir la version (1080p, 4K…) s'il y en a plusieurs.
- Ouvre la vidéo avec le lecteur choisi dans wako : lecteur wako, Infuse, VLC, nPlayer, Outplayer, Chromecast, Kodi…
- **Lecture directe** : le fichier original, sans perte de qualité.
  **Lecture convertie par Plex** (HLS) : à utiliser si le lecteur ne sait pas lire le fichier.

## Installer dans wako

1. Héberge ce projet (avec le dossier `dist/` déjà compilé) dans un dépôt GitHub **public**, par exemple `wako-plex`.
2. Dans wako, va dans **Réglages › Add-ons › Installer un add-on tiers** et colle l'URL du manifeste :
   `https://raw.githubusercontent.com/<ton-pseudo>/wako-plex/main/dist/manifest.json`
3. Ouvre les réglages de l'add-on **Plex**, touche **Se connecter avec Plex**, entre le code affiché sur plex.tv/link,
   puis choisis ton serveur. Tu peux aussi toucher le bouton **Connecter mon serveur Plex** directement sur une fiche film.

Hors de chez toi, active l'**accès à distance** sur ton serveur Plex (Réglages › Accès à distance). Sinon l'add-on passe
par le relais Plex, dont le débit est limité.

## Add-on AllDebrid (dossier `projects/alldebrid`, build dans `dist-alldebrid/`)

Second add-on du même dépôt, pour utiliser AllDebrid comme stockage à la demande à la place d'un disque dur.

- **Connexion** par code sur [alldebrid.com/pin](https://alldebrid.com/pin) (ou clé API en option).
- **Fiches film/épisode** : bouton **Lire depuis AllDebrid** si un fichier correspondant est dans ton compte
  (titre + année, ou SxxExx), sinon **Ajouter un magnet** (colle un lien magnet ou un hash).
- **Réglages** : zone « Ajouter un magnet » pour envoyer un magnet sans passer par une fiche.
- **Explorateur de fichiers de wako › AllDebrid** : parcours de tes magnets prêts ; toucher un fichier le débloque
  et l'ouvre avec le lecteur choisi (Infuse, VLC, nPlayer…), sans WebDAV.

Installation : `https://raw.githubusercontent.com/<ton-pseudo>/wako-plex/main/dist-alldebrid/manifest.json`

Limites : AllDebrid est un service de cache, pas un stockage permanent (les magnets inactifs finissent par expirer,
30 magnets actifs maximum, abonnement premium requis). Le WebDAV d'AllDebrid pour la bibliothèque d'Infuse n'est pas géré
par l'add-on.

## Développer

```bash
npm install --legacy-peer-deps
npm run build          # compile les deux add-ons (dist/ pour Plex, dist-alldebrid/ pour AllDebrid)
npm run build:plex     # ou build:alldebrid, un seul add-on
npm run harness:build  # mini « wako » de test (harness/)
npm run harness:test   # (Plex) charge l'add-on dans le harness avec un faux serveur Plex (Playwright)
```

Le code de l'add-on est dans `projects/plugin/src/plugin/` :

| Fichier | Rôle |
| --- | --- |
| `services/plex.service.ts` | connexion plex.tv, choix de l'adresse du serveur, recherche des films/épisodes, URLs de lecture |
| `play-button/` | bouton affiché sur les fiches film et épisode |
| `settings/` | page de réglages (aussi ouverte en fenêtre depuis le bouton) |
| `manifest.json`, `i18n/` | manifeste wako et traductions fr/en |

Pense à augmenter `version` dans `manifest.json` à chaque nouvelle publication.
