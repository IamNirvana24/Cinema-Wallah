"""Serve Cinema Wallah catalog metadata and the notebook's saved recommender."""
import ast
import json
import logging
import os
from pathlib import Path
import re
import secrets
import hmac
import sqlite3
from threading import Lock, RLock
import time
from io import BytesIO
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import joblib
import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from datetime import timedelta
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_file, send_from_directory, session
from flask_cors import CORS
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.preprocessing import normalize
try:
    from . import library_store
except ImportError:  # direct `python backend/app.py` launch
    import library_store

PROJECT_ROOT = Path(__file__).resolve().parents[2]
ARTIFACT_PATH = PROJECT_ROOT / "artifacts" / "movie_recommender.joblib"
PUBLIC = PROJECT_ROOT / "framefind" / "public"
DIST = PROJECT_ROOT / "framefind" / "dist"
POSTER_PATHS = Path(__file__).with_name("poster_paths.json")
ENV_PATH = Path(__file__).resolve().with_name(".env")
load_dotenv(dotenv_path=ENV_PATH, override=False)
TMDB_API_KEY = os.environ.get("TMDB_API_KEY", "").strip()
TMDB_READ_ACCESS_TOKEN = os.environ.get("TMDB_READ_ACCESS_TOKEN", "").strip()
TMDB_API_BASE = "https://api.themoviedb.org/3"
TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p"
TMDB_POSTER_SIZE = "w500"
PREFERENCE_LAMBDA = 0.25
PREFERENCE_MU = 0.15
FRAMEFIND_WEB_PORT = os.environ.get("FRAMEFIND_WEB_PORT", "8001").strip()
logger = logging.getLogger(__name__)
OWNER_PASSWORD = os.environ.get("OWNER_PASSWORD", "")
IS_RENDER = os.environ.get("RENDER", "").lower() == "true"
SECRET_KEY = os.environ.get("SECRET_KEY", "").strip()


def validate_secret_configuration(secret_key, owner_password, on_render):
    if on_render:
        invalid_secret = len(secret_key) < 32 or secret_key.lower() in {
            "change-me", "change_me", "your-secret-key-here", "replace-with-a-random-secret",
        }
        invalid_password = len(owner_password) < 12 or owner_password.strip().lower() in {
            "change-me", "change_me", "your-owner-password-here", "replace-with-a-long-owner-password",
        }
        if invalid_secret or invalid_password or hmac.compare_digest(secret_key, owner_password):
            raise RuntimeError(
                "Render requires a unique SECRET_KEY (at least 32 characters) and OWNER_PASSWORD (at least 12 characters)."
            )
        return secret_key
    # Local sessions work without a fixed fallback secret. They expire when this
    # development process restarts, which is safer than a known shared key.
    return secret_key or secrets.token_urlsafe(32)


SECRET_KEY = validate_secret_configuration(SECRET_KEY, OWNER_PASSWORD, IS_RENDER)

if not TMDB_API_KEY and not TMDB_READ_ACCESS_TOKEN:
    logger.warning("TMDB poster lookup is disabled: set TMDB_API_KEY in %s.", ENV_PATH)

