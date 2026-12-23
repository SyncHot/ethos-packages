#!/usr/bin/env python3
"""Regression guard for ethos-packages#148 — Photos ML Analyse action.

Photos 1.4.13 had no way to trigger the Photos ML analysis: Faces showed
"No faces yet" and Blurry "No blurry photos here" with no affordance, and the
only rescan (``_psRescanNow``) never fed the engine (the auto-feed was removed
in core #405). 1.5.0 adds an explicit, user-initiated Analyse action:

* ``frontend/analysis.js`` — the only code path that POSTs
  ``/api/gallery/ml/scan``; polls ``GET /api/gallery/ml/status`` ONLY while an
  analysis is active (visibility-aware ``poll()``), renders a face/sharpness
  progress banner, handles 503 ``engine_unavailable`` with a readable message +
  Retry, follows 409 ``scan_busy``, and refreshes Faces/Blurry on completion.
* ``frontend/shell.js`` — the toolbar **Analyse** button (``ps-analyse-btn``,
  ``data-action="_psStartAnalysis"``) + the ``#ps-ml-progress`` banner host,
  re-synced after every shell repaint.
* ``frontend/faces.js`` / ``frontend/data.js`` — the Faces and Blurry empty
  states distinguish *not analysed yet* (with an Analyse button) from
  *analysed, nothing matches*; the distinction reads a one-shot
  ``/api/gallery/ml/status`` snapshot that starts no scan.
* Nothing fires on open / view switch / rescan — AC1: no ``POST /scan`` before
  the click (the rescan path stays untouched).

Static pins on the source — the same layer as the other package guards.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FRONTEND = REPO / "ethos-photos" / "frontend"
ANALYSIS_JS = FRONTEND / "analysis.js"
APP_JS = FRONTEND / "app.js"
SHELL_JS = FRONTEND / "shell.js"
FACES_JS = FRONTEND / "faces.js"
DATA_JS = FRONTEND / "data.js"
MANIFEST = REPO / "ethos-photos" / "manifest.json"


class TestPhotosAnalysisModule(unittest.TestCase):
    """analysis.js exists and owns the scan trigger + progress polling."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.analysis = ANALYSIS_JS.read_text(encoding="utf-8")
        cls.app = APP_JS.read_text(encoding="utf-8")
        cls.shell = SHELL_JS.read_text(encoding="utf-8")
        cls.faces = FACES_JS.read_text(encoding="utf-8")
        cls.data = DATA_JS.read_text(encoding="utf-8")

    def test_module_exists_and_posts_scan(self) -> None:
        self.assertTrue(ANALYSIS_JS.is_file(), "frontend/analysis.js must exist (#148)")
        self.assertIn("'/api/gallery/ml/scan'", self.analysis)
        self.assertIn("method: 'POST'", self.analysis)
        # The scan POST lives inside _psStartAnalysis — the user-initiated path.
        self.assertIn("async function _psStartAnalysis()", self.analysis)

    def test_status_polled_only_while_active(self) -> None:
        self.assertIn("'/api/gallery/ml/status'", self.analysis)
        # Polling starts/stops through the analysis lifecycle only …
        self.assertIn("function _mlStartPolling()", self.analysis)
        self.assertIn("function _mlStopPolling()", self.analysis)
        # … and stops when the pass is no longer running (completion guard).
        self.assertIn("_mlFinish()", self.analysis)
        # No polling bootstrap at module load: the poller is only ever started
        # from _psStartAnalysis / the 409 follow path.
        self.assertNotIn("_mlStartPolling();", self.analysis.split("async function _psStartAnalysis")[0])

    def test_engine_absent_and_busy_handled(self) -> None:
        self.assertIn("engine_unavailable", self.analysis)
        self.assertIn("scan_busy", self.analysis)
        # Readable engine-off message + Retry affordance (AC2).
        self.assertIn("ps-ml-retry", self.analysis)
        self.assertIn("Package Center", self.analysis)

    def test_completion_refreshes_faces_and_blurry(self) -> None:
        self.assertIn("H._loadFaces()", self.analysis)
        self.assertIn("H._reloadView()", self.analysis)

    def test_no_auto_start_anywhere(self) -> None:
        # AC1: nothing calls the scan trigger on open / view switch / rescan.
        for name, src in (("app.js", self.app), ("shell.js", self.shell),
                          ("grid.js", (FRONTEND / "grid.js").read_text(encoding="utf-8"))):
            self.assertNotIn("_psStartAnalysis()", src,
                             f"{name} must not invoke the analysis automatically (#148 AC1)")
        # The only _psStartAnalysis call sites are the data-action wiring …
        self.assertIn("'_psStartAnalysis'", self.app)
        # … and the empty-state/toolbar buttons (markup attributes, not calls).


