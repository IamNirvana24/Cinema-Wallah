import os
import json
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
from urllib.error import HTTPError

from backend import app as backend


class MovieApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = backend.app.test_client()
        cls.owner_password = "test-owner-password-123"

    def setUp(self):
        self.password_patcher = patch.object(backend, "OWNER_PASSWORD", self.owner_password)
        self.password_patcher.start()
        self.addCleanup(self.password_patcher.stop)
        with backend.login_failure_lock:
            backend.login_failures.clear()
        self.client.post("/api/logout")
        response = self.client.post("/api/login", json={"password": self.owner_password})
        self.assertEqual(response.status_code, 200)

    def test_protected_api_routes_require_authentication(self):
        self.client.post("/api/logout")
        paths = [
            ("GET", "/api/movies/search"),
            ("GET", "/api/movies/157336"),
            ("GET", "/api/movies/157336/poster"),
            ("GET", "/api/library"),
            ("GET", "/api/collections"),
            ("POST", "/api/recommend"),
        ]
        for method, path in paths:
            with self.subTest(method=method, path=path):
                response = self.client.open(path, method=method)
                self.assertEqual(response.status_code, 401)
        self.assertEqual(self.client.get("/api/auth/status").get_json(), {"authenticated": False})
        self.assertEqual(self.client.get("/api/auth/status/").status_code, 401)

    def test_correct_password_logs_in_and_protected_api_works(self):
        self.client.post("/api/logout")
        response = self.client.post("/api/login", json={"password": self.owner_password})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["authenticated"])
        self.assertTrue(self.client.get("/api/auth/status").get_json()["authenticated"])
        self.assertEqual(self.client.get("/api/movies/search?q=interstellar").status_code, 200)

    def test_incorrect_password_is_rejected_without_echoing_password(self):
        self.client.post("/api/logout")
        password = "definitely-not-the-owner-password"
        response = self.client.post("/api/login", json={"password": password})
        self.assertEqual(response.status_code, 401)
        self.assertNotIn(password, response.get_data(as_text=True))
        self.assertFalse(self.client.get("/api/auth/status").get_json()["authenticated"])

    def test_logout_invalidates_session_and_status_changes(self):
        self.assertTrue(self.client.get("/api/auth/status").get_json()["authenticated"])
        response = self.client.post("/api/logout")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.get_json()["authenticated"])
        self.assertFalse(self.client.get("/api/auth/status").get_json()["authenticated"])
        self.assertEqual(self.client.get("/api/library").status_code, 401)

    def test_login_attempts_are_rate_limited(self):
        self.client.post("/api/logout")
        for _ in range(backend.LOGIN_MAX_FAILURES):
            self.assertEqual(self.client.post("/api/login", json={"password": "wrong-password"}).status_code, 401)
        limited = self.client.post("/api/login", json={"password": self.owner_password})
        self.assertEqual(limited.status_code, 429)
        self.assertIn("Retry-After", limited.headers)

    def test_missing_local_owner_password_is_reported_without_exposing_configuration(self):
        with patch.object(backend, "OWNER_PASSWORD", ""):
            response = self.client.post("/api/login", json={"password": self.owner_password})
        self.assertEqual(response.status_code, 503)
        self.assertIn("not configured", response.get_json()["error"])

    def test_render_security_configuration_rejects_missing_or_placeholder_secrets(self):
        with self.assertRaises(RuntimeError):
            backend.validate_secret_configuration("", "", True)
        with self.assertRaises(RuntimeError):
            backend.validate_secret_configuration("replace-with-a-random-secret", "long-enough-owner-password", True)
        secret = "z" * 40
        self.assertEqual(backend.validate_secret_configuration(secret, "a-strong-owner-password", True), secret)

    def test_static_frontend_artwork_remains_public(self):
        response = self.client.get("/artwork/interstellar-backdrop.jpg")
        self.assertEqual(response.status_code, 200)
        response.close()

    def test_saved_catalog_and_search_normalization(self):
        self.assertEqual(len(backend.catalog), 4803)
        self.assertEqual(self.client.get("/api/health").status_code, 200)
        partial = self.client.get("/api/movies/search?q=tit&limit=50").get_json()
        self.assertGreater(partial["count"], 0)
        normalized = self.client.get("/api/movies/search?q=%20%20tHe%20%20dArK%20kNiGhT%20%20&limit=50").get_json()
        self.assertEqual(normalized["count"], 3)
        self.assertEqual(self.client.get("/api/movies/search?q=not-a-real-movie").get_json()["count"], 0)

    def test_health_hides_internal_model_load_errors(self):
        with patch.object(backend, "payload", None):
            response = self.client.get("/api/health")
        body = response.get_json()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(body["status"], "degraded")
        self.assertFalse(body["model_loaded"])
        self.assertTrue(body["error"])
        self.assertNotIn("FileNotFoundError", body["error"])

    def test_cors_allows_current_local_vite_origin(self):
        response = self.client.get("/api/health", headers={"Origin": "http://127.0.0.1:8001"})
        self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:8001")

    def test_duplicate_titles_remain_distinct_by_movie_id(self):
        result = self.client.get("/api/movies/search?q=the%20host&limit=50").get_json()
        self.assertEqual(result["count"], 2)
        ids = {movie["id"] for movie in result["results"]}
        self.assertEqual(len(ids), 2)
        self.assertEqual(self.client.post("/api/recommend", json={"title": "The Host"}).status_code, 409)
        for movie in result["results"]:
            self.assertEqual(self.client.get("/api/movies/" + str(movie["id"])).status_code, 200)

    def test_invalid_title_has_catalog_specific_message(self):
        response = self.client.post("/api/recommend", json={"title": "not a real movie"})
        self.assertEqual(response.status_code, 404)
        self.assertIn("Movie not found in current catalog", response.get_json()["error"])

    def test_requested_recommendations_and_overlap_metadata(self):
        for title in ("Titanic", "Interstellar", "The Dark Knight"):
            with self.subTest(title=title):
                response = self.client.post("/api/recommend", json={"title": title, "top_n": 5})
                self.assertEqual(response.status_code, 200)
                body = response.get_json()
                source = body["query_movie"]
                self.assertGreater(len(body["recommendations"]), 0)
                for match in body["recommendations"]:
                    self.assertEqual(match["shared_genres"], sorted(set(source["genres"]) & set(match["genres"])))
                    self.assertEqual(
                        match["shared_keywords"],
                        sorted(set(source["keywords"]) & set(match["keywords"]))[:5],
                    )

    def test_missing_poster_falls_back_when_tmdb_credentials_are_absent(self):
        movie = next(movie for movie in backend.catalog if movie["poster_path"] is None)
        with patch.dict(os.environ, {"TMDB_API_KEY": "", "TMDB_READ_ACCESS_TOKEN": ""}, clear=False):
            with backend.poster_cache_lock:
                backend.poster_cache.pop(movie["id"], None)
                backend.poster_image_cache.pop(movie["id"], None)
            response = self.client.get(movie["poster_url"])
        self.assertEqual(response.status_code, 404)
        self.assertIn("No poster is available", response.get_json()["error"])

    def test_tmdb_search_prefers_exact_title_and_release_year(self):
        body = {"results": [
            {"title": "The Host", "original_title": "The Host", "release_date": "2013-05-10", "poster_path": "/wrong.jpg"},
            {"title": "The Host", "original_title": "The Host", "release_date": "2006-07-27", "poster_path": "/right.jpg"},
        ]}
        response = unittest.mock.MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps(body).encode()
        with patch.object(backend, "TMDB_API_KEY", "private-test-key"), patch.object(backend, "urlopen", return_value=response) as fetch:
            poster, status = backend.find_tmdb_poster_path("The Host", "2006-07-27")
        self.assertEqual((poster, status), ("/right.jpg", "ok"))
        query = parse_qs(urlparse(fetch.call_args.args[0].full_url).query)
        self.assertEqual(query["primary_release_year"], ["2006"])
        self.assertEqual(query["query"], ["The Host"])

    def test_poster_lookup_is_cached_by_movie_id(self):
        movie = next(movie for movie in backend.catalog if movie["poster_path"] is None)
        with backend.poster_cache_lock:
            backend.poster_cache.pop(movie["id"], None)
            backend.poster_image_cache.pop(movie["id"], None)
        image_response = unittest.mock.MagicMock()
        image_response.__enter__.return_value.read.return_value = b"valid image bytes"
        image_response.__enter__.return_value.headers.get_content_type.return_value = "image/jpeg"
        with patch.object(backend, "find_tmdb_poster_path", return_value=("/found.jpg", "ok")) as lookup, \
                patch.object(backend, "urlopen", return_value=image_response) as fetch:
            first = self.client.get(movie["poster_url"])
            second = self.client.get(movie["poster_url"])
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.mimetype, "image/jpeg")
        self.assertEqual(first.data, b"valid image bytes")
        self.assertEqual(second.data, b"valid image bytes")
        lookup.assert_called_once_with(movie["title"], movie["release_date"])
        fetch.assert_called_once()

    def test_stored_poster_path_is_proxied_and_cached(self):
        movie = backend.catalog[backend.by_id[597]]
        self.assertTrue(movie["poster_path"])
        with backend.poster_cache_lock:
            backend.poster_cache.pop(movie["id"], None)
            backend.poster_image_cache.pop(movie["id"], None)
        image_response = unittest.mock.MagicMock()
        image_response.__enter__.return_value.read.return_value = b"stored path image"
        image_response.__enter__.return_value.headers.get_content_type.return_value = "image/jpeg"
        with patch.object(backend, "find_tmdb_poster_path") as search, \
                patch.object(backend, "urlopen", return_value=image_response) as fetch:
            first = self.client.get(movie["poster_url"])
            second = self.client.get(movie["poster_url"])
        self.assertEqual(first.data, b"stored path image")
        self.assertEqual(second.data, b"stored path image")
        search.assert_not_called()
        fetch.assert_called_once()

    def test_broken_stored_poster_retries_title_year_search(self):
        movie = backend.catalog[backend.by_id[597]]
        with backend.poster_cache_lock:
            backend.poster_cache.pop(movie["id"], None)
            backend.poster_image_cache.pop(movie["id"], None)
        image_response = unittest.mock.MagicMock()
        image_response.__enter__.return_value.read.return_value = b"fresh image bytes"
        image_response.__enter__.return_value.headers.get_content_type.return_value = "image/jpeg"
        broken = HTTPError("https://image.tmdb.org/stale.jpg", 404, "not found", {}, None)
        with patch.object(backend, "find_tmdb_poster_path", return_value=("/fresh.jpg", "ok")) as search, \
                patch.object(backend, "urlopen", side_effect=[broken, image_response]) as fetch:
            response = self.client.get(movie["poster_url"])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, b"fresh image bytes")
        search.assert_called_once_with(movie["title"], movie["release_date"])
        self.assertEqual(fetch.call_count, 2)
        self.assertIn("/w500" + movie["poster_path"], fetch.call_args_list[0].args[0].full_url)
        self.assertIn("/w500/fresh.jpg", fetch.call_args_list[1].args[0].full_url)
        broken.close()

    def test_credentials_are_not_returned_by_catalog_api(self):
        result = self.client.get("/api/movies/157336").get_json()
        self.assertNotIn("TMDB_API_KEY", json.dumps(result))
        self.assertNotIn("private-test-key", json.dumps(result))


if __name__ == "__main__":
    unittest.main()
