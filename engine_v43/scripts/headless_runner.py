#!/usr/bin/env python3
"""
AvEsLuTion Chibi Studio v4.3.4 — Headless Closed-Loop Episode Orchestrator (G-02 & G-07)

Runs deterministic validation, real alpha QA (alpha_auditor.py), VO stitching +
acoustic-phonetic caption alignment (caption_aligner.py), verbatim caption word &
overlap QA, output/captions.srt generation, storyboard schema adaptation, audio
mixing + real ffmpeg ebur128 LUFS measurement, 1080p rendering, 9:16 Short export,
duration-aware <6.0 MB Drive preview generation, optional <5 MB Drive chunking +
reassembler, and writes output/RENDER_RECEIPT.json.
"""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from check_env import verify_integrity  # noqa: E402
from schema_adapter import (  # noqa: E402
    adapt_storyboard_for_engine,
    emit_cardinality_log,
    log_script_provenance,
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run_step(cmd: List[str], cwd: Path, label: str) -> None:
    env = dict(os.environ)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    sys.stderr.write(f"[STEP:{label}] {' '.join(cmd)}\n")
    res = subprocess.run(cmd, cwd=str(cwd), env=env)
    if res.returncode != 0:
        raise RuntimeError(f"Step '{label}' failed with exit code {res.returncode}")


def _normalize_words(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+(?:'[a-z0-9]+)?", (text or "").lower())


def audit_captions_verbatim(
    storyboard: Dict[str, Any],
    vo_manifest: Optional[Dict[str, Any]] = None,
    aligned_payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compute real caption overlap count and real verbatim missing-word count."""
    captions = storyboard.get("captions")
    if not isinstance(captions, list):
        captions = []

    sorted_caps = sorted(
        (c for c in captions if isinstance(c, dict)),
        key=lambda c: float(c.get("start", 0.0) or 0.0),
    )

    overlaps = 0
    prev_end = -1.0
    caption_words: List[str] = []
    for cap in sorted_caps:
        start = float(cap.get("start", 0.0) or 0.0)
        end = float(cap.get("end", start) or start)
        if prev_end >= 0.0 and start < prev_end - 0.002:
            overlaps += 1
        prev_end = max(prev_end, end)
        text = str(cap.get("text") or "")
        if not text and isinstance(cap.get("words"), list):
            text = " ".join(
                str(w.get("w") or w.get("word") or "")
                for w in cap["words"]
                if isinstance(w, dict)
            )
        caption_words.extend(_normalize_words(text))

    spoken_words_list: List[str] = []
    if isinstance(vo_manifest, dict) and isinstance(vo_manifest.get("segments"), list):
        for seg in vo_manifest["segments"]:
            if isinstance(seg, dict) and isinstance(seg.get("text"), str):
                spoken_words_list.extend(_normalize_words(seg["text"]))

    if isinstance(aligned_payload, dict) and isinstance(aligned_payload.get("audit"), dict):
        aud = aligned_payload["audit"]
        aud_missing = int(aud.get("missing_words", 0) or 0)
        aud_overlaps = int(aud.get("overlaps", 0) or 0)
        spoken_count = int(aud.get("spoken_words", len(spoken_words_list)) or 0)
        aligned_count = int(aud.get("aligned_words", len(caption_words)) or 0)
        total_overlaps = max(overlaps, aud_overlaps)
        return {
            "chunks": len(sorted_caps),
            "spoken_words": spoken_count,
            "aligned_words": aligned_count,
            "missing_words": max(0, aud_missing),
            "overlaps": total_overlaps,
            "passed": aud_missing == 0 and total_overlaps == 0,
            "source": "caption_aligner",
        }

    missing_words = 0
    if spoken_words_list:
        expected_counts = Counter(spoken_words_list)
        actual_counts = Counter(caption_words)
        missing_words = sum((expected_counts - actual_counts).values())

    return {
        "chunks": len(sorted_caps),
        "spoken_words": len(spoken_words_list) if spoken_words_list else len(caption_words),
        "aligned_words": len(caption_words),
        "missing_words": int(missing_words),
        "overlaps": overlaps,
        "passed": missing_words == 0 and overlaps == 0,
        "source": "vo_manifest_diff" if spoken_words_list else "storyboard_captions",
    }


def format_srt_timestamp(sec: float) -> str:
    total_ms = max(0, int(round(float(sec or 0.0) * 1000.0)))
    hours = total_ms // 3_600_000
    minutes = (total_ms % 3_600_000) // 60_000
    seconds = (total_ms % 60_000) // 1_000
    ms = total_ms % 1_000
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{ms:03d}"


def write_captions_srt(captions: Any, srt_path: Path) -> Optional[Path]:
    """Write standard .srt subtitle file from staged storyboard captions."""
    if not isinstance(captions, list) or len(captions) == 0:
        return None
    sorted_caps = sorted(
        (c for c in captions if isinstance(c, dict)),
        key=lambda c: float(c.get("start", 0.0) or 0.0),
    )
    blocks: List[str] = []
    cue_idx = 1
    for cap in sorted_caps:
        text = str(cap.get("text") or "").strip()
        if not text and isinstance(cap.get("words"), list):
            text = " ".join(
                str(w.get("w") or w.get("word") or "").strip()
                for w in cap["words"]
                if isinstance(w, dict)
            ).strip()
        if not text:
            continue
        start = max(0.0, float(cap.get("start", 0.0) or 0.0))
        end = max(start + 0.08, float(cap.get("end", start + 0.5) or (start + 0.5)))
        blocks.append(f"{cue_idx}\n{format_srt_timestamp(start)} --> {format_srt_timestamp(end)}\n{text}")
        cue_idx += 1

    if not blocks:
        return None
    srt_path.parent.mkdir(parents=True, exist_ok=True)
    srt_path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    return srt_path


def measure_audio_lufs(audio_path: Path) -> Optional[float]:
    """Measure integrated loudness (LUFS) via ffmpeg -af ebur128."""
    if not audio_path.is_file() or not shutil.which("ffmpeg"):
        return None
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostats",
        "-i",
        str(audio_path),
        "-af",
        "ebur128",
        "-f",
        "null",
        "-",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    stderr = res.stderr or ""
    summary_idx = stderr.rfind("Summary:")
    search_text = stderr[summary_idx:] if summary_idx != -1 else stderr
    matches = re.findall(r"\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS\b", search_text)
    if not matches:
        return None
    try:
        return round(float(matches[-1]), 2)
    except ValueError:
        return None


def run_alpha_audit_gate(
    sprites_dir: Path,
    out_sheet_path: Path,
    cwd: Path,
) -> Dict[str, Any]:
    """Run alpha_auditor.py against episode sprites/ and parse its real pass/fail JSON."""
    pngs = sorted(sprites_dir.glob("*.png")) if sprites_dir.is_dir() else []
    if not pngs:
        return {
            "ran": False,
            "passed": True,
            "total": 0,
            "passedCount": 0,
            "failed": [],
            "note": "no_sprite_pngs",
        }

    auditor_py = SCRIPTS_DIR / "alpha_auditor.py"
    if not auditor_py.is_file():
        return {
            "ran": False,
            "passed": False,
            "total": len(pngs),
            "passedCount": 0,
            "failed": [{"error": "alpha_auditor.py not found"}],
        }

    env = dict(os.environ)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    cmd = [
        sys.executable,
        str(auditor_py),
        "--sprites-dir",
        str(sprites_dir),
        "--out-sheet",
        str(out_sheet_path),
    ]
    sys.stderr.write(f"[STEP:alpha_auditor] {' '.join(cmd)}\n")
    res = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True, text=True)
    if res.stderr:
        sys.stderr.write(res.stderr)

    parsed: Optional[Dict[str, Any]] = None
    stdout = res.stdout or ""
    brace_idx = stdout.find("{")
    if brace_idx != -1:
        try:
            parsed = json.loads(stdout[brace_idx:])
        except json.JSONDecodeError:
            parsed = None

    if parsed is not None:
        failed_items = parsed.get("failed") if isinstance(parsed.get("failed"), list) else []
        passed_flag = res.returncode == 0 and len(failed_items) == 0
        return {
            "ran": True,
            "passed": passed_flag,
            "total": int(parsed.get("total", len(pngs)) or len(pngs)),
            "passedCount": int(parsed.get("passed", 0) or 0),
            "failed": failed_items,
            "sheetPath": str(out_sheet_path) if out_sheet_path.is_file() else None,
        }

    return {
        "ran": True,
        "passed": False,
        "total": len(pngs),
        "passedCount": 0,
        "failed": [{"error": f"alpha_auditor exited {res.returncode}: {(res.stderr or stdout).strip()[:240]}"}],
    }


def chunk_large_file_for_drive(
    file_path: Path,
    chunk_mb: float,
    slug: str,
) -> Dict[str, Any]:
    """Split >30 MB binary into <5 MB .part_NNN chunks + hardened reassemble_<slug>.py."""
    chunk_bytes = max(1024 * 1024, int(chunk_mb * 1024 * 1024))
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]", "_", slug) or "episode"
    original_sha = sha256_file(file_path)
    parts: List[Dict[str, Any]] = []

    with file_path.open("rb") as src:
        idx = 1
        while True:
            buf = src.read(chunk_bytes)
            if not buf:
                break
            part_name = f"{file_path.name}.part_{idx:03d}"
            part_path = file_path.parent / part_name
            part_path.write_bytes(buf)
            parts.append({
                "file": part_name,
                "bytes": len(buf),
                "sha256": hashlib.sha256(buf).hexdigest(),
            })
            idx += 1

    reassembler_name = f"reassemble_{safe_slug}.py"
    reassembler_path = file_path.parent / reassembler_name
    reassembler_code = f'''#!/usr/bin/env python3
"""Hardened SHA-256 verified Drive chunk reassembler for {file_path.name}."""
import hashlib
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
TARGET_NAME = {file_path.name!r}
EXPECTED_SHA256 = {original_sha!r}
PARTS = {[p["file"] for p in parts]!r}


def main() -> int:
    out_path = BASE_DIR / TARGET_NAME
    h = hashlib.sha256()
    with out_path.open("wb") as out:
        for name in PARTS:
            part_path = BASE_DIR / name
            data = part_path.read_bytes()
            h.update(data)
            out.write(data)
    actual = h.hexdigest()
    if actual != EXPECTED_SHA256:
        raise SystemExit(f"SHA-256 mismatch: expected {{EXPECTED_SHA256}}, got {{actual}}")
    print(f"Reassembled {{out_path.name}} cleanly (sha256={{actual}})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
'''
    reassembler_path.write_text(reassembler_code, encoding="utf-8")
    return {
        "chunked": True,
        "chunkSizeMb": chunk_mb,
        "parts": parts,
        "reassembler": reassembler_name,
        "originalSha256": original_sha,
    }


def load_episode_assets(
    episode_dir: Path,
    manifest: Dict[str, Any],
) -> tuple[Dict[str, str], Dict[str, str]]:
    sprites: Dict[str, str] = {}
    sets: Dict[str, str] = {}

    sprites_dir = episode_dir / "sprites"
    if sprites_dir.is_dir():
        for p in sorted(sprites_dir.iterdir()):
            if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
                sprites[p.stem] = str(p.resolve())

    sets_dir = episode_dir / "sets"
    if sets_dir.is_dir():
        for p in sorted(sets_dir.iterdir()):
            if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
                sets[p.stem] = str(p.resolve())

    # Allow explicit manifest overrides confined to episode_dir
    for key, entry in (manifest.get("sprites") or {}).items():
        if isinstance(entry, dict) and isinstance(entry.get("path"), str):
            cand = (episode_dir / entry["path"]).resolve()
            try:
                cand.relative_to(episode_dir.resolve())
                if cand.is_file():
                    sprites[key] = str(cand)
            except ValueError:
                pass

    for key, entry in (manifest.get("sets") or {}).items():
        if isinstance(entry, dict) and isinstance(entry.get("path"), str):
            cand = (episode_dir / entry["path"]).resolve()
            try:
                cand.relative_to(episode_dir.resolve())
                if cand.is_file():
                    sets[key] = str(cand)
            except ValueError:
                pass

    return sprites, sets


def extract_sprite_natural_facings(manifest: Dict[str, Any]) -> Dict[str, int]:
    """Read optional naturalFacing (1 or -1) per sprite from episode.manifest.json."""
    facings: Dict[str, int] = {}
    for key, entry in (manifest.get("sprites") or {}).items():
        if isinstance(entry, dict):
            val = entry.get("naturalFacing")
            if val in (-1, 1) and not isinstance(val, bool):
                facings[str(key)] = int(val)
    return facings


def build_drive_preview_ffmpeg_cmd(
    master_mp4: Path,
    preview_mp4: Path,
    duration_sec: float,
    aggressive: bool = False,
) -> List[str]:
    """
    Build a duration-aware ffmpeg command that keeps Drive previews strictly
    under 6.0 MB (even for 3-minute+ episodes) to avoid single-call 10 MB
    base64 upload payload limits.
    """
    if aggressive:
        vf_scale, crf, audio_bitrate = "scale=480:-2", "36", "48k"
    elif duration_sec > 90.0:
        vf_scale, crf, audio_bitrate = "scale=640:-2", "33", "64k"
    else:
        vf_scale, crf, audio_bitrate = "scale=960:-2", "28", "96k"

    return [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(master_mp4),
        "-vf",
        vf_scale,
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        crf,
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        audio_bitrate,
        "-movflags",
        "+faststart",
        str(preview_mp4),
    ]


def main(argv: Optional[List[str]] = None) -> int:
    log_script_provenance(__file__)

    parser = argparse.ArgumentParser(description="AvEsLuTion v4.3.4 Headless Closed-Loop Episode Runner")
    parser.add_argument("--episode-dir", required=True, help="Path to episodes/<slug> directory")
    parser.add_argument("--assets-dir", default="", help="Path to shared_assets directory")
    parser.add_argument("--workers", type=int, default=2, help="Parallel render workers (default: 2)")
    parser.add_argument("--export-short", action="store_true", help="Export 9:16 vertical short MP4")
    parser.add_argument("--max-short-dur", type=float, default=59.5, help="Max 9:16 Short duration in seconds")
    parser.add_argument("--short-crf", type=int, default=22, help="CRF quality for 9:16 Short")
    parser.add_argument("--make-drive-preview", action="store_true", help="Generate <6.4 MB Drive preview MP4")
    parser.add_argument(
        "--chunk-for-drive-mb",
        type=float,
        default=0.0,
        help="Optional chunk size in MB (e.g. 4.8) to split >30 MB masters for Drive",
    )
    parser.add_argument(
        "--skip-alpha-audit",
        action="store_true",
        help="Bypass the alpha_auditor.py fail gate when sprite PNGs are present",
    )
    parser.add_argument("--validate-only", action="store_true", help="Validate episode & stage storyboard without rendering")
    args = parser.parse_args(argv)

    root_dir = SCRIPTS_DIR.parents[1]
    engine_dir = SCRIPTS_DIR.parent
    episode_dir = Path(args.episode_dir).resolve()
    assets_dir = Path(args.assets_dir).resolve() if args.assets_dir else (root_dir / "shared_assets").resolve()
    work_dir = episode_dir / "work"
    out_dir = episode_dir / "output"
    work_dir.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    manifest_path = episode_dir / "episode.manifest.json"
    manifest: Dict[str, Any] = {}
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    files_cfg = manifest.get("files") if isinstance(manifest.get("files"), dict) else {}
    sb_rel = str(files_cfg.get("storyboard") or "storyboard.json")
    sb_path = (episode_dir / sb_rel).resolve()
    if not sb_path.is_file():
        sys.stderr.write(f"[ERROR] Storyboard not found: {sb_path}\n")
        return 1

    storyboard = json.loads(sb_path.read_text(encoding="utf-8"))
    slug = str(manifest.get("slug") or storyboard.get("meta", {}).get("slug") or episode_dir.name)
    safe_slug = re.sub(r"[^a-zA-Z0-9._-]", "_", slug) or "episode"

    vo_manifest_path = episode_dir / str(files_cfg.get("voManifest") or "vo_manifest.json")
    vo_manifest: Optional[Dict[str, Any]] = None
    if vo_manifest_path.is_file():
        try:
            vo_manifest = json.loads(vo_manifest_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            vo_manifest = None

    sprites, sets = load_episode_assets(episode_dir, manifest)
    sprite_facings = extract_sprite_natural_facings(manifest)
    staged_sb, stats = adapt_storyboard_for_engine(
        storyboard=storyboard,
        written_sprites=sprites,
        written_sets=sets,
        root_dir=root_dir,
        assets_dir=assets_dir,
        sprite_natural_facings=sprite_facings or None,
    )
    emit_cardinality_log("headless_runner", stats)

    staged_path = work_dir / "staged_storyboard.json"
    staged_path.write_text(json.dumps(staged_sb, indent=2, ensure_ascii=False), encoding="utf-8")

    # Pre-render caption & integrity audit
    caption_qa = audit_captions_verbatim(staged_sb, vo_manifest=vo_manifest)
    integrity = verify_integrity(engine_dir)
    sprites_dir = episode_dir / "sprites"
    alpha_sheet_path = out_dir / "alpha_audit_sheet.png"

    if args.validate_only:
        srt_written = write_captions_srt(staged_sb.get("captions"), out_dir / "captions.srt")
        alpha_result: Optional[Dict[str, Any]] = None
        if not args.skip_alpha_audit and sprites_dir.is_dir() and any(sprites_dir.glob("*.png")):
            if importlib.util.find_spec("cv2") is not None and importlib.util.find_spec("numpy") is not None:
                alpha_result = run_alpha_audit_gate(sprites_dir, alpha_sheet_path, episode_dir)
            else:
                alpha_result = {
                    "ran": False,
                    "passed": None,
                    "note": "cv2_not_installed_in_validate_only",
                }
        elif args.skip_alpha_audit:
            alpha_result = {"ran": False, "passed": None, "skipped": True}
        else:
            alpha_result = {"ran": False, "passed": True, "total": 0, "passedCount": 0, "failed": []}

        sys.stderr.write(
            f"[QA] captions_chunks={caption_qa['chunks']} missing_words={caption_qa['missing_words']} "
            f"overlaps={caption_qa['overlaps']} alpha_pass={alpha_result['passed']} integrity_ok={integrity['ok']}\n"
        )

        alpha_ok = True if (args.skip_alpha_audit or alpha_result["passed"] is not False) else False
        passed = bool(caption_qa["passed"] and alpha_ok)
        srt_artifact = (
            {
                "file": srt_written.name,
                "sizeMb": round(srt_written.stat().st_size / (1024 * 1024), 4),
                "sha256": sha256_file(srt_written),
            }
            if srt_written is not None and srt_written.is_file()
            else None
        )
        alpha_sheet_artifact = (
            {
                "file": alpha_sheet_path.name,
                "sizeMb": round(alpha_sheet_path.stat().st_size / (1024 * 1024), 4),
                "sha256": sha256_file(alpha_sheet_path),
            }
            if alpha_sheet_path.is_file()
            else None
        )
        receipt = {
            "slug": safe_slug,
            "mode": "validate-only",
            "status": "passed" if passed else "failed",
            "validatedAt": datetime.now(timezone.utc).isoformat(),
            "engineVersion": "v4.3",
            "durationSec": float(staged_sb.get("meta", {}).get("duration", 0) or 0),
            "fps": int(staged_sb.get("meta", {}).get("fps", 30) or 30),
            "stagedStoryboard": str(staged_path),
            "captionsSrt": str(srt_written) if srt_written else None,
            "spritesLoaded": len(sprites),
            "setsLoaded": len(sets),
            "cardinality": stats,
            "qa": {
                "alphaAuditPass": alpha_result["passed"],
                "alphaAudit": alpha_result,
                "missingCaptionWords": caption_qa["missing_words"],
                "captionOverlaps": caption_qa["overlaps"],
                "integritySha256Pass": bool(integrity["ok"]),
            },
            "artifacts": {
                "alphaAuditSheet": alpha_sheet_artifact,
                "captionsSrt": srt_artifact,
            },
        }
        print(json.dumps(receipt, indent=2))
        return 0 if passed else 1

    # Gate A: Real Visual Alpha Audit (before rendering)
    alpha_audit_result: Dict[str, Any]
    if args.skip_alpha_audit:
        alpha_audit_result = {
            "ran": False,
            "passed": None,
            "skipped": True,
            "total": len(list(sprites_dir.glob("*.png"))) if sprites_dir.is_dir() else 0,
            "passedCount": 0,
            "failed": [],
        }
    else:
        alpha_audit_result = run_alpha_audit_gate(sprites_dir, alpha_sheet_path, episode_dir)
        if not alpha_audit_result["passed"]:
            sys.stderr.write(
                f"[QA FAIL] Alpha audit failed ({len(alpha_audit_result.get('failed', []))} sprite(s) failed). "
                "Inspect output/alpha_audit_sheet.png or pass --skip-alpha-audit to override.\n"
            )
            return 1

    # Stage 1: Resolve or stitch master VO
    master_vo_path = work_dir / "master_vo.wav"
    exact_timeline_path = work_dir / "exact_timeline.json"
    manifest_vo_rel = str(files_cfg.get("masterVo") or "vo/master_vo.wav")
    candidate_vo_paths = [
        episode_dir / manifest_vo_rel,
        episode_dir / "vo" / "master_voiceover.wav",
        episode_dir / "vo" / "master_vo.wav",
    ]
    for cand in candidate_vo_paths:
        if cand.is_file():
            shutil.copy2(cand, master_vo_path)
            break

    if not master_vo_path.is_file() and vo_manifest_path.is_file():
        vo_stitcher = SCRIPTS_DIR / "vo_stitcher.py"
        if vo_stitcher.is_file():
            run_step(
                [
                    sys.executable,
                    str(vo_stitcher),
                    "--manifest",
                    str(vo_manifest_path),
                    "--work",
                    str(work_dir),
                    "--out-wav",
                    str(master_vo_path),
                    "--out-timeline",
                    str(exact_timeline_path),
                ],
                episode_dir,
                "vo_stitcher",
            )

    # Gate B: Real Acoustic-Phonetic Caption Alignment after vo_stitcher.py
    aligned_payload: Optional[Dict[str, Any]] = None
    if exact_timeline_path.is_file():
        caption_aligner = SCRIPTS_DIR / "caption_aligner.py"
        aligned_captions_path = work_dir / "aligned_captions.json"
        if caption_aligner.is_file():
            run_step(
                [
                    sys.executable,
                    str(caption_aligner),
                    "--timeline",
                    str(exact_timeline_path),
                    "--out",
                    str(aligned_captions_path),
                    "--max-words",
                    "6",
                    "--max-chars",
                    "42",
                ],
                episode_dir,
                "caption_aligner",
            )
            if aligned_captions_path.is_file():
                aligned_payload = json.loads(aligned_captions_path.read_text(encoding="utf-8"))
                aligned_caps = aligned_payload.get("captions")
                if isinstance(aligned_caps, list):
                    staged_sb["captions"] = aligned_caps
                    staged_path.write_text(
                        json.dumps(staged_sb, indent=2, ensure_ascii=False),
                        encoding="utf-8",
                    )

    caption_qa = audit_captions_verbatim(
        staged_sb,
        vo_manifest=vo_manifest,
        aligned_payload=aligned_payload,
    )
    sys.stderr.write(
        f"[QA] captions_chunks={caption_qa['chunks']} spoken_words={caption_qa['spoken_words']} "
        f"aligned_words={caption_qa['aligned_words']} missing_words={caption_qa['missing_words']} "
        f"overlaps={caption_qa['overlaps']} alpha_pass={alpha_audit_result['passed']} integrity_ok={integrity['ok']}\n"
    )
    if caption_qa["missing_words"] > 0 or caption_qa["overlaps"] > 0:
        sys.stderr.write(
            f"[QA FAIL] Verbatim caption gate failed: missingCaptionWords={caption_qa['missing_words']}, "
            f"captionOverlaps={caption_qa['overlaps']}.\n"
        )
        return 1

    # Always emit output/captions.srt from finalized staged_storyboard captions
    captions_srt_path = write_captions_srt(staged_sb.get("captions"), out_dir / "captions.srt")

    if not master_vo_path.is_file() and shutil.which("ffmpeg"):
        dur = max(5.0, min(900.0, float(staged_sb.get("meta", {}).get("duration", 60.0) or 60.0)))
        run_step(
            [
                "ffmpeg",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=44100:cl=mono",
                "-t",
                str(dur),
                str(master_vo_path),
            ],
            episode_dir,
            "silent_vo_fallback",
        )

    # Stage 2: Audio Engine (6:1 sidechain ducking, -14 LUFS target) + real LUFS measurement
    final_mix_path = work_dir / "final_mix.wav"
    envelope_path = work_dir / "vo_envelope.npy"
    run_step(
        [
            sys.executable,
            str(SCRIPTS_DIR / "audio_engine.py"),
            "--storyboard",
            str(staged_path),
            "--vo",
            str(master_vo_path),
            "--work",
            str(work_dir),
            "--out",
            str(final_mix_path),
        ],
        episode_dir,
        "audio_engine",
    )
    measured_lufs = measure_audio_lufs(final_mix_path)
    sys.stderr.write(f"[QA] measured_audio_lufs={measured_lufs}\n")

    # Stage 3: Main 1080p Render (--out must always be a directory)
    workers = max(1, min(4, int(args.workers or 2)))
    run_step(
        [
            sys.executable,
            str(SCRIPTS_DIR / "engine.py"),
            "--storyboard",
            str(staged_path),
            "--audio",
            str(final_mix_path),
            "--envelope",
            str(envelope_path),
            "--work",
            str(work_dir),
            "--out",
            str(out_dir),
            "--workers",
            str(workers),
        ],
        episode_dir,
        "engine_render",
    )

    work_contact = work_dir / f"{safe_slug}_contact_sheet.png"
    if work_contact.is_file():
        shutil.copy2(work_contact, out_dir / work_contact.name)

    mp4_candidates = sorted(
        p for p in out_dir.iterdir()
        if p.is_file() and p.suffix.lower() == ".mp4" and "9x16" not in p.name and "_preview" not in p.name
    )
    master_mp4 = mp4_candidates[0] if mp4_candidates else None

    short_mp4: Optional[Path] = None
    if args.export_short and master_mp4 is not None:
        short_mp4 = out_dir / master_mp4.name.replace(".mp4", "_9x16.mp4")
        run_step(
            [
                sys.executable,
                str(SCRIPTS_DIR / "shorts_export.py"),
                "--input",
                str(master_mp4),
                "--output",
                str(short_mp4),
                "--max-dur",
                str(args.max_short_dur),
                "--crf",
                str(args.short_crf),
            ],
            episode_dir,
            "shorts_export",
        )

    duration_sec = float(staged_sb.get("meta", {}).get("duration", 0.0) or 0.0)
    fps = int(staged_sb.get("meta", {}).get("fps", 30) or 30)

    preview_mp4: Optional[Path] = None
    if args.make_drive_preview and master_mp4 is not None and shutil.which("ffmpeg"):
        preview_mp4 = out_dir / master_mp4.name.replace(".mp4", "_preview.mp4")
        run_step(
            build_drive_preview_ffmpeg_cmd(master_mp4, preview_mp4, duration_sec, aggressive=False),
            episode_dir,
            "drive_preview",
        )
        max_preview_bytes = int(6.0 * 1024 * 1024)
        if preview_mp4.is_file() and preview_mp4.stat().st_size > max_preview_bytes:
            sys.stderr.write(
                f"[WARN] Drive preview exceeded 6.0 MB ({preview_mp4.stat().st_size / (1024 * 1024):.2f} MB); "
                "re-encoding with compact fallback preset.\n"
            )
            run_step(
                build_drive_preview_ffmpeg_cmd(master_mp4, preview_mp4, duration_sec, aggressive=True),
                episode_dir,
                "drive_preview_compact",
            )

    chunk_info: Optional[Dict[str, Any]] = None
    if args.chunk_for_drive_mb > 0 and master_mp4 is not None:
        size_mb = master_mp4.stat().st_size / (1024 * 1024)
        if size_mb > 30.0:
            chunk_info = chunk_large_file_for_drive(master_mp4, args.chunk_for_drive_mb, safe_slug)

    def artifact_entry(p: Optional[Path]) -> Optional[Dict[str, Any]]:
        if p is None or not p.is_file():
            return None
        return {
            "file": p.name,
            "sizeMb": round(p.stat().st_size / (1024 * 1024), 2),
            "sha256": sha256_file(p),
        }

    receipt = {
        "slug": safe_slug,
        "renderedAt": datetime.now(timezone.utc).isoformat(),
        "engineVersion": "v4.3",
        "durationSec": duration_sec,
        "fps": fps,
        "totalFrames": max(1, round(duration_sec * fps)),
        "audioLufs": measured_lufs,
        "qa": {
            "alphaAuditPass": alpha_audit_result["passed"],
            "alphaAudit": {
                "ran": alpha_audit_result.get("ran", False),
                "skipped": alpha_audit_result.get("skipped", False),
                "total": alpha_audit_result.get("total", 0),
                "passed": alpha_audit_result.get("passedCount", 0),
                "failedCount": len(alpha_audit_result.get("failed", [])),
            },
            "missingCaptionWords": caption_qa["missing_words"],
            "captionOverlaps": caption_qa["overlaps"],
            "integritySha256Pass": bool(integrity["ok"]),
        },
        "artifacts": {
            "master1080p": artifact_entry(master_mp4),
            "short9x16": artifact_entry(short_mp4),
            "drivePreview": artifact_entry(preview_mp4),
            "contactSheet": artifact_entry(out_dir / f"{safe_slug}_contact_sheet.png"),
            "alphaAuditSheet": artifact_entry(alpha_sheet_path),
            "captionsSrt": artifact_entry(captions_srt_path),
        },
        "driveChunking": chunk_info,
    }
    receipt_path = out_dir / "RENDER_RECEIPT.json"
    receipt_path.write_text(json.dumps(receipt, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(receipt, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
