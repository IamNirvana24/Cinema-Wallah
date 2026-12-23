"""Refresh poster references and cache popular catalog artwork for the UI."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
import json
import urllib.request

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "framefind" / "public"
POSTERS = PUBLIC / "artwork" / "posters"
SOURCE = "https://raw.githubusercontent.com/Hna2005/movie-runtime-analysis/main/data/raw.csv"


def fetch(url):
    with urllib.request.urlopen(url, timeout=45) as response:
        return response.read()


def main():
    catalog = pd.read_csv(ROOT / "tmdb_5000_movies.csv", usecols=["id", "popularity"])
    metadata = pd.read_csv(BytesIO(fetch(SOURCE)), usecols=["id", "poster_path"], encoding="latin-1", low_memory=False)
    metadata["id"] = pd.to_numeric(metadata["id"], errors="coerce")
    matched = metadata.dropna().merge(catalog, on="id").drop_duplicates("id")
    matched = matched[matched["poster_path"].str.fullmatch(r"/[A-Za-z0-9]+\.jpg")]
    paths = {str(int(row.id)): row.poster_path for row in matched.itertuples()}
    featured = json.loads((Path(__file__).parent / "featured_artwork.json").read_text())
    paths.update(featured)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    POSTERS.mkdir(parents=True, exist_ok=True)
    (ROOT / "framefind" / "backend" / "poster_paths.json").write_text(
        json.dumps(paths, separators=(",", ":")), encoding="utf-8"
    )

    def cache(item):
        movie_id, poster_path = item
        target = POSTERS / f"{movie_id}.jpg"
        if not target.exists():
            try:
                target.write_bytes(fetch("https://image.tmdb.org/t/p/w342" + poster_path))
            except Exception as exc:
                print("Poster unavailable", movie_id, type(exc).__name__)

    with ThreadPoolExecutor(max_workers=10) as pool:
        list(pool.map(cache, featured.items()))
    hero = PUBLIC / "artwork" / "interstellar-backdrop.jpg"
    hero.write_bytes(fetch("https://image.tmdb.org/t/p/w1280/vgnoBSVzWAV9sNQUORaDGvDp7wx.jpg"))
    print("Poster references:", len(paths), "| cached:", len(list(POSTERS.glob("*.jpg"))))


if __name__ == "__main__":
    main()
