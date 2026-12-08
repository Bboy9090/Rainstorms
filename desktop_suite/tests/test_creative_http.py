"""HTTP contracts against real Flask routes, preserving full CRUD, export, and fail-closed storage."""
import json
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import app_engine as engine
import platform_exclusive

BODY = {
    "book": "Rainstorms",
    "chapter": "Chapter 1",
    "art_prompt": "Golden lightning",
    "notes": "Act 1 opening",
    "prose": "Rain fell across the courtyard.",
}
ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = "/api/chapters"
BASE = "http://127.0.0.1:8765"


class HTTPTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp_dir = pathlib.Path(temp.name)
        self.path = self.temp_dir / "stories.json"
        p_db = patch.object(engine, "_db", return_value=self.path)
        p_dir = patch.object(platform_exclusive, "local_data_dir", return_value=self.temp_dir)
        p_db.start()
        p_dir.start()
        self.addCleanup(p_db.stop)
        self.addCleanup(p_dir.stop)
        meta = json.loads((ROOT / "app_meta.json").read_text(encoding="utf-8"))
        self.client = engine.create_app(8765, ROOT, meta).test_client()

    def test_full_crud_and_export_flow(self):
        res_post = self.client.post(URL, json=BODY, base_url=BASE)
        self.assertEqual(res_post.status_code, 200)
        self.assertIs(res_post.json["ok"], True)
        chap_id = res_post.json["chapter"]["id"]

        res_get = self.client.get(URL, base_url=BASE)
        self.assertEqual(res_get.status_code, 200)
        self.assertEqual(len(res_get.json["chapters"]), 1)

        res_put = self.client.put(
            f"{URL}/{chap_id}",
            json=dict(BODY, prose="Updated rainstorm prose."),
            base_url=BASE,
        )
        self.assertEqual(res_put.status_code, 200)
        self.assertEqual(res_put.json["chapter"]["prose"], "Updated rainstorm prose.")

        for fmt in ("md", "html", "json"):
            res_exp = self.client.post("/api/export", json={"format": fmt}, base_url=BASE)
            self.assertEqual(res_exp.status_code, 200)
            self.assertIs(res_exp.json["ok"], True)
            self.assertTrue(pathlib.Path(res_exp.json["path"]).exists())

        res_del = self.client.delete(f"{URL}/{chap_id}", base_url=BASE)
        self.assertEqual(res_del.status_code, 200)
        self.assertEqual(res_del.json["deleted"], chap_id)
        self.assertEqual(res_del.json["chapters"], [])

    def test_repeated_exports_never_overwrite_previous_manuscript(self):
        from datetime import datetime
        fixed = datetime(2026, 12, 7, 12, 0, 0)
        chap = self.client.post(URL, json=BODY, base_url=BASE).json["chapter"]
        with patch.object(engine, "datetime", wraps=datetime) as clock:
            clock.now.return_value = fixed
            first = self.client.post("/api/export", json={"format": "md"}, base_url=BASE)
            self.assertEqual(first.status_code, 200)
            original = pathlib.Path(first.json["path"])
            before = original.read_bytes()
            updated = self.client.put(f'{URL}/{chap["id"]}', json={"prose": "Second version"}, base_url=BASE)
            self.assertEqual(updated.status_code, 200)
            second = self.client.post("/api/export", json={"format": "md"}, base_url=BASE)
            self.assertEqual(second.status_code, 200)
        later = pathlib.Path(second.json["path"])
        self.assertNotEqual(original, later)
        self.assertEqual(original.read_bytes(), before)
        self.assertIn(b"Second version", later.read_bytes())

    def test_html_export_escapes_author_text_without_changing_records(self):
        body = dict(BODY, book="<b>Book</b>", chapter="A & B",
                    art_prompt="<i>Art</i>", prose="<script>example</script>")
        self.assertEqual(self.client.post(URL, json=body, base_url=BASE).status_code, 200)
        res = self.client.post("/api/export", json={"format": "html"}, base_url=BASE)
        self.assertEqual(res.status_code, 200)
        html = pathlib.Path(res.json["path"]).read_text()
        self.assertIn("&lt;script&gt;example&lt;/script&gt;", html)
        self.assertIn("&lt;b&gt;Book&lt;/b&gt;", html)
        self.assertIn("A &amp; B", html)
        self.assertIn("&lt;i&gt;Art&lt;/i&gt;", html)
        self.assertNotIn("<script>example</script>", html)
        self.assertEqual(self.client.get(URL, base_url=BASE).json["chapters"][0]["prose"], body["prose"])

    def test_unsupported_html_illustration_fails_without_losing_original(self):
        body = dict(BODY, illustration_data_url='data:image/png;base64,broken" onerror="test')
        self.assertEqual(self.client.post(URL, json=body, base_url=BASE).status_code, 200)
        before = self.path.read_bytes()
        res = self.client.post("/api/export", json={"format": "html"}, base_url=BASE)
        self.assertEqual(res.status_code, 400)
        self.assertFalse(res.json["ok"])
        self.assertEqual(self.path.read_bytes(), before)
        self.assertFalse(list((self.temp_dir / "exports").glob("*.html")))

    def test_valid_inline_png_exports_and_retains_source(self):
        # A complete 1x1 PNG, test fixture only.
        image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1sAAAAASUVORK5CYII="
        self.assertEqual(self.client.post(URL, json=dict(BODY, illustration_data_url=image), base_url=BASE).status_code, 200)
        before = self.path.read_bytes()
        res = self.client.post("/api/export", json={"format": "html"}, base_url=BASE)
        self.assertEqual(res.status_code, 200)
        html = pathlib.Path(res.json["path"]).read_text()
        self.assertIn(f'<img src="{image}"', html)
        self.assertEqual(self.path.read_bytes(), before)

    def test_export_sync_failure_preserves_prior_export_and_reports_failure(self):
        self.assertEqual(self.client.post(URL, json=BODY, base_url=BASE).status_code, 200)
        first = self.client.post("/api/export", json={"format": "json"}, base_url=BASE)
        self.assertEqual(first.status_code, 200)
        path = pathlib.Path(first.json["path"])
        before = path.read_bytes()
        with patch.object(engine.os, "fsync", side_effect=OSError("injected export sync failure")):
            res = self.client.post("/api/export", json={"format": "json"}, base_url=BASE)
        self.assertEqual(res.status_code, 503)
        self.assertFalse(res.json["ok"])
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(list(path.parent.iterdir()), [path])

    def test_malformed_export_json_cannot_create_file(self):
        res = self.client.post("/api/export", data="{", content_type="application/json", base_url=BASE)
        self.assertEqual(res.status_code, 400)
        self.assertFalse(res.json["ok"])
        self.assertFalse(list((self.temp_dir / "exports").glob("*")))

    def test_corrupt_store_blocks_all_endpoints_and_preserves_file(self):
        self.path.write_bytes(b"broken-json")
        self.assertEqual(self.client.get(URL, base_url=BASE).status_code, 503)
        self.assertEqual(self.client.post(URL, json=BODY, base_url=BASE).status_code, 503)
        self.assertEqual(self.client.put(f"{URL}/ch-1", json=BODY, base_url=BASE).status_code, 503)
        self.assertEqual(self.client.delete(f"{URL}/ch-1", base_url=BASE).status_code, 503)
        self.assertEqual(self.client.post("/api/export", json={"format": "md"}, base_url=BASE).status_code, 503)
        self.assertEqual(self.client.get("/api/health", base_url=BASE).status_code, 503)
        self.assertEqual(self.path.read_bytes(), b"broken-json")

    def test_not_found_returns_404_without_mutating_store(self):
        self.client.post(URL, json=BODY, base_url=BASE)
        before = self.path.read_bytes()
        self.assertEqual(self.client.put(f"{URL}/missing", json=BODY, base_url=BASE).status_code, 404)
        self.assertEqual(self.client.delete(f"{URL}/missing", base_url=BASE).status_code, 404)
        self.assertEqual(self.path.read_bytes(), before)

    def test_cross_origin_and_wrong_host_rejected(self):
        self.assertEqual(
            self.client.post(URL, json=BODY, base_url=BASE, headers={"Origin": "https://other.invalid"}).status_code,
            403,
        )
        self.assertEqual(self.client.get(URL, base_url="http://other.invalid").status_code, 403)
        self.assertFalse(self.path.exists())

    def test_bad_json_and_content_type(self):
        self.assertEqual(self.client.post(URL, data="bad", base_url=BASE).status_code, 415)
        self.assertEqual(self.client.post(URL, json=[], base_url=BASE).status_code, 400)
        self.assertEqual(self.client.post(URL, json=dict(BODY, chapter=""), base_url=BASE).status_code, 400)
        self.assertEqual(self.client.put(f"{URL}/ch-1", data="bad", base_url=BASE).status_code, 415)
        self.assertEqual(self.client.post("/api/export", json={"format": "exe"}, base_url=BASE).status_code, 400)
        self.assertFalse(self.path.exists())


if __name__ == "__main__":
    unittest.main()
