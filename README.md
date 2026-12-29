# am·stram·dam

<a href="https://github.com/felix-martel/amstramdam/actions"><img src="https://img.shields.io/github/actions/workflow/status/felix-martel/amstramdam/ci.yml"></a>
<a href="https://github.com/felix-martel/amstramdam/releases"><img src="https://img.shields.io/github/v/release/felix-martel/amstramdam"></a>
<a href="https://github.com/felix-martel/amstramdam/commits/master"><img src="https://img.shields.io/github/last-commit/felix-martel/amstramdam"></a>

*Le jeu original est accessible ici : [jeux-geographiques.com](https://www.jeux-geographiques.com/)*

Le but est de localiser des villes de France et du monde le plus précisément et le plus rapidement possible, sur le modèle de Jeux Géographiques.

## Architecture

- **Backend** : Python 3.12+, Flask 3, Flask-SocketIO (`gevent-websocket` + Gunicorn), Pydantic Settings, gestion de dépendances via `uv`.
- **Frontend** : Vue 3.5 (`<script setup lang="ts">`), Pinia, TypeScript, Vite, Leaflet, FontAwesome bundlé localement.
- **Déploiement** : Image Docker multi-étapes exposant le port `8000` (configurable via `PORT`) et un healthcheck sur `/health`.

## Source des données

am·stram·dam agrège des données provenant des sources suivantes :

| Source | Licence | Utilisation |
| :-     | :-      | :-          |
| [World Cities Database](https://simplemaps.com/data/world-cities) | [Creative Commons BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Villes du monde (hors capitales) |
| [NosDonnées.FR](https://www.data.gouv.fr/fr/datasets/listes-des-communes-geolocalisees-par-regions-departements-circonscriptions-nd/) | [Open Database License](https://opendatacommons.org/licenses/odbl/summary/) | Villes de France |
| [DBpedia](http://dbpedia.org) | [Creative Commons BY-SA 3.0](http://en.wikipedia.org/wiki/Wikipedia:Text_of_Creative_Commons_Attribution-ShareAlike_3.0_Unported_License) | Événements |
| [DBpedia FR](http://fr.dbpedia.org) | [Creative Commons BY-SA 3.0](http://en.wikipedia.org/wiki/Wikipedia:Text_of_Creative_Commons_Attribution-ShareAlike_3.0_Unported_License) | Capitales, préfectures, monuments et métro parisiens |
| [data.gouv.fr](https://www.data.gouv.fr/fr/datasets/aires-et-produits-aoc-aop-et-igp/) | [Licence Ouverte](https://www.etalab.gouv.fr/wp-content/uploads/2014/05/Licence_Ouverte.pdf) | Spécialités, vins, fromages |
| [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/horaires-theoriques-du-reseau-transports-en-commun-lyonnais?locale=en) | Licence mobilité | Métro lyonnais |
| [Wikidata](https://www.wikidata.org) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | Régions naturelles |

[👉 Signaler un oubli](https://github.com/felix-martel/amstramdam/issues/new/choose)

## Développement local

Prérequis : `uv` (Python 3.12+) et Node.js 20+.

```bash
uv sync
npm ci
npm run build
```

Lancer le serveur en mode développement :

```bash
uv run python server.py --debug
```

Pour activer le rechargement à chaud (HMR) du front-end avec Vite :

```bash
# Terminal 1
npm run dev

# Terminal 2
VITE_DEV_SERVER_URL=http://localhost:5173 uv run python server.py --debug
```

## Vérifications et tests

```bash
# Backend
uv run ruff check amstramdam server.py tests
uv run ruff format --check amstramdam server.py tests
uv run mypy amstramdam
uv run pytest

# Frontend
npm run typecheck
npm run lint
npm run test
npm run build
```

## Docker

```bash
docker build -t amstramdam .
docker run --rm -p 8000:8000 -e SECRET_KEY="$(openssl rand -hex 32)" amstramdam
```

Variables d'environnement principales :

| Variable | Défaut | Description |
| :- | :- | :- |
| `PORT` | `8000` | Port HTTP d'écoute |
| `SECRET_KEY` | aléatoire | Clé de signature des sessions Flask (à définir en production) |
| `FORCE_HTTPS` | `0` | Active la redirection HTTPS, `Secure` sur les cookies et HSTS |
| `TRUST_PROXY` | `1` | Active `ProxyFix` derrière un reverse proxy |
| `ALLOWED_ORIGINS` | vide (same-origin) | Liste d'origines CORS Socket.IO séparées par des virgules |
| `IS_STAGING` | `0` | Affiche le badge `beta` sur le titre |
| `APP_VERSION` | `dev` | Version affichée en pied de page |
| `APP_COMMIT_SHA` | vide | SHA court ajouté à la version affichée |
| `EDITOR_ACCESS_KEY` / `EDITOR_COMMIT_KEY` | vide | Clés d'accès pour `/editor` et `/commit/<dataset>` |