app = Flask(__name__, static_folder=None)
app.config.update(
    SECRET_KEY=SECRET_KEY,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=IS_RENDER,
    PERMANENT_SESSION_LIFETIME=timedelta(days=7),
)
LOCAL_WEB_ORIGINS = [
    f"http://localhost:{FRAMEFIND_WEB_PORT}",
    f"http://127.0.0.1:{FRAMEFIND_WEB_PORT}",
    # Keep the previous Vite default working for existing local setups.
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
CORS(app, resources={r"/api/*": {"origins": LOCAL_WEB_ORIGINS}})
LOGIN_MAX_FAILURES = 5
LOGIN_FAILURE_WINDOW = 15 * 60
login_failure_lock = Lock()
login_failures: dict[str, list[float]] = {}


def parse_items(value):
    if not isinstance(value, str) or not value.strip():
        return []
    try:
        items = json.loads(value)
    except ValueError:
        try:
            items = ast.literal_eval(value)
        except (ValueError, SyntaxError):
            return []
    return [x for x in items if isinstance(x, dict)] if isinstance(items, list) else []


def load_catalog():
    payload = joblib.load(ARTIFACT_PATH)
    movies_csv = PROJECT_ROOT / "tmdb_5000_movies.csv"
    columns = set(pd.read_csv(movies_csv, nrows=0).columns)
    fields = ["id", "genres", "keywords", "overview", "runtime", "original_language", "popularity"]
    if "poster_path" in columns:
        fields.append("poster_path")
    source = pd.read_csv(movies_csv, usecols=fields).set_index("id")
    paths = json.loads(POSTER_PATHS.read_text(encoding="utf-8")) if POSTER_PATHS.exists() else {}
    catalog = payload["catalog"].reset_index(drop=True).copy()
    records = []
    for row in catalog.itertuples():
        meta = source.loc[row.id] if row.id in source.index else {}
        genres = [x["name"] for x in parse_items(meta.get("genres")) if x.get("name")]
        keywords = [x["name"] for x in parse_items(meta.get("keywords")) if x.get("name")]
        poster = paths.get(str(row.id)) or meta.get("poster_path")
        if not isinstance(poster, str) or not poster.strip():
            poster = None
        elif not poster.startswith("/") or ".." in poster or any(ch in poster for ch in "?#"):
            poster = None
        cached = PUBLIC / "artwork" / "posters" / f"{row.id}.jpg"
        poster_url = (f"/artwork/posters/{row.id}.jpg" if cached.exists()
                      else f"/api/movies/{int(row.id)}/poster")
        overview = meta.get("overview")
        runtime = meta.get("runtime")
        language = meta.get("original_language")
        popularity = meta.get("popularity")
        records.append({
            "id": int(row.id), "title": str(row.title),
            "release_date": str(row.release_date) if pd.notna(row.release_date) else None,
            "vote_average": float(row.vote_average) if pd.notna(row.vote_average) else None,
            "genres": genres, "keywords": keywords,
            "overview": str(overview) if pd.notna(overview) else "",
            "runtime": int(runtime) if pd.notna(runtime) and runtime > 0 else None,
            "language": str(language) if pd.notna(language) else None,
            "popularity": float(popularity) if pd.notna(popularity) else 0,
            "poster_path": poster,
            "poster_url": poster_url,
        })
    return payload, records


try:
    payload, catalog = load_catalog()
except Exception:
    logger.exception("Could not load the saved movie model or catalog from %s.", ARTIFACT_PATH)
    payload, catalog = None, []

by_id = {m["id"]: i for i, m in enumerate(catalog)}
all_genres = sorted({g for movie in catalog for g in movie["genres"]})
all_languages = sorted({movie["language"] for movie in catalog if movie["language"]})
catalog_years = sorted({int(movie["release_date"][:4]) for movie in catalog
                        if isinstance(movie["release_date"], str)
                        and re.fullmatch(r"\d{4}(?:-\d{2}-\d{2})?", movie["release_date"])})
filter_metadata = {
    "genres": all_genres,
    "languages": all_languages,
    "year_min": catalog_years[0] if catalog_years else None,
    "year_max": catalog_years[-1] if catalog_years else None,
}
try:
    library_store.initialize(by_id.keys())
    library_store_error = None
except sqlite3.Error:
    logger.exception("Could not initialize the Cinema Wallah library database.")
    library_store_error = "The movie library database is unavailable."
poster_cache: dict[int, tuple[float, str | None]] = {}
poster_image_cache: dict[int, tuple[float, tuple[bytes, str] | None]] = {}
poster_cache_lock = RLock()
poster_fetch_locks: dict[int, Lock] = {}


def normalized_text(value):
    """Normalize user and catalog titles for whitespace-insensitive matching."""
    return re.sub(r"\s+", " ", str(value or "")).strip().casefold()


def movie_release_year(movie):
    release_date = movie.get("release_date")
    if isinstance(release_date, str) and re.fullmatch(r"\d{4}(?:-\d{2}-\d{2})?", release_date):
        return int(release_date[:4])
    return None


def optional_number(raw, name, *, integer=False, minimum=None, maximum=None):
    if raw is None or not str(raw).strip():
        return None
    try:
        value = int(raw) if integer else float(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be a {'whole number' if integer else 'number'}.")
    if not np.isfinite(value):
        raise ValueError(f"{name} must be a finite number.")
    if minimum is not None and value < minimum:
        raise ValueError(f"{name} must be at least {minimum}.")
    if maximum is not None and value > maximum:
        raise ValueError(f"{name} must be at most {maximum}.")
    return value


def find_tmdb_poster_path(title, release_date):
    """Search TMDB and return a poster path for an exact title/year match."""
    if not TMDB_API_KEY and not TMDB_READ_ACCESS_TOKEN:
        return None, "missing_key"
    year = release_date[:4] if isinstance(release_date, str) and len(release_date) >= 4 else ""
    params = {"query": title, "include_adult": "false", "page": 1}
    if year:
        params["primary_release_year"] = year
    url = f"{TMDB_API_BASE}/search/movie?{urlencode(params)}"
    headers = {"Accept": "application/json"}
    if TMDB_READ_ACCESS_TOKEN:
        headers["Authorization"] = f"Bearer {TMDB_READ_ACCESS_TOKEN}"
    else:
        url += "&" + urlencode({"api_key": TMDB_API_KEY})
    try:
        with urlopen(Request(url, headers=headers), timeout=6) as response:
            body = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        if exc.code == 429:
            logger.warning("TMDB poster search rate limited for title %r.", title)
            return None, "rate_limited"
        logger.warning("TMDB poster search failed with HTTP %s for title %r.", exc.code, title)
        return None, "http_error"
    except (URLError, TimeoutError, OSError) as exc:
        logger.warning("TMDB poster search could not reach the service for title %r (%s).", title, type(exc).__name__)
        return None, "network_error"
    except (UnicodeDecodeError, json.JSONDecodeError, TypeError):
        logger.warning("TMDB poster search returned invalid JSON for title %r.", title)
        return None, "invalid_response"

    results = body.get("results") if isinstance(body, dict) else None
    if not isinstance(results, list):
        logger.warning("TMDB poster search response had no result list for title %r.", title)
        return None, "invalid_response"
    wanted_title = normalized_text(title)
    exact = [item for item in results if isinstance(item, dict) and wanted_title in {
        normalized_text(item.get("title")), normalized_text(item.get("original_title")),
    }]
    if year:
        exact = [item for item in exact if str(item.get("release_date", ""))[:4] == year]
    exact.sort(key=lambda item: int(item.get("vote_count") or 0), reverse=True)
    for item in exact:
        poster = item.get("poster_path")
        if isinstance(poster, str) and poster.startswith("/") and ".." not in poster and not any(ch in poster for ch in "?#"):
            return poster, "ok"
    return None, "no_match"


def get_tmdb_poster_path(movie):
    """Cache successful lookups and short-lived misses per catalog movie ID."""
    movie_id = movie["id"]
    now = time.monotonic()
    with poster_cache_lock:
        cached = poster_cache.get(movie_id)
        if cached and cached[0] > now:
            return cached[1]
    poster_path, status = find_tmdb_poster_path(movie["title"], movie.get("release_date"))
    ttl = 30 * 24 * 60 * 60 if poster_path else 30 if status == "rate_limited" else 5 * 60
    with poster_cache_lock:
        cached = poster_cache.get(movie_id)
        if cached and cached[0] > time.monotonic():
            return cached[1]
        poster_cache[movie_id] = (now + ttl, poster_path)
        return poster_path

def owner_authenticated():
    return session.get("owner_authenticated") is True


def login_retry_after(client_key):
    now = time.monotonic()
    with login_failure_lock:
        attempts = [stamp for stamp in login_failures.get(client_key, [])
                    if now - stamp < LOGIN_FAILURE_WINDOW]
        if attempts:
            login_failures[client_key] = attempts
        else:
            login_failures.pop(client_key, None)
        if len(attempts) < LOGIN_MAX_FAILURES:
            return None
        return max(1, int(LOGIN_FAILURE_WINDOW - (now - attempts[0])))


def record_login_failure(client_key):
    now = time.monotonic()
    cutoff = now - LOGIN_FAILURE_WINDOW
    with login_failure_lock:
        attempts = [stamp for stamp in login_failures.get(client_key, []) if stamp >= cutoff]
        attempts.append(now)
        login_failures[client_key] = attempts


def clear_login_failures(client_key):
    with login_failure_lock:
        login_failures.pop(client_key, None)


@app.post("/api/login")
def login():
    owner_password = OWNER_PASSWORD
    body = request.get_json(silent=True)

    if not owner_password:
        return jsonify(error="Owner authentication is not configured."), 503

    client_key = request.remote_addr or "unknown"
    retry_after = login_retry_after(client_key)
    if retry_after is not None:
        return jsonify(error="Too many login attempts. Try again later."), 429, {
            "Retry-After": str(retry_after),
        }

    supplied_password = body.get("password", "") if isinstance(body, dict) else ""

    if not isinstance(supplied_password, str) or not hmac.compare_digest(
        supplied_password, owner_password
    ):
        record_login_failure(client_key)
        return jsonify(error="Incorrect password."), 401

    clear_login_failures(client_key)
    session.clear()
    session.permanent = True
    session["owner_authenticated"] = True
    return jsonify(authenticated=True)


@app.get("/api/auth/status")
def auth_status():
    return jsonify(authenticated=owner_authenticated())


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(authenticated=False)


@app.before_request
def require_authentication():
    if not request.path.startswith("/api/"):
        return None
    if request.method == "OPTIONS":
        return None

    public_endpoints = {
        "/api/login",
        "/api/logout",
        "/api/auth/status",
        "/api/health",
    }

    if request.path in public_endpoints:
        return None

    if not owner_authenticated():
        return jsonify(error="Authentication required."), 401

@app.before_request
def require_model():
    auth_paths = {"/api/login", "/api/logout", "/api/auth/status", "/api/health"}
    if request.path.startswith("/api/") and request.path not in auth_paths and payload is None:
        return jsonify(error="The movie model is unavailable. Check the backend setup."), 503


@app.errorhandler(sqlite3.Error)
def handle_database_error(exc):
    logger.exception("Cinema Wallah library database operation failed.")
    return jsonify(error="The movie library could not be updated. Please try again."), 503


def library_ready():
    if library_store_error:
        return jsonify(error=library_store_error), 503
    return None


def library_item(state):
    return {"movie": catalog[by_id[state["movie_id"]]],
            "watchlist": state["watchlist"], "watched": state["watched"],
            "favorite": state["favorite"], "preference": state["preference"],
            "updated_at": state["updated_at"]}


def collection_payload(collection):
    return collection | {"movies": [catalog[by_id[movie_id]] for movie_id in collection["movie_ids"]
                                    if movie_id in by_id]}


@app.get("/api/health")
def health():
    return jsonify(status="ok" if payload else "degraded", model_loaded=payload is not None,
                   model_name=payload["config"]["model"] if payload else None,
                   error=None if payload else
                   "The saved movie model or required catalog data is unavailable. Check backend logs."), \
        200 if payload else 503


@app.get("/api/movies/search")
def search_movies():
    query = normalized_text(request.args.get("q", ""))
    try:
        limit = max(1, min(int(request.args.get("limit", 20)), 50))
        offset = max(0, int(request.args.get("offset", 0)))
    except ValueError:
        return jsonify(error="limit and offset must be integers."), 400

    try:
        year_min = optional_number(request.args.get("year_min"), "year_min", integer=True, minimum=1, maximum=9999)
        year_max = optional_number(request.args.get("year_max"), "year_max", integer=True, minimum=1, maximum=9999)
        min_rating = optional_number(request.args.get("min_rating"), "min_rating", minimum=0, maximum=10)
        min_popularity = optional_number(request.args.get("min_popularity"), "min_popularity", minimum=0)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    if year_min is not None and year_max is not None and year_min > year_max:
        return jsonify(error="year_min must be less than or equal to year_max."), 400

    selected_genres = []
    for raw_genre in [*request.args.getlist("genres"), *request.args.getlist("genre")]:
        selected_genres.extend(normalized_text(part) for part in raw_genre.split(",") if normalized_text(part))
    selected_genres = list(dict.fromkeys(selected_genres))
    language = normalized_text(request.args.get("language", ""))

    matches = []
    for movie in catalog:
        if query and query not in normalized_text(movie["title"]):
            continue
        if selected_genres and not any(normalized_text(genre) in selected_genres for genre in movie["genres"]):
            continue
        release_year = movie_release_year(movie)
        if year_min is not None and (release_year is None or release_year < year_min):
            continue
        if year_max is not None and (release_year is None or release_year > year_max):
            continue
        rating = movie.get("vote_average")
        if min_rating is not None and (rating is None or rating < min_rating):
            continue
        if language and normalized_text(movie.get("language")) != language:
            continue
        popularity = movie.get("popularity")
        if min_popularity is not None and (popularity is None or popularity < min_popularity):
            continue
        matches.append(movie)

    if request.args.get("featured") == "1":
        matches = [m for m in matches if (PUBLIC / "artwork" / "posters" / f'{m["id"]}.jpg').exists()]

    count = len(matches)
    sort = request.args.get("sort", "popular")
    if sort == "title":
        matches.sort(key=lambda m: (normalized_text(m["title"]), m["id"]))
    elif sort == "rating":
        matches.sort(key=lambda m: (-(m["vote_average"] if m["vote_average"] is not None else -1), m["id"]))
    elif sort == "popularity":
        matches.sort(key=lambda m: (-(m["popularity"] if m["popularity"] is not None else -1), m["id"]))
    elif sort in {"year", "newest"}:
        matches.sort(key=lambda m: (movie_release_year(m) is None,
                                    -(movie_release_year(m) or 0), m["id"]))
    elif sort == "oldest":
        matches.sort(key=lambda m: (movie_release_year(m) is None,
                                    movie_release_year(m) if movie_release_year(m) is not None else 0,
                                    m["id"]))
    else:
        # Keep the legacy default relevance ordering for title searches.
        matches.sort(key=lambda m: (query != normalized_text(m["title"]),
                                    -(m["popularity"] if m["popularity"] is not None else -1), m["id"]))
    return jsonify(results=matches[offset:offset + limit], count=count,
                   genres=all_genres, filters=filter_metadata)


@app.get("/api/movies/<int:movie_id>/poster")
def movie_poster(movie_id):
    """Serve cached poster bytes, using stored paths before a cached TMDB search."""
    if movie_id not in by_id:
        return jsonify(error="Movie not found in current catalog."), 404
    movie = catalog[by_id[movie_id]]
    now = time.monotonic()
    with poster_cache_lock:
        cached = poster_image_cache.get(movie_id)
        if cached and cached[0] > now:
            image = cached[1]
            if image is None:
                return jsonify(error="No poster is available for this movie."), 404
            data, mimetype = image
            return send_file(BytesIO(data), mimetype=mimetype, max_age=86400)
        fetch_lock = poster_fetch_locks.setdefault(movie_id, Lock())

    # Different movies can download in parallel, while overlapping requests for
    # one movie share the completed cached response instead of duplicating work.
    with fetch_lock:
        with poster_cache_lock:
            cached = poster_image_cache.get(movie_id)
            if cached and cached[0] > time.monotonic():
                image = cached[1]
                if image is None:
                    return jsonify(error="No poster is available for this movie."), 404
                data, mimetype = image
                return send_file(BytesIO(data), mimetype=mimetype, max_age=86400)

        stored_path = movie.get("poster_path")
        searched_path = None
        poster_path = stored_path or get_tmdb_poster_path(movie)
        image_result = None
        image_status = "missing"
        for attempt in range(2):
            if not poster_path:
                break
            image_url = f"{TMDB_IMAGE_BASE}/{TMDB_POSTER_SIZE}{poster_path}"
            try:
                with urlopen(Request(image_url, headers={"Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"}), timeout=8) as response:
                    image_data = response.read(8 * 1024 * 1024 + 1)
                    image_type = response.headers.get_content_type()
                if len(image_data) > 4 * 1024 * 1024 or not image_data or not image_type.startswith("image/"):
                    raise ValueError("TMDB returned an invalid or oversized poster image.")
                image_result = (image_data, image_type)
                break
            except HTTPError as exc:
                image_status = f"http_{exc.code}"
                logger.warning("TMDB image request failed with HTTP %s for movie ID %s.", exc.code, movie_id)
            except (URLError, TimeoutError, OSError, ValueError) as exc:
                image_status = type(exc).__name__
                logger.warning("TMDB image request failed for movie ID %s (%s).", movie_id, image_status)
            # A stale catalog path is common. Try the title/year lookup once
            # before treating the poster as unavailable.
            if attempt == 0:
                searched_path = get_tmdb_poster_path(movie)
                if searched_path and searched_path != poster_path:
                    poster_path = searched_path
                    continue
            break
        if image_result is None:
            ttl = 30 if image_status == "http_429" else 5 * 60
            with poster_cache_lock:
                poster_image_cache[movie_id] = (time.monotonic() + ttl, None)
            return jsonify(error="No poster is available for this movie."), 404
        data, mimetype = image_result
        with poster_cache_lock:
            if len(poster_image_cache) >= 512 and movie_id not in poster_image_cache:
                poster_image_cache.pop(next(iter(poster_image_cache)))
            poster_image_cache[movie_id] = (time.monotonic() + 30 * 24 * 60 * 60, (data, mimetype))
    return send_file(BytesIO(data), mimetype=mimetype, max_age=86400)


@app.get("/api/movies/<int:movie_id>")
def movie_details(movie_id):
    if movie_id not in by_id:
        return jsonify(error="Movie not found in current catalog."), 404
    return jsonify(movie=catalog[by_id[movie_id]])


@app.get("/api/library")
def get_library():
    unavailable = library_ready()
    if unavailable:
        return unavailable
    return jsonify(items=[library_item(state) for state in library_store.list_movie_states()])


@app.patch("/api/library/movies/<int:movie_id>")
def update_library_movie(movie_id):
    unavailable = library_ready()
    if unavailable:
        return unavailable
    if movie_id not in by_id:
        return jsonify(error="Movie not found in current catalog."), 404
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or not body:
        return jsonify(error="Provide at least one library status to update."), 400
    allowed = {"watchlist", "watched", "favorite", "preference"}
    if set(body) - allowed:
        return jsonify(error="Unsupported library status."), 400
    if any(key != "preference" and not isinstance(value, bool) for key, value in body.items()):
        return jsonify(error="Watchlist, watched, and favorite statuses must be boolean."), 400
    if "preference" in body and body["preference"] not in (None, "like", "dislike"):
        return jsonify(error="preference must be 'like', 'dislike', or null."), 400
    state = library_store.set_movie_state(movie_id, body)
    return jsonify(item=library_item(state))


@app.get("/api/collections")
def get_collections():
    unavailable = library_ready()
    if unavailable:
        return unavailable
    return jsonify(collections=library_store.list_collections())


@app.post("/api/collections")
def create_collection():
    unavailable = library_ready()
    if unavailable:
        return unavailable
    body = request.get_json(silent=True)
    name = body.get("name") if isinstance(body, dict) else None
    if not isinstance(name, str) or not name.strip():
        return jsonify(error="Collection name is required."), 400
    name = name.strip()
    if len(name) > 80:
        return jsonify(error="Collection names must be 80 characters or fewer."), 400
    try:
        collection = library_store.create_collection(name)
    except sqlite3.IntegrityError:
        return jsonify(error="A collection with this name already exists."), 409
    return jsonify(collection=collection_payload(collection)), 201


@app.get("/api/collections/<int:collection_id>")
def get_collection(collection_id):
    unavailable = library_ready()
    if unavailable:
        return unavailable
    collection = library_store.get_collection(collection_id)
    if collection is None:
        return jsonify(error="Collection not found."), 404
    return jsonify(collection=collection_payload(collection))


@app.patch("/api/collections/<int:collection_id>")
def rename_collection(collection_id):
    unavailable = library_ready()
    if unavailable:
        return unavailable
    body = request.get_json(silent=True)
    name = body.get("name") if isinstance(body, dict) else None
    if not isinstance(name, str) or not name.strip():
        return jsonify(error="Collection name is required."), 400
    name = name.strip()
    if len(name) > 80:
        return jsonify(error="Collection names must be 80 characters or fewer."), 400
    try:
        collection = library_store.rename_collection(collection_id, name)
    except sqlite3.IntegrityError:
        return jsonify(error="A collection with this name already exists."), 409
    if collection is None:
        return jsonify(error="Collection not found."), 404
    return jsonify(collection=collection_payload(collection))


@app.delete("/api/collections/<int:collection_id>")
def remove_collection(collection_id):
    unavailable = library_ready()
    if unavailable:
        return unavailable
    if not library_store.delete_collection(collection_id):
        return jsonify(error="Collection not found."), 404
    return jsonify(deleted=True)


@app.put("/api/collections/<int:collection_id>/movies/<int:movie_id>")
def add_movie_to_collection(collection_id, movie_id):
    unavailable = library_ready()
    if unavailable:
        return unavailable
    if movie_id not in by_id:
        return jsonify(error="Movie not found in current catalog."), 404
    added = library_store.add_collection_movie(collection_id, movie_id)
    if added is None:
        return jsonify(error="Collection not found."), 404
    return jsonify(added=added), 200


@app.delete("/api/collections/<int:collection_id>/movies/<int:movie_id>")
def remove_movie_from_collection(collection_id, movie_id):
    unavailable = library_ready()
    if unavailable:
        return unavailable
    if movie_id not in by_id:
        return jsonify(error="Movie not found in current catalog."), 404
    removed = library_store.remove_collection_movie(collection_id, movie_id)
    if removed is None:
        return jsonify(error="Collection not found."), 404
    return jsonify(removed=removed)


@app.post("/api/recommend")
def recommend():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="Provide a movie title and ID."), 400
    title = body.get("title", "")
    movie_id = body.get("movie_id")
    top_n = body.get("top_n", 10)
    if not isinstance(title, str) or not title.strip():
        return jsonify(error="Enter a movie title."), 400
    if isinstance(top_n, bool) or not isinstance(top_n, int) or not 1 <= top_n <= 50:
        return jsonify(error="top_n must be an integer from 1 to 50."), 400
    if movie_id is not None and (isinstance(movie_id, bool) or not isinstance(movie_id, int)):
        return jsonify(error="movie_id must be an integer."), 400
    normalized_title = normalized_text(title)
    matches = [i for i, m in enumerate(catalog) if normalized_text(m["title"]) == normalized_title
               and (movie_id is None or m["id"] == movie_id)]
    if not matches:
        return jsonify(error="Movie not found in current catalog. Select a title from search."), 404
    if len(matches) > 1:
        return jsonify(error="Select the correct movie ID.", matches=[catalog[i] for i in matches]), 409
    idx = matches[0]
    selected_id = catalog[idx]["id"]
    matrix = payload["model"]["matrix"]
    if matrix[idx].nnz == 0:
        return jsonify(error="This movie has no usable features."), 422
    scores = cosine_similarity(matrix[idx], matrix).ravel()
    scores[idx] = -1

    preference_states = library_store.list_movie_states()
    liked_movie_ids = sorted({state["movie_id"] for state in preference_states
                              if state["preference"] == "like" and state["movie_id"] in by_id})
    disliked_movie_ids = {state["movie_id"] for state in preference_states
                          if state["preference"] == "dislike" and state["movie_id"] in by_id}

    def profile(movie_ids, exclude_selected=False):
        indices = [by_id[preference_id] for preference_id in movie_ids
                   if (not exclude_selected or preference_id != selected_id)
                   and matrix[by_id[preference_id]].nnz > 0]
        if not indices:
            return None, []
        normalized_rows = normalize(matrix[indices], norm="l2", axis=1, copy=True).tocsr()
        count = normalized_rows.shape[0]
        averaging_row = csr_matrix((np.full(count, 1.0 / count),
                                    (np.zeros(count, dtype=np.int32), np.arange(count))),
                                   shape=(1, count))
        mean_row = averaging_row @ normalized_rows
        if mean_row.nnz == 0:
            return None, []
        return normalize(mean_row, norm="l2", axis=1, copy=False).tocsr(), indices

    positive_profile, positive_indices = profile(liked_movie_ids, exclude_selected=True)
    negative_profile, negative_indices = profile(sorted(disliked_movie_ids))
    positive_scores = cosine_similarity(positive_profile, matrix).ravel() if positive_profile is not None else None
    negative_scores = cosine_similarity(negative_profile, matrix).ravel() if negative_profile is not None else None

    lambda_weight = PREFERENCE_LAMBDA if positive_scores is not None else 0.0
    mu_weight = PREFERENCE_MU if negative_scores is not None else 0.0
    if lambda_weight or mu_weight:
        ranking_scores = (1.0 - lambda_weight) * scores
        if positive_scores is not None:
            ranking_scores = ranking_scores + lambda_weight * positive_scores
        if negative_scores is not None:
            ranking_scores = ranking_scores - mu_weight * negative_scores
    else:
        # Keep scores and ordering exactly equal to the original content-only path.
        ranking_scores = scores.copy()
    ranking_scores[idx] = -1

    movie_ids = np.array([movie["id"] for movie in catalog])
    order = np.lexsort((movie_ids, -ranking_scores))
    order = [i for i in order if ranking_scores[i] > 0 and catalog[i]["id"] not in disliked_movie_ids][:top_n]
    query = catalog[idx]
    mode = "personalized" if (lambda_weight or mu_weight or
                               any(disliked_id != selected_id for disliked_id in disliked_movie_ids)) else "content_based"
    results = []
    for i in order:
        movie = catalog[i]
        results.append({**movie, "similarity": float(scores[i]),
                        "ranking_score": float(ranking_scores[i]),
                        "recommendation_mode": mode,
                        "preference_positive_similarity": float(positive_scores[i]) if positive_scores is not None else None,
                        "preference_negative_similarity": float(negative_scores[i]) if negative_scores is not None else None,
                        "shared_genres": sorted(set(query["genres"]) & set(movie["genres"])),
                        "shared_keywords": sorted(set(query["keywords"]) & set(movie["keywords"]))[:5]})
    return jsonify(query_movie=query, model=payload["config"]["model"],
                   count=len(results), recommendations=results, recommendation_mode=mode,
                   preference_context={"liked_count": len(liked_movie_ids),
                                       "disliked_count": len(disliked_movie_ids),
                                       "positive_profile_count": len(positive_indices),
                                       "negative_profile_count": len(negative_indices)})


@app.get("/")
@app.get("/<path:filename>")
def frontend(filename=""):
    if filename.startswith("artwork/"):
        return send_from_directory(PUBLIC, filename)
    if (DIST / filename).is_file():
        return send_from_directory(DIST, filename)
    return send_from_directory(DIST, "index.html")


if __name__ == "__main__":
    # Windows may reserve the default port; FRAMEFIND_PORT lets Flask and Vite
    # switch together without changing the application API.
    app.run(host="127.0.0.1", port=int(os.environ.get("FRAMEFIND_PORT", "5000")),
            debug=False, threaded=True)
