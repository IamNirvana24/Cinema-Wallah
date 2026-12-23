# Movie Recommendation System

A content based recommender built in Jupyter using traditional NLP and sparse scikit-learn features. The notebook covers data validation, exploratory analysis, cleaning, feature construction, five model configurations, evaluation and artifact reload.

## Dataset

The notebook expects `tmdb_5000_movies.csv` and `tmdb_5000_credits.csv` beside it. The source is the [TMDB 5000 Movie Dataset](https://www.kaggle.com/datasets/tmdb/tmdb-movie-metadata). Obtain the files from the source and observe its terms. The CSVs and generated artifacts are excluded from version control.

## Run locally

Use Python 3.11 or later in a virtual environment:

```bash
python -m venv .venv
python -m pip install -r requirements.txt
python -m jupyter lab
```

Activate the virtual environment before installing. Open `Movie_Recommendation_System.ipynb`, set the working directory to the project folder and run all cells in order. The last section writes and reloads the model in `artifacts/`. After running, call `recommend('Avatar', top_n=10, model=winner)`. Use `movie_id` to resolve duplicate titles.

## Method

The notebook validates the one to one ID join, retains the raw tables and uses a fixed 50% sample for exploration and model comparison. It parses structured metadata, extracts the first five cast members and directors, and combines these with genres, keywords and overview text. Sparse cosine similarity is computed for each query without storing a full similarity matrix.

The numerical analysis found many zero budgets and revenues. These may be placeholders; the cleaning step masks them in separate analytical columns and retains the originals. Extreme values are kept. The sample has very few unreleased films, limiting status comparisons.

## Results

The following results use 100 fixed sample queries and genre Jaccard overlap of at least one third as a relevance proxy. These are not user preference labels.

| Model | Precision@10 | Recall@10 | Hit@10 | Coverage | Genre diversity |
|---|---:|---:|---:|---:|---:|
| Weighted hybrid | 0.984 | 0.0357 | 1.00 | 0.2881 | 0.2201 |
| TF-IDF + genres | 1.000 | 0.0362 | 1.00 | 0.3172 | 0.0962 |
| Count trigrams | 0.777 | 0.0224 | 0.98 | 0.2818 | 0.5468 |
| Count unigrams | 0.739 | 0.0218 | 0.98 | 0.2885 | 0.6072 |
| TF-IDF | 0.572 | 0.0177 | 0.97 | 0.3268 | 0.7147 |

The weighted hybrid won the notebook's score: 70% proxy precision, 20% genre diversity and 10% coverage. On the full catalog, 100 queries yielded precision 0.985, recall 0.0114, hit rate 1.000, coverage 0.1732 and genre diversity 0.2332. The full sparse matrix used about 2.48 MiB for values and indices. Timings depend on the machine.

## Limitations

Genre is both an input and the evaluation proxy, so these scores favor genre aware models. There are no user interactions for measuring personalization or satisfaction. The catalog is a historical snapshot; metadata may be incomplete. A new catalog requires refitting. Evaluate with held out user feedback before making claims about real world relevance.

## Cinema Wallah local application

The nested [`framefind/`](framefind/) directory contains the Cinema Wallah React + TypeScript + Vite frontend and Flask backend. It loads the saved Weighted Hybrid sparse feature matrix from `artifacts/movie_recommender.joblib` and movie metadata from `tmdb_5000_movies.csv`; it does not retrain the model. The app provides Home, recommendations, advanced Explore filters, Movie Details, Collections, Watchlist, Watched, Favorites, Like/Dislike preferences, and an About page. The local SQLite database is `framefind/backend/instance/framefind.sqlite3`. The directory and `FRAMEFIND_*` environment-variable names remain unchanged for compatibility.

### Application prerequisites and setup

Use Python 3.11 or later and Node.js 20.19 or later (or 22.12 or later) with npm. The backend catalog needs `tmdb_5000_movies.csv` beside this README and the saved model artifact at `artifacts/movie_recommender.joblib`. The notebook generates the model artifact; the CSV source is documented under [Dataset](#dataset). The notebook also uses `tmdb_5000_credits.csv`. These runtime inputs are excluded by `.gitignore`; supply them locally or include them in the release through an approved asset distribution. No separate model download URL is specified.

From the nested `framefind` directory, install dependencies once:

```powershell
python -m pip install -r backend/requirements.txt
npm ci
```

For local development, set `TMDB_API_KEY`, `OWNER_PASSWORD`, and `SECRET_KEY` in `framefind/backend/.env`. The template is `framefind/backend/.env.example`; the actual `.env` file is ignored by Git and must not be committed or exposed to the frontend. The app uses a signed seven-day HTTP-only session cookie; production cookies are Secure. `/api/login`, `/api/logout`, `/api/auth/status`, and `/api/health` are public, while other API routes require the owner session. Five failed login attempts per source address are allowed per 15-minute process window.

Start the backend and frontend in separate Windows PowerShell terminals. The checked local setup uses Flask port 8000 and Vite port 8001; both services bind to loopback for local use.

**Terminal 1 — backend:**

```powershell
Set-Location "C:\Machine Learning\Natural Language Processing\Projects\Movie Recommendator System with Machine Learning and NLP\framefind"
$env:FRAMEFIND_PORT = "8000"
$env:FRAMEFIND_WEB_PORT = "8001"
python -m backend.app
```

**Terminal 2 — frontend:**

```powershell
Set-Location "C:\Machine Learning\Natural Language Processing\Projects\Movie Recommendator System with Machine Learning and NLP\framefind"
$env:FRAMEFIND_PORT = "8000"
$env:FRAMEFIND_WEB_PORT = "8001"
npm run dev
```

Open <http://127.0.0.1:8001>. `FRAMEFIND_PORT` selects Flask's port and `FRAMEFIND_WEB_PORT` selects Vite's port and the allowed local development origin. Do not expose Flask's development server publicly.

The original cosine similarity remains the content score. Explicit Like and Dislike preferences optionally change ranking using averaged normalized sparse preference profiles; Favorites, Watchlist, and Watched do not influence ranking. The starting preference weights are heuristics. See [`framefind/README.md`](framefind/README.md) for the complete formula, backend routes, testing commands, database behavior, and limitations.

### Render configuration and remaining build requirement

In Render, set `OWNER_PASSWORD` and a unique `SECRET_KEY` (at least 32 characters; the owner password must be at least 12 characters). Keep `TMDB_API_KEY` in Render settings if poster lookup is enabled. Do not place secrets in source control or frontend variables. Render sets `RENDER=true`, which enables production secret checks and Secure session cookies. The supplied Gunicorn command is intended for Render/Linux only; do not run Gunicorn locally on Windows.

The supplied Render Build Command installs Python dependencies and Gunicorn, but does not build the React app. Flask serves `framefind/dist/`, and that generated directory is excluded by `.gitignore`. Before a clean Git-based deploy, configure a verified build pipeline to create `dist` before starting Gunicorn. A Node + Python multi-stage build is one option; do not assume a Python-only native runtime includes npm. The model artifact and CSV data are also excluded from Git and must be provided through a permitted release asset distribution at the exact expected paths. Render Free storage is ephemeral, so the SQLite database can reset after restarts or redeployments; persistence is not guaranteed.

## Project files

```text
Movie_Recommendation_System.ipynb  Executed analysis and recommender
requirements.txt                   Python dependencies
tmdb_5000_movies.csv                Local source data
tmdb_5000_credits.csv               Local source data
artifacts/                         Generated model and configuration
```