class TestPhotosAnalyseWiring(unittest.TestCase):
    """Toolbar button, banner host, allowlist registration and empty states."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.app = APP_JS.read_text(encoding="utf-8")
        cls.shell = SHELL_JS.read_text(encoding="utf-8")
        cls.faces = FACES_JS.read_text(encoding="utf-8")
        cls.data = DATA_JS.read_text(encoding="utf-8")

    def test_toolbar_button_and_banner_host(self) -> None:
        self.assertIn('data-testid="ps-analyse-btn"', self.shell)
        self.assertIn('data-action="_psStartAnalysis"', self.shell)
        self.assertIn('id="ps-ml-progress"', self.shell)
        # The banner re-syncs after a shell repaint (the toolbar is re-rendered).
        self.assertIn("H._psMlResync()", self.shell)

    def test_action_registered_in_allowlist(self) -> None:
        # CSP-safe delegation: the action must join _PS_ACTIONS via the host.
        self.assertIn("'_psStartAnalysis'", self.app)
        self.assertRegex(
            self.app,
            r"'_psStartAnalysis'[\s\S]{0,300}?_PS_ACTIONS\[k\]\s*=\s*_host\[k\]",
            "_psStartAnalysis must be registered in the _PS_ACTIONS allowlist (#148)",
        )

    def test_module_loaded_and_state_reset(self) -> None:
        self.assertIn("_loadSubmodule('analysis.js')", self.app)
        self.assertIn("createAnalysisModule(_host)", self.app)
        # renderGallery() stops a previous window's polling and resets the state.
        self.assertIn("_mlStopPoll", self.app)
        self.assertIn("_mlRunning = false; _mlError = null; _mlStatus = null; _mlWorkSeen = false;", self.app)

    def test_faces_empty_state_distinguishes_analysed(self) -> None:
        self.assertIn("ps-faces-unanalysed", self.faces)
        self.assertIn("Library not analysed yet", self.faces)
        self.assertIn("No faces found", self.faces)
        # The empty-state CTA is CSP-safe (data-action, no inline handler).
        self.assertIn('data-action', self.faces)
        self.assertIn("ps-faces-analyse-btn", self.faces)
        self.assertNotIn("onclick=", self.faces)

    def test_blurry_empty_state_distinguishes_analysed(self) -> None:
        self.assertIn("Library not analysed yet", self.data)
        self.assertIn("Every photo is sharp enough", self.data)
        self.assertIn("ps-blurry-analyse-btn", self.data)
        # The distinction reads the one-shot status snapshot (triggers no scan).
        self.assertIn("_psMlEnsureStatus", self.data)


class TestPhotosAnalysisManifest(unittest.TestCase):
    """Version bump, changelog and the declared file list."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    def test_version_bumped_and_changelog(self) -> None:
        self.assertGreaterEqual(tuple(int(x) for x in self.manifest["version"].split(".")), (1, 5, 0))
        self.assertIn("Analyse", self.manifest.get("changelog", ""))

    def test_analysis_js_declared(self) -> None:
        paths = {f.get("path") if isinstance(f, dict) else f for f in self.manifest.get("files", [])}
        self.assertIn("frontend/analysis.js", paths)


if __name__ == "__main__":
    unittest.main()