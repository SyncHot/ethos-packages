"""ethos-editor assistant store: concurrency + error-contract regression (#210).

Guards the fixes from audit follow-up #156 in `ethos-editor/server/main.py`:

1. **No lost updates** — every load-modify-save sequence runs under one
   module-level `_LOCK` (pattern: ethos-sticky-notes), so concurrent requests
   (`POST /providers` + `PUT /settings` + `DELETE`) cannot overwrite each
   other's changes on the single JSON store.
2. **Unique temp file** — `save_state` writes through `tempfile.mkstemp` +
   `os.replace`, never a fixed `{STORE_FILE}.tmp`, so parallel writers cannot
   interleave into one shared temp file.
3. **Corrupt store is quarantined, not silently reseeded** — an unreadable
   `assistant.json` is moved to `*.corrupt-<ts>-<rand>` and reported (pattern:
   ethos-books `_load`, vmm `store.read`) instead of being replaced by an
   empty seed with one stderr line.
4. **Error contract** — an `OSError` from `save_state` reaches the client as
   `500 {"error": ...}`, never as a broken response (module docstring).

Run:  python3 -m unittest tests.test_editor_state_concurrency -v
"""
from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAIN_PY = ROOT / "ethos-editor" / "server" / "main.py"


def _load_module(data_dir: str):
    """Import the assistant server with its state dir pointed at `data_dir`."""
    old = os.environ.get("ETHOS_PACKAGE_DATA_DIR")
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = data_dir
    try:
        spec = importlib.util.spec_from_file_location("editor_server_main", MAIN_PY)
        assert spec and spec.loader
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        if old is None:
            os.environ.pop("ETHOS_PACKAGE_DATA_DIR", None)
        else:
            os.environ["ETHOS_PACKAGE_DATA_DIR"] = old


class _ServerCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.mod = _load_module(self._tmp.name)
        # Keep test output clean: the handler logs every request to stdout.
        self._orig_log = self.mod.Handler.log_message
        self.mod.Handler.log_message = lambda *a, **k: None
        self.addCleanup(setattr, self.mod.Handler, "log_message", self._orig_log)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), self.mod.Handler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._stop_server)

    def _stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    def _request(self, method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read() or b"{}")
        except urllib.error.HTTPError as exc:
            body = exc.read()
            try:
                return exc.code, json.loads(body or b"{}")
            except ValueError:
                return exc.code, {"raw": body.decode("utf-8", "replace")}


class TestCorruptStoreQuarantine(_ServerCase):
    def test_unreadable_store_is_quarantined_not_reseeded_silently(self):
        store = Path(self.mod.STORE_FILE)
        store.write_text("{ this is not json", encoding="utf-8")
        state = self.mod.load_state()
        # Caller still gets a usable seeded state...
        self.assertIn("qwen4", state["providers"])
        # ...but the broken file is kept for inspection, never silently dropped.
        quarantined = [p.name for p in store.parent.glob("assistant.json.corrupt-*")]
        self.assertEqual(len(quarantined), 1, f"expected one quarantine file, got {quarantined}")
        self.assertEqual((store.parent / quarantined[0]).read_text(encoding="utf-8"), "{ this is not json")

    def test_non_dict_store_is_quarantined(self):
        store = Path(self.mod.STORE_FILE)
        store.write_text("[1, 2, 3]", encoding="utf-8")
        state = self.mod.load_state()
        self.assertIn("qwen4", state["providers"])
        quarantined = list(store.parent.glob("assistant.json.corrupt-*"))
        self.assertEqual(len(quarantined), 1)


class TestSaveStateAtomicity(_ServerCase):
    def test_concurrent_saves_leave_a_valid_store_and_no_temp_leftovers(self):
        barrier = threading.Barrier(8)

        def writer(idx: int):
            barrier.wait()
            self.mod.save_state({"version": 1, "writer": idx, "pad": "x" * 4096})

        threads = [threading.Thread(target=writer, args=(i,)) for i in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=10)
        data = json.loads(Path(self.mod.STORE_FILE).read_text(encoding="utf-8"))
        self.assertIn(data["writer"], range(8))  # exactly one writer's snapshot won
        leftovers = [p.name for p in Path(self.mod.STATE_DIR).glob(".assistant.json.*")]
        self.assertEqual(leftovers, [], f"temp files left behind: {leftovers}")


class TestConcurrentRequestsNoLostUpdates(_ServerCase):
    def test_parallel_provider_writes_and_settings_update_all_survive(self):
        # Seed one provider so DELETE has something to remove.
        status, _ = self._request("POST", "/providers", {"id": "doomed", "kind": "openai"})
        self.assertEqual(status, 200)

        errors: list[str] = []

        def add_provider(idx: int):
            try:
                status, body = self._request(
                    "POST", "/providers", {"id": f"p{idx:02d}", "kind": "openai", "label": f"P{idx}"}
                )
                if status != 200 or "provider" not in body:
                    errors.append(f"POST p{idx}: {status} {body}")
            except Exception as exc:  # noqa: BLE001 - reported below
                errors.append(f"POST p{idx}: {exc!r}")

        def put_settings():
            try:
                status, body = self._request("PUT", "/settings", {"system": "concurrent-system"})
                if status != 200:
                    errors.append(f"PUT /settings: {status} {body}")
            except Exception as exc:  # noqa: BLE001 - reported below
                errors.append(f"PUT /settings: {exc!r}")

        def delete_doomed():
            try:
                status, body = self._request("DELETE", "/providers/doomed")
                if status != 200:
                    errors.append(f"DELETE doomed: {status} {body}")
            except Exception as exc:  # noqa: BLE001 - reported below
                errors.append(f"DELETE doomed: {exc!r}")

        threads = [threading.Thread(target=add_provider, args=(i,)) for i in range(6)]
        threads += [threading.Thread(target=put_settings) for _ in range(3)]
        threads.append(threading.Thread(target=delete_doomed))
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=15)

        self.assertEqual(errors, [], f"request failures: {errors}")
        status, body = self._request("GET", "/providers")
        self.assertEqual(status, 200)
        ids = {p["id"] for p in body["providers"]}
        # Without the lock, last-writer-wins on the whole file loses most of
        # these; with it every concurrent mutation must be present.
        for i in range(6):
            self.assertIn(f"p{i:02d}", ids, f"lost update: provider p{i:02d} missing from {ids}")
        self.assertNotIn("doomed", ids)
        self.assertEqual(body["system"], "concurrent-system")


class TestSaveErrorContract(_ServerCase):
    def test_oserror_from_save_state_returns_500_json(self):
        original = self.mod.save_state

        def boom(state):
            raise OSError(30, "Read-only file system")

        vars(self.mod)["save_state"] = boom
        try:
            status, body = self._request("PUT", "/settings", {"system": "x"})
        finally:
            vars(self.mod)["save_state"] = original
        self.assertEqual(status, 500)
        self.assertIn("error", body)  # documented contract: {"error": "..."}, never a broken response
        self.assertNotIn("raw", body)


if __name__ == "__main__":
    unittest.main()
