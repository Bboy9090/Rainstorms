"""Data integrity & concurrency tests for Bobby's Story Bench local record storage."""
import concurrent.futures
import json
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import app_engine as engine

BODY = {
    "book": "Rainstorms",
    "chapter": "Chapter 1",
    "art_prompt": "Moonlit courtyard",
    "notes": "Continuity beat",
    "prose": "First line of prose.",
}


class RecordTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = pathlib.Path(temp.name) / "stories.json"
        p = patch.object(engine, "_db", return_value=self.path)
        p.start()
        self.addCleanup(p.stop)

    def test_append_roundtrip_and_distinct_ids(self):
        a = engine.save_record(BODY)
        b = engine.save_record(dict(BODY, chapter="Chapter 2"))
        self.assertEqual(len(b), 2)
        self.assertNotEqual(a[0]["id"], b[1]["id"])
        self.assertEqual(engine.load_stories(), b)
        self.assertEqual(b[1]["prose"], BODY["prose"])

    def test_legacy_record_and_extra_fields_preserved(self):
        old = {
            "id": "legacy1",
            "book": "Legacy Book",
            "chapter": "Old Chapter",
            "art_prompt": "Ink sketch",
            "prose": "Preserved prose",
            "extra": "keep this",
        }
        self.path.write_text(json.dumps([old]), encoding="utf-8")
        new = engine.save_record(BODY)
        self.assertEqual(new[0], old)
        self.assertEqual(len(new), 2)

    def test_corrupt_original_never_overwritten(self):
        for bad in (b"{broken", b"null", b'[{"id":"a","id":"b"}]', b"\xff"):
            self.path.write_bytes(bad)
            with self.assertRaises(engine.RecordError):
                engine.load_stories()
            with self.assertRaises(engine.RecordError):
                engine.save_record(BODY)
            self.assertEqual(self.path.read_bytes(), bad)
            self.assertFalse(self.path.with_name("stories.json.write-lock").exists())

    def test_wrong_schema_never_overwritten(self):
        self.path.write_text('[{"id":"broken"}]', encoding="utf-8")
        original = self.path.read_bytes()
        with self.assertRaises(engine.RecordError):
            engine.load_stories()
        with self.assertRaises(engine.RecordError):
            engine.save_record(BODY)
        self.assertEqual(self.path.read_bytes(), original)

    def test_invalid_input_does_not_create_store(self):
        with self.assertRaises(engine.RecordError):
            engine.save_record(dict(BODY, chapter=""))
        self.assertFalse(self.path.exists())

    def test_lock_conflict_preserves_store(self):
        engine.save_record(BODY)
        before = self.path.read_bytes()
        lock = self.path.with_name("stories.json.write-lock")
        lock.touch()
        with self.assertRaises(engine.RecordError):
            engine.save_record(BODY)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertTrue(lock.exists())

    def test_replace_failure_preserves_original(self):
        engine.save_record(BODY)
        before = self.path.read_bytes()
        with patch.object(engine.os, "replace", side_effect=OSError("injected failure")):
            with self.assertRaises(OSError):
                engine.save_record(BODY)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])

    def test_concurrent_saves_never_silently_drop_accepted_records(self):
        def attempt(i):
            try:
                engine.save_record(dict(BODY, chapter=str(i)))
                return str(i)
            except engine.RecordError:
                return None

        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            accepted = {x for x in pool.map(attempt, range(24)) if x is not None}
        self.assertTrue(accepted)
        self.assertEqual({r["chapter"] for r in engine.load_stories()}, accepted)

    def test_symlink_rejected(self):
        target = self.path.parent / "original.json"
        target.write_text(json.dumps([]), encoding="utf-8")
        self.path.symlink_to(target)
        before = target.read_bytes()
        with self.assertRaises(engine.RecordError):
            engine.load_stories()
        with self.assertRaises(engine.RecordError):
            engine.save_record(BODY)
        self.assertEqual(target.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
