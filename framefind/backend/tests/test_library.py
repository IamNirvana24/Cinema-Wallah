import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from sklearn.preprocessing import normalize

from backend import app as backend
from backend import library_store


class LibraryApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_path = library_store.DB_PATH
        cls.temp_dir = tempfile.TemporaryDirectory()
        library_store.DB_PATH = Path(cls.temp_dir.name) / "library.sqlite3"
        library_store.initialize(backend.by_id.keys())
        cls.client = backend.app.test_client()
        cls.owner_password = "test-owner-password-456"
        cls.password_patcher = patch.object(backend, "OWNER_PASSWORD", cls.owner_password)
        cls.password_patcher.start()

    @classmethod
    def tearDownClass(cls):
        cls.password_patcher.stop()
        library_store.DB_PATH = cls.original_path
        cls.temp_dir.cleanup()

    def setUp(self):
        with library_store.connect() as db:
            db.execute("DELETE FROM collection_movies")
            db.execute("DELETE FROM collections")
            db.execute("DELETE FROM movie_state")
        self.client.post("/api/logout")
        response = self.client.post("/api/login", json={"password": self.owner_password})
        self.assertEqual(response.status_code, 200)

    def test_watchlist_add_remove_is_idempotent(self):
        added = self.client.patch("/api/library/movies/157336", json={"watchlist": True})
        repeated = self.client.patch("/api/library/movies/157336", json={"watchlist": True})
        self.assertEqual(added.status_code, 200)
        self.assertEqual(repeated.get_json()["item"]["watchlist"], True)
        self.assertEqual(len(self.client.get("/api/library").get_json()["items"]), 1)
        removed = self.client.patch("/api/library/movies/157336", json={"watchlist": False})
        self.assertFalse(removed.get_json()["item"]["watchlist"])
        self.assertEqual(self.client.get("/api/library").get_json()["items"], [])

    def test_watched_and_favorite_statuses_can_be_set_and_cleared(self):
        movie_id = 24428
        result = self.client.patch("/api/library/movies/24428", json={"watched": True, "favorite": True})
        self.assertTrue(result.get_json()["item"]["watched"])
        self.assertTrue(result.get_json()["item"]["favorite"])
        self.client.patch(f"/api/library/movies/{movie_id}", json={"watched": False, "favorite": False})
        self.assertEqual(self.client.get("/api/library").get_json()["items"], [])

    def test_existing_database_migrates_preference_without_losing_records(self):
        with tempfile.TemporaryDirectory() as folder:
            legacy_path = Path(folder) / "legacy.sqlite3"
            db = sqlite3.connect(legacy_path)
            db.executescript("""
                CREATE TABLE owners (owner_id TEXT PRIMARY KEY);
                CREATE TABLE catalog_movies (movie_id INTEGER PRIMARY KEY);
                CREATE TABLE movie_state (
                    owner_id TEXT NOT NULL, movie_id INTEGER NOT NULL,
                    watchlist INTEGER NOT NULL DEFAULT 0, watched INTEGER NOT NULL DEFAULT 0,
                    favorite INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
                    PRIMARY KEY (owner_id, movie_id)
                );
                INSERT INTO owners VALUES ('local');
                INSERT INTO catalog_movies VALUES (157336);
                INSERT INTO movie_state VALUES ('local', 157336, 1, 0, 1, 'before-migration');
            """)
            db.close()
            with patch.object(library_store, "DB_PATH", legacy_path):
                library_store.initialize(backend.by_id.keys())
                library_store.initialize(backend.by_id.keys())
                migrated = sqlite3.connect(legacy_path)
                try:
                    columns = {row[1] for row in migrated.execute("PRAGMA table_info(movie_state)")}
                    state = migrated.execute("SELECT watchlist, watched, favorite, preference, updated_at FROM movie_state WHERE movie_id = 157336").fetchone()
                finally:
                    migrated.close()
            self.assertIn("preference", columns)
            self.assertEqual(state, (1, 0, 1, None, "before-migration"))

    def test_like_and_dislike_preferences_can_be_set_replaced_and_cleared(self):
        url = "/api/library/movies/157336"
        liked = self.client.patch(url, json={"preference": "like"})
        self.assertEqual(liked.status_code, 200)
        self.assertEqual(liked.get_json()["item"]["preference"], "like")
        disliked = self.client.patch(url, json={"preference": "dislike"})
        self.assertEqual(disliked.status_code, 200)
        self.assertEqual(disliked.get_json()["item"]["preference"], "dislike")
        cleared = self.client.patch(url, json={"preference": None})
        self.assertEqual(cleared.status_code, 200)
        self.assertIsNone(cleared.get_json()["item"]["preference"])
        self.assertEqual(self.client.get("/api/library").get_json()["items"], [])

    def test_invalid_preference_values_and_unknown_movie_id(self):
        for value in ("favorite", "", False, 1, [], {}):
            with self.subTest(value=value):
                self.assertEqual(self.client.patch("/api/library/movies/157336", json={"preference": value}).status_code, 400)
        self.assertEqual(self.client.patch("/api/library/movies/999999", json={"preference": "like"}).status_code, 404)

    def test_preference_only_movie_appears_in_library(self):
        self.client.patch("/api/library/movies/157336", json={"preference": "like"})
        items = self.client.get("/api/library").get_json()["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["movie"]["id"], 157336)
        self.assertEqual(items[0]["preference"], "like")
        self.assertFalse(items[0]["watchlist"])
        self.assertFalse(items[0]["watched"])
        self.assertFalse(items[0]["favorite"])

    def test_preferences_do_not_change_other_movie_states(self):
        url = "/api/library/movies/24428"
        self.client.patch(url, json={"watchlist": True, "watched": True, "favorite": True})
        self.client.patch(url, json={"preference": "like"})
        saved = self.client.patch(url, json={"preference": "dislike"}).get_json()["item"]
        self.assertTrue(saved["watchlist"])
        self.assertTrue(saved["watched"])
        self.assertTrue(saved["favorite"])
        self.assertEqual(saved["preference"], "dislike")
        cleared = self.client.patch(url, json={"preference": None}).get_json()["item"]
        self.assertTrue(cleared["watchlist"])
        self.assertTrue(cleared["watched"])
        self.assertTrue(cleared["favorite"])
        self.assertIsNone(cleared["preference"])

    def test_collection_create_rename_delete_and_duplicate_names(self):
        created = self.client.post("/api/collections", json={"name": "Film night"})
        self.assertEqual(created.status_code, 201)
        collection_id = created.get_json()["collection"]["collection_id"]
        self.assertEqual(self.client.post("/api/collections", json={"name": "Film night"}).status_code, 409)
        self.assertEqual(self.client.post("/api/collections", json={"name": " "}).status_code, 400)
        renamed = self.client.patch(f"/api/collections/{collection_id}", json={"name": "Weekend"})
        self.assertEqual(renamed.get_json()["collection"]["name"], "Weekend")
        self.assertEqual(self.client.delete(f"/api/collections/{collection_id}").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/collections/{collection_id}").status_code, 404)

    def test_collection_membership_is_idempotent_and_removable(self):
        collection_id = self.client.post("/api/collections", json={"name": "Sci-fi"}).get_json()["collection"]["collection_id"]
        url = f"/api/collections/{collection_id}/movies/157336"
        self.assertEqual(self.client.put(url).get_json(), {"added": True})
        self.assertEqual(self.client.put(url).get_json(), {"added": False})
        collection = self.client.get(f"/api/collections/{collection_id}").get_json()["collection"]
        self.assertEqual(collection["movie_ids"], [157336])
        self.assertEqual([movie["id"] for movie in collection["movies"]], [157336])
        self.assertEqual(self.client.delete(url).get_json(), {"removed": True})
        self.assertEqual(self.client.delete(url).get_json(), {"removed": False})

    def test_duplicate_title_movies_keep_separate_ids(self):
        results = self.client.get("/api/movies/search?q=the%20host&limit=50").get_json()["results"]
        ids = sorted(movie["id"] for movie in results)
        self.assertEqual(len(ids), 2)
        collection_id = self.client.post("/api/collections", json={"name": "Both Hosts"}).get_json()["collection"]["collection_id"]
        for movie_id in ids:
            self.assertEqual(self.client.put(f"/api/collections/{collection_id}/movies/{movie_id}").status_code, 200)
        saved = self.client.get(f"/api/collections/{collection_id}").get_json()["collection"]["movie_ids"]
        self.assertEqual(saved, ids)

    def test_invalid_movie_and_collection_ids(self):
        self.assertEqual(self.client.patch("/api/library/movies/999999", json={"favorite": True}).status_code, 404)
        self.assertEqual(self.client.put("/api/collections/999999/movies/157336").status_code, 404)
        self.assertEqual(self.client.put("/api/collections/2/movies/999999").status_code, 404)
        self.assertEqual(self.client.patch("/api/library/movies/157336", json={"watched": "yes"}).status_code, 400)

    def test_data_survives_database_close_and_reopen_and_init_is_safe(self):
        self.client.patch("/api/library/movies/157336", json={"watchlist": True, "favorite": True, "preference": "like"})
        collection_id = self.client.post("/api/collections", json={"name": "Reopen"}).get_json()["collection"]["collection_id"]
        self.client.put(f"/api/collections/{collection_id}/movies/157336")
        library_store.initialize(backend.by_id.keys())
        reopened = sqlite3.connect(library_store.DB_PATH)
        try:
            state = reopened.execute("SELECT watchlist, favorite, preference FROM movie_state WHERE movie_id = 157336").fetchone()
            member = reopened.execute("SELECT movie_id FROM collection_movies WHERE collection_id = ?", (collection_id,)).fetchone()
        finally:
            reopened.close()
        self.assertEqual(state, (1, 1, "like"))
        self.assertEqual(member, (157336,))

    def test_database_errors_do_not_expose_details(self):
        with patch.object(library_store, "list_movie_states", side_effect=sqlite3.OperationalError("private SQL detail")):
            response = self.client.get("/api/library")
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private SQL detail", response.get_data(as_text=True))

    def recommend(self, movie_id, title, top_n=10):
        response = self.client.post("/api/recommend", json={"movie_id": movie_id, "title": title, "top_n": top_n})
        self.assertEqual(response.status_code, 200, response.get_json())
        return response.get_json()

    def set_preference(self, movie_id, preference):
        response = self.client.patch(f"/api/library/movies/{movie_id}", json={"preference": preference})
        self.assertEqual(response.status_code, 200, response.get_json())

    def test_no_preferences_preserve_exact_original_cosine_ranking_and_api_fields(self):
        movie_id = 157336
        idx = backend.by_id[movie_id]
        scores = backend.cosine_similarity(backend.payload["model"]["matrix"][idx], backend.payload["model"]["matrix"]).ravel()
        scores[idx] = -1
        ids = np.array([movie["id"] for movie in backend.catalog])
        expected = [int(ids[i]) for i in np.lexsort((ids, -scores)) if scores[i] > 0][:10]

        result = self.recommend(movie_id, "Interstellar")

        self.assertEqual([movie["id"] for movie in result["recommendations"]], expected)
        self.assertEqual(result["recommendation_mode"], "content_based")
        self.assertEqual(result["preference_context"]["liked_count"], 0)
        self.assertEqual(result["preference_context"]["disliked_count"], 0)
        for movie in result["recommendations"]:
            self.assertEqual(movie["similarity"], movie["ranking_score"])
            self.assertEqual(movie["recommendation_mode"], "content_based")
            self.assertIn("shared_genres", movie)
            self.assertIn("shared_keywords", movie)

    def test_like_profile_influences_ranking_and_selected_like_is_not_double_counted(self):
        self.set_preference(157336, "like")
        self.set_preference(238, "like")
        result = self.recommend(157336, "Interstellar")

        self.assertEqual(result["recommendation_mode"], "personalized")
        self.assertEqual(result["preference_context"]["liked_count"], 2)
        self.assertEqual(result["preference_context"]["positive_profile_count"], 1)
        self.assertNotIn(157336, [movie["id"] for movie in result["recommendations"]])
        self.assertTrue(any(abs(movie["ranking_score"] - movie["similarity"]) > 1e-10
                            for movie in result["recommendations"]))

    def test_dislike_profile_affects_ranking_and_disliked_movies_are_excluded(self):
        self.set_preference(286217, "dislike")  # The Martian
        result = self.recommend(157336, "Interstellar")

        self.assertEqual(result["recommendation_mode"], "personalized")
        self.assertEqual(result["preference_context"]["negative_profile_count"], 1)
        self.assertNotIn(286217, [movie["id"] for movie in result["recommendations"]])
        for movie in result["recommendations"]:
            self.assertAlmostEqual(movie["similarity"], float(
                backend.cosine_similarity(backend.payload["model"]["matrix"][backend.by_id[157336]],
                                          backend.payload["model"]["matrix"][backend.by_id[movie["id"]]])[0, 0]))

    def test_positive_and_negative_profiles_use_requested_formula(self):
        self.set_preference(238, "like")
        self.set_preference(597, "dislike")
        result = self.recommend(157336, "Interstellar")
        matrix = backend.payload["model"]["matrix"]
        positive = normalize(matrix[[backend.by_id[238]], :], norm="l2", axis=1)
        negative = normalize(matrix[[backend.by_id[597]], :], norm="l2", axis=1)
        positive = normalize(positive, norm="l2", axis=1)
        negative = normalize(negative, norm="l2", axis=1)

        self.assertEqual(result["recommendation_mode"], "personalized")
        self.assertEqual(result["preference_context"]["positive_profile_count"], 1)
        self.assertEqual(result["preference_context"]["negative_profile_count"], 1)
        for movie in result["recommendations"]:
            expected = (0.75 * movie["similarity"]
                        + 0.25 * float(backend.cosine_similarity(positive, matrix[backend.by_id[movie["id"]]])[0, 0])
                        - 0.15 * float(backend.cosine_similarity(negative, matrix[backend.by_id[movie["id"]]])[0, 0]))
            self.assertAlmostEqual(movie["ranking_score"], expected, places=7)
            self.assertIsNotNone(movie["preference_positive_similarity"])
            self.assertIsNotNone(movie["preference_negative_similarity"])
            self.assertAlmostEqual(movie["similarity"], float(
                backend.cosine_similarity(matrix[backend.by_id[157336]], matrix[backend.by_id[movie["id"]]])[0, 0]))

    def test_duplicate_titles_are_selected_by_numeric_id(self):
        results = self.client.get("/api/movies/search?q=the%20host&limit=50").get_json()["results"]
        self.assertEqual(len(results), 2)
        for movie in results:
            result = self.recommend(movie["id"], movie["title"], top_n=3)
            self.assertEqual(result["query_movie"]["id"], movie["id"])
            self.assertNotIn(movie["id"], [match["id"] for match in result["recommendations"]])

    def test_equal_scores_are_ordered_by_movie_id(self):
        movie_id = 157336
        ids = sorted(movie["id"] for movie in backend.catalog if movie["id"] != movie_id)
        with patch.object(backend, "cosine_similarity", return_value=np.ones(len(backend.catalog))):
            result = self.recommend(movie_id, "Interstellar", top_n=10)
        self.assertEqual([movie["id"] for movie in result["recommendations"]], ids[:10])
        self.assertTrue(all(movie["similarity"] == 1 and movie["ranking_score"] == 1
                            for movie in result["recommendations"]))

    def test_selected_movie_disliked_movie_and_legacy_response_compatibility(self):
        self.set_preference(157336, "dislike")
        result = self.recommend(157336, "Interstellar", top_n=5)
        self.assertEqual(result["recommendation_mode"], "personalized")
        self.assertNotIn(157336, [movie["id"] for movie in result["recommendations"]])
        self.assertEqual(result["count"], len(result["recommendations"]))
        self.assertIn("query_movie", result)
        self.assertIn("model", result)
        self.assertTrue(all("similarity" in movie and "shared_genres" in movie and "shared_keywords" in movie
                            for movie in result["recommendations"]))


if __name__ == "__main__":
    unittest.main()
