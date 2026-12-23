"""yt-dlp pin consistency between Music Engine and Download Engine.

Regression guard for the 2026-12-23 incident (#134/#135): both packages pinned
yt-dlp 2026.10.26 while YouTube already required 2026.12.12 ("Sign in to
confirm you're not a bot"). They must always pin the SAME version and wheel
hash, and the wheel entry must match the requirement.
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINES = ("ethos-music-engine", "ethos-download-engine")
PIN_RE = re.compile(r"^yt-dlp==([0-9][0-9A-Za-z._-]*)$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")


def _load_python_meta(package: str) -> dict:
    manifest = json.loads((ROOT / package / "manifest.json").read_text(encoding="utf-8"))
    return manifest["python"]


def _ytdlp_pin(package: str) -> dict:
    meta = _load_python_meta(package)
    pins = [r for r in meta.get("requirements", []) if r.lower().startswith("yt-dlp==")]
    if len(pins) != 1:
        raise AssertionError(f"{package}: expected exactly one yt-dlp requirement, got {pins!r}")
    match = PIN_RE.match(pins[0])
    if not match:
        raise AssertionError(f"{package}: yt-dlp requirement must be an exact pin, got {pins[0]!r}")
    version = match.group(1)
    wheels = [w for w in meta.get("wheels", []) if str(w.get("filename", "")).lower().startswith("yt_dlp-")]
    if len(wheels) != 1:
        raise AssertionError(f"{package}: expected exactly one yt-dlp wheel, got {wheels!r}")
    return {"version": version, "wheel": wheels[0], "package": package}


class YtDlpVersionSyncTest(unittest.TestCase):
    def test_both_engines_pin_the_same_version_and_wheel(self) -> None:
        pins = {pkg: _ytdlp_pin(pkg) for pkg in ENGINES}
        first = pins[ENGINES[0]]
        for pkg in ENGINES[1:]:
            self.assertEqual(
                pins[pkg]["version"],
                first["version"],
                f"{pkg} and {ENGINES[0]} pin different yt-dlp versions",
            )
            self.assertEqual(
                pins[pkg]["wheel"],
                first["wheel"],
                f"{pkg} and {ENGINES[0]} ship different yt-dlp wheel URL/sha256",
            )

    def test_ejs_solver_is_pinned_in_both_engines(self) -> None:
        pins = {}
        for pkg in ENGINES:
            meta = _load_python_meta(pkg)
            reqs = [r for r in meta.get("requirements", []) if r.lower().startswith("yt-dlp-ejs==")]
            self.assertEqual(len(reqs), 1, f"{pkg}: expected one yt-dlp-ejs pin, got {reqs!r}")
            version = reqs[0].split("==", 1)[1]
            wheels = [
                w for w in meta.get("wheels", [])
                if str(w.get("filename", "")).lower().startswith("yt_dlp_ejs-")
            ]
            self.assertEqual(len(wheels), 1, f"{pkg}: expected one yt-dlp-ejs wheel, got {wheels!r}")
            wheel = wheels[0]
            self.assertEqual(wheel.get("filename"), f"yt_dlp_ejs-{version}-py3-none-any.whl")
            self.assertEqual(wheel.get("arch"), "any")
            self.assertRegex(str(wheel.get("sha256", "")), SHA_RE)
            pins[pkg] = (version, wheel)
        self.assertEqual(pins[ENGINES[0]], pins[ENGINES[1]])

    def test_wheel_entry_matches_the_pinned_version(self) -> None:
        for pkg in ENGINES:
            pin = _ytdlp_pin(pkg)
            version, wheel = pin["version"], pin["wheel"]
            filename = f"yt_dlp-{version}-py3-none-any.whl"
            self.assertEqual(wheel.get("filename"), filename, f"{pkg}: unexpected wheel filename")
            self.assertEqual(wheel.get("arch"), "any", f"{pkg}: yt-dlp wheel must be arch=any")
            self.assertRegex(str(wheel.get("sha256", "")), SHA_RE, f"{pkg}: sha256 must be 64 lowercase hex")
            url = str(wheel.get("url", ""))
            self.assertTrue(url.startswith("https://"), f"{pkg}: wheel URL must be HTTPS")
            self.assertTrue(url.endswith("/" + filename), f"{pkg}: wheel URL must end with {filename}")


if __name__ == "__main__":
    unittest.main()
