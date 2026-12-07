#!/usr/bin/env python3
"""
AvEsLuTion Chibi Studio v4.3 — Runtime & Vault Environment Verifier (G-06)

Checks Python version, required rendering packages, FFmpeg binary, offline
fonts directory, and engine_v43/INTEGRITY_SHA256.txt checksums before rendering.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib
import json
import shutil
import sys
from pathlib import Path
from typing import Dict, List, Tuple

REQUIRED_MODULES: List[Tuple[str, str]] = [
    ("cairo", "pycairo"),
    ("cv2", "opencv-python-headless"),
    ("numpy", "numpy"),
    ("scipy", "scipy"),
    ("pyphen", "pyphen"),
    ("PIL", "Pillow"),
]


def verify_integrity(engine_dir: Path) -> Dict[str, object]:
    manifest = engine_dir / "INTEGRITY_SHA256.txt"
    if not manifest.is_file():
        return {"ok": False, "checked": 0, "mismatches": ["INTEGRITY_SHA256.txt missing"]}

    checked = 0
    mismatches: List[str] = []
    for raw_line in manifest.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split(None, 1)
        if len(parts) != 2:
            continue
        expected_hash, rel_path = parts[0].strip(), parts[1].strip()
        target = (engine_dir / rel_path).resolve()
        try:
            target.relative_to(engine_dir.resolve())
        except ValueError:
            mismatches.append(f"out-of-vault:{rel_path}")
            continue
        if not target.is_file():
            mismatches.append(f"missing:{rel_path}")
            continue
        actual_hash = hashlib.sha256(target.read_bytes()).hexdigest()
        checked += 1
        if actual_hash != expected_hash:
            mismatches.append(f"mismatch:{rel_path}")

    return {"ok": len(mismatches) == 0 and checked > 0, "checked": checked, "mismatches": mismatches}


def inspect_environment(root_dir: Path) -> Dict[str, object]:
    engine_dir = (root_dir / "engine_v43").resolve()
    fonts_dir = (root_dir / "shared_assets" / "fonts").resolve()

    installed_mods: List[str] = []
    missing_mods: List[str] = []
    for mod_name, pkg_name in REQUIRED_MODULES:
        try:
            importlib.import_module(mod_name)
            installed_mods.append(pkg_name)
        except Exception:
            missing_mods.append(pkg_name)

    ffmpeg_path = shutil.which("ffmpeg")
    font_files = (
        sorted(p.name for p in fonts_dir.iterdir() if p.is_file() and p.suffix.lower() in {".ttf", ".otf"})
        if fonts_dir.is_dir()
        else []
    )
    integrity = verify_integrity(engine_dir)

    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    py_ok = sys.version_info >= (3, 10)

    return {
        "ok": py_ok and bool(ffmpeg_path) and bool(integrity["ok"]),
        "renderReady": py_ok and bool(ffmpeg_path) and len(missing_mods) == 0 and bool(integrity["ok"]),
        "pythonVersion": py_ver,
        "pythonSupported": py_ok,
        "ffmpegReady": bool(ffmpeg_path),
        "ffmpegPath": ffmpeg_path,
        "installedPackages": installed_mods,
        "missingPackages": missing_mods,
        "fontsDirExists": fonts_dir.is_dir(),
        "bundledFonts": font_files,
        "integrity": integrity,
    }


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check AvEsLuTion v4.3 Python/FFmpeg/Vault environment.")
    parser.add_argument("--root-dir", default=str(Path(__file__).resolve().parents[2]))
    parser.add_argument("--json", action="store_true", help="Print JSON output only")
    parser.add_argument("--strict", action="store_true", help="Exit non-zero if optional pip packages are missing")
    args = parser.parse_args(argv)

    report = inspect_environment(Path(args.root_dir))
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"Python: {report['pythonVersion']} (ok={report['pythonSupported']})")
        print(f"FFmpeg: {report['ffmpegPath'] or 'NOT FOUND'}")
        print(f"Packages installed: {len(report['installedPackages'])}/{len(REQUIRED_MODULES)}")
        if report["missingPackages"]:
            print(f"Missing packages: {', '.join(report['missingPackages'])}")
            print("Install with: pip install -r engine_v43/requirements.txt")
        print(f"Bundled fonts: {len(report['bundledFonts'])} ({', '.join(report['bundledFonts']) or 'none yet'})")
        integrity = report["integrity"]
        print(f"Vault integrity: ok={integrity['ok']} checked={integrity['checked']} mismatches={len(integrity['mismatches'])}")

    if args.strict:
        return 0 if report["renderReady"] else 1
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
