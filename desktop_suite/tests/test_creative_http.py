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
