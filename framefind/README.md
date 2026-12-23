# Cinema Wallah

Cinema Wallah is a local movie discovery application. Its frontend is React, TypeScript, and Vite; its API is Flask; and its movie library is persisted in SQLite. It serves the saved Weighted Hybrid model from the parent project and does not train or replace that model at application startup. The application remains in the `framefind` directory for compatibility with its existing paths and local data.

## Architecture and features

- **Backend:** `backend/app.py` loads the saved model and the local movie catalog, serves search, filtering, detail, poster, recommendation, and library APIs, and binds to loopback only.
- **Frontend:** `src/` contains the React routes, shared movie cards and poster components, search picker, collection actions, and typed API client.
- **Persistence:** `backend/library_store.py` stores Watchlist, Watched, Favorites, Likes, Dislikes, custom collections, and collection membership in `backend/instance/framefind.sqlite3` for the local owner. These records survive restarts. This local database is not an account or multi-user service.
- **Posters:** Flask uses local poster paths and artwork first, then searches TMDB for missing paths. The API key stays in the backend. Poster lookup and image responses use in-memory caches; the curated artwork is stored under `public/artwork/`.
- **Pages:** Home, Recommend, Explore, Movie Details, Collections, and About the Model.

## Prerequisites

- Python 3.11 or later. The checked project environment uses Python 3.14.7.
- Node.js 20.19 or later, or 22.12 or later, and npm (required by Vite 8).
- The required local model and catalog files described below.

## Required local assets

The app expects these files relative to the parent project directory:

- `artifacts/movie_recommender.joblib` — the saved model and feature matrix. The existing notebook creates this artifact in its final artifact-save section. Cinema Wallah does not download or regenerate it.
- `tmdb_5000_movies.csv` — the movie metadata used to populate catalog fields.

The parent notebook also expects `tmdb_5000_credits.csv` when reproducing its training workflow. The dataset source and notebook instructions are documented in [the parent project README](../README.md#dataset). Keep the source files at the parent project root under the filenames above. The model artifact and CSV files are intentionally excluded by the parent `.gitignore`; supply them locally or package them through the release's approved asset distribution. No additional artifact download URL is provided here.

## Install dependencies

Run from this `framefind` directory:

```powershell
python -m pip install -r backend/requirements.txt
npm ci
```

If the backend requirements change, reinstall them in the Python environment used to run Flask. The committed `package-lock.json` is the frontend install source of truth.

## TMDB configuration

The key belongs only in `backend/.env`, alongside `backend/app.py`:

```text
TMDB_API_KEY=your_tmdb_api_key_here
```

Copy `backend/.env.example` to `backend/.env` if needed, then edit the local file. `app.py` resolves `.env` relative to its own location. The parent `.gitignore` excludes `framefind/backend/.env` and the SQLite instance directory. Do not place the key in React environment variables or commit the `.env` file. Without a key, stored poster paths still work and unavailable posters use the fallback.

## Run locally on Windows PowerShell

Use two PowerShell windows. These commands choose ports that work with the current Vite proxy setup; the environment variables are local to each terminal.

**Terminal 1 — Flask backend:**

```powershell
Set-Location "C:\Machine Learning\Natural Language Processing\Projects\Movie Recommendator System with Machine Learning and NLP\framefind"
$env:FRAMEFIND_PORT = "8000"
$env:FRAMEFIND_WEB_PORT = "8001"
python -m backend.app
```

**Terminal 2 — React frontend:**

```powershell
Set-Location "C:\Machine Learning\Natural Language Processing\Projects\Movie Recommendator System with Machine Learning and NLP\framefind"
$env:FRAMEFIND_PORT = "8000"
$env:FRAMEFIND_WEB_PORT = "8001"
npm run dev
```

Leave both processes running and open <http://127.0.0.1:8001>. Flask defaults to port 5000 and Vite defaults to port 8001; `FRAMEFIND_PORT` and `FRAMEFIND_WEB_PORT` override them. Flask binds to `127.0.0.1` and is intended for local use only. Do not expose the development server publicly.

Check backend health at <http://127.0.0.1:8000/api/health>. A healthy response reports `model_loaded: true`.

## Recommendation behavior

The saved Weighted Hybrid representation combines overview (45%), keywords (20%), genres (20%), cast (10%), and director (5%). The original content score is cosine similarity between the selected movie's saved vector and candidate vectors. The selected movie is omitted, zero-score candidates are omitted, and movie ID breaks ties.

Runtime personalization uses only explicit Likes and Dislikes stored in SQLite. Cinema Wallah averages L2-normalized vectors for each usable preference profile. For a candidate `c`, the ranker uses:

`R(c) = (1 - λ) × S(c) + λ × P(c) - μ × N(c)`

The initial values are `λ = 0.25` and `μ = 0.15`; they are not claimed to be empirically optimal. `S(c)` remains the selected-movie cosine similarity, while `P(c)` and `N(c)` are preference-profile affinities. Favorites, Watchlist, and Watched status do not affect ranking. Disliked movies are excluded. With no usable preference profile, the original content-based order is preserved.

## Verification commands

Run from the `framefind` directory:

```powershell
python -m unittest discover -s backend/tests -v
npx tsc --noEmit -p tsconfig.json
npm run build
```

## Known limitations

- The catalog is a historical TMDB 5000 snapshot and can have incomplete metadata or posters.
- TMDB poster lookups require network access and are subject to TMDB availability and rate limits. Dynamic caches are in memory and reset when Flask restarts.
- Preferences and collections belong to one local owner; there is no sign-in, sync, or multi-user support. Back up `backend/instance/framefind.sqlite3` to preserve local data outside the machine.
- Personalized ranking uses heuristic initial weights and a single average profile per preference polarity. Offline notebook metrics use genre overlap as a proxy and do not evaluate personalized user satisfaction.
- The model artifact and datasets must be supplied locally; the app intentionally does not fetch or retrain them.
