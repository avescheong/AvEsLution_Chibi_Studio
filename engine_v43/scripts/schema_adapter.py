#!/usr/bin/env python3
"""
AvEsLuTion Chibi Studio v4.3 — Headless Storyboard Schema Adapter (G-02)

Provides 1-to-1 schema parity with TypeScript stageStoryboardForEngine() so
headless Python runs of engine.py preserve music moods, SFX cues, actor
motions/facings/emotes, foreground parallax, transitions, and confined
/assets/... graphic overlays.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

MOOD_MAP: Dict[str, str] = {
    "epic_battle": "epic_battle",
    "playful_origin": "playful_baby",
    "suspense_dark": "tense_pulse",
    "triumphant_finale": "warm_sunrise",
}

SFX_MAP: Dict[str, str] = {
    "clang": "clang",
    "boom": "impact_boom",
    "whoosh": "whoosh",
    "pop": "pop",
    "boing": "pop",
    "chime": "ding",
    "record_scratch": "record_scratch",
    "gasp": "pop",
    "vine_boom": "impact_boom",
    "dramatic_dun": "impact_boom",
    "sword_slash": "whoosh",
    "crowd_cheer": "ding",
    "sad_trombone": "record_scratch",
    "sparkle_ting": "ding",
}

MOTION_MAP: Dict[str, str] = {
    "hop": "hop",
    "bounce": "hop",
    "float": "float",
    "breathe": "idle",
    "shiver": "shake_nervous",
    "leap": "leap",
    "walk_in_left": "walk_in_left",
    "walk_in_right": "walk_in_right",
    "sway": "sway",
    "none": "none",
}

PARALLAX_MAP: Dict[str, Optional[str]] = {
    "clouds": "clouds",
    "embers": "embers",
    "sparks": "embers",
    "sparkles": "petals",
    "petals": "petals",
    "bubbles": "bubbles",
    "speedlines": "speedlines",
    "dust": "clouds",
    "none": None,
}

TRANSITION_MAP: Dict[str, Optional[str]] = {
    "cut": None,
    "whip_pan": "whip_left",
    "whip_left": "whip_left",
    "whip_right": "whip_right",
    "zoom_punch": "zoom_punch",
}


def log_script_provenance(script_file: str) -> str:
    """Emit absolute script path + SHA-256 checksum to stderr (Graft Rule 9)."""
    resolved = Path(script_file).resolve()
    digest = hashlib.sha256(resolved.read_bytes()).hexdigest()
    sys.stderr.write(f"[PROVENANCE] script={resolved} sha256={digest}\n")
    return digest


def resolve_confined_asset_path(
    asset_url_path: str,
    root_dir: Path,
    assets_dir: Optional[Path] = None,
) -> Optional[str]:
    """Resolve /assets/... strictly inside allowed asset roots, blocking traversal."""
    if not isinstance(asset_url_path, str) or not asset_url_path.startswith("/assets/"):
        return None
    normalized = asset_url_path.replace("\\", "/")
    if "\x00" in normalized or ".." in normalized:
        return None

    rel_after_assets = normalized[len("/assets/"):].lstrip("/")
    if not rel_after_assets:
        return None

    candidate_roots: List[Path] = []
    if assets_dir is not None:
        candidate_roots.append(assets_dir.resolve())
    candidate_roots.extend([
        (root_dir / "shared_assets").resolve(),
        (root_dir / "public" / "assets").resolve(),
        (root_dir / "dist" / "assets").resolve(),
    ])

    for allowed_root in candidate_roots:
        candidate = (allowed_root / rel_after_assets).resolve()
        try:
            candidate.relative_to(allowed_root)
        except ValueError:
            continue
        if candidate.is_file():
            return str(candidate)
    return None


def _collect_dir_assets(directory: Optional[Path]) -> Dict[str, str]:
    found: Dict[str, str] = {}
    if directory is None or not directory.is_dir():
        return found
    for entry in sorted(directory.iterdir()):
        if entry.is_file() and entry.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
            found[entry.stem] = str(entry.resolve())
    return found


def adapt_storyboard_for_engine(
    storyboard: Dict[str, Any],
    written_sprites: Optional[Dict[str, str]] = None,
    written_sets: Optional[Dict[str, str]] = None,
    root_dir: Optional[Path] = None,
    assets_dir: Optional[Path] = None,
) -> Tuple[Dict[str, Any], Dict[str, int]]:
    """
    Translate UI StoryboardV43 JSON into engine_v43 staged_storyboard.json.
    Returns (staged_storyboard, cardinality_stats).
    """
    base_root = (root_dir or Path.cwd()).resolve()
    staged_sprites: Dict[str, str] = dict(written_sprites or {})
    staged_sets: Dict[str, str] = dict(written_sets or {})

    raw_shots = storyboard.get("shots")
    shots_list = raw_shots if isinstance(raw_shots, list) else []

    total_shots = len(shots_list)
    matched_shots = 0
    unmatched_shots = 0
    error_shots = 0
    silently_empty_shots = 0
    parsed_shots = 0

    adapted_shots: List[Dict[str, Any]] = []
    for shot in shots_list:
        if not isinstance(shot, dict):
            error_shots += 1
            unmatched_shots += 1
            continue

        bg_id = str(shot.get("bg") or "")
        bg_matched = bg_id in staged_sets
        if bg_matched:
            matched_shots += 1
        else:
            unmatched_shots += 1

        raw_actors = shot.get("actors")
        actors_list = raw_actors if isinstance(raw_actors, list) else []
        if len(actors_list) == 0 and not shot.get("overlays"):
            silently_empty_shots += 1
        else:
            parsed_shots += 1

        adapted_actors: List[Dict[str, Any]] = []
        for actor in actors_list:
            if not isinstance(actor, dict):
                continue
            out_actor = dict(actor)
            flip_x = bool(actor.get("flip_x"))
            raw_facing = actor.get("facing", 1)
            try:
                facing_num = int(raw_facing) if raw_facing else 1
            except (TypeError, ValueError):
                facing_num = 1
            out_actor["facing"] = -1 if flip_x else facing_num
            out_actor["motion"] = MOTION_MAP.get(str(actor.get("motion") or "breathe"), "idle")
            out_actor["emote"] = None if actor.get("emote") == "none" else actor.get("emote")
            adapted_actors.append(out_actor)

        raw_overlays = shot.get("overlays")
        overlays_list = raw_overlays if isinstance(raw_overlays, list) else []
        adapted_overlays: List[Dict[str, Any]] = []
        for ov in overlays_list:
            if not isinstance(ov, dict):
                continue
            ov_type = ov.get("type")
            if ov_type == "corkboard_pin":
                continue
            if ov_type == "sfx_burst":
                out_ov = dict(ov)
                out_ov["type"] = "comic_sfx"
                out_ov["color"] = "crimson" if ov.get("color") == "red" else "gold_light"
                adapted_overlays.append(out_ov)
                continue
            if ov_type == "graphic_asset" and isinstance(ov.get("src"), str) and ov["src"].startswith("/assets/"):
                resolved = resolve_confined_asset_path(ov["src"], base_root, assets_dir)
                if resolved:
                    out_ov = dict(ov)
                    out_ov["abs_path"] = resolved
                    adapted_overlays.append(out_ov)
                else:
                    adapted_overlays.append(dict(ov))
                continue
            adapted_overlays.append(dict(ov))

        out_shot = dict(shot)
        out_shot["bg"] = bg_id if bg_matched else "cliffs"

        transition_val = TRANSITION_MAP.get(str(shot.get("transition") or "cut"))
        if transition_val is None:
            out_shot.pop("transition", None)
        else:
            out_shot["transition"] = transition_val

        parallax_val = PARALLAX_MAP.get(str(shot.get("fg_parallax") or "none"))
        if parallax_val is None:
            out_shot.pop("fg_parallax", None)
        else:
            out_shot["fg_parallax"] = parallax_val

        out_shot["actors"] = adapted_actors
        out_shot["overlays"] = adapted_overlays
        adapted_shots.append(out_shot)

    raw_meta = storyboard.get("meta") if isinstance(storyboard.get("meta"), dict) else {}
    adapted_meta = dict(raw_meta)
    adapted_meta["music_mood"] = MOOD_MAP.get(str(raw_meta.get("music_mood") or ""), "epic_minor")

    raw_acts = storyboard.get("audio_acts")
    adapted_acts = [
        {**act, "mood": MOOD_MAP.get(str(act.get("mood") or ""), "epic_minor")}
        for act in (raw_acts if isinstance(raw_acts, list) else [])
        if isinstance(act, dict)
    ]

    raw_sfx = storyboard.get("sfx")
    adapted_sfx = [
        {**ev, "type": SFX_MAP.get(str(ev.get("type") or ""), ev.get("type") or "pop")}
        for ev in (raw_sfx if isinstance(raw_sfx, list) else [])
        if isinstance(ev, dict)
    ]

    raw_impacts = storyboard.get("impacts")
    adapted_impacts = [
        dict(imp)
        for imp in (raw_impacts if isinstance(raw_impacts, list) else [])
        if isinstance(imp, dict) and imp.get("style") != "none"
    ]

    staged = dict(storyboard)
    staged["meta"] = adapted_meta
    staged["sprites"] = staged_sprites
    staged["custom_sets"] = staged_sets
    staged["audio_acts"] = adapted_acts
    staged["sfx"] = adapted_sfx
    staged["impacts"] = adapted_impacts
    staged["shots"] = adapted_shots

    stats = {
        "total": total_shots,
        "matched": matched_shots,
        "unmatched": unmatched_shots,
        "errors": error_shots,
        "silently_empty": silently_empty_shots,
        "parsed": parsed_shots,
    }
    return staged, stats


def emit_cardinality_log(label: str, stats: Dict[str, int]) -> None:
    """Emit strict 5-part parser cardinality accounting to stderr (Graft Rule 9)."""
    sys.stderr.write(
        f"[CARDINALITY:{label}] Total {stats['total']} = Matched {stats['matched']} + Unmatched {stats['unmatched']} | "
        f"Total {stats['total']} = Errors {stats['errors']} + SilentlyEmpty {stats['silently_empty']} + Parsed {stats['parsed']}\n"
    )


def main(argv: Optional[List[str]] = None) -> int:
    log_script_provenance(__file__)

    parser = argparse.ArgumentParser(description="Adapt UI storyboard.json for engine_v43.")
    parser.add_argument("--in", dest="input_path", required=True, help="Input storyboard.json path")
    parser.add_argument("--out", dest="output_path", required=True, help="Output staged_storyboard.json path")
    parser.add_argument("--sprites-dir", default="", help="Directory of sprite PNGs")
    parser.add_argument("--sets-dir", default="", help="Directory of background set PNG/JPGs")
    parser.add_argument("--sprites-json", default="", help="Optional JSON map of spriteId -> absPath")
    parser.add_argument("--sets-json", default="", help="Optional JSON map of setId -> absPath")
    parser.add_argument("--root-dir", default=os.getcwd(), help="Studio workspace root directory")
    parser.add_argument("--assets-dir", default="", help="Optional shared_assets directory")
    args = parser.parse_args(argv)

    in_path = Path(args.input_path).resolve()
    out_path = Path(args.output_path).resolve()
    root_dir = Path(args.root_dir).resolve()
    assets_dir = Path(args.assets_dir).resolve() if args.assets_dir else None

    storyboard = json.loads(in_path.read_text(encoding="utf-8"))

    written_sprites: Dict[str, str] = {}
    if args.sprites_dir:
        written_sprites.update(_collect_dir_assets(Path(args.sprites_dir)))
    if args.sprites_json:
        written_sprites.update(json.loads(args.sprites_json))

    written_sets: Dict[str, str] = {}
    if args.sets_dir:
        written_sets.update(_collect_dir_assets(Path(args.sets_dir)))
    if args.sets_json:
        written_sets.update(json.loads(args.sets_json))

    staged, stats = adapt_storyboard_for_engine(
        storyboard=storyboard,
        written_sprites=written_sprites,
        written_sets=written_sets,
        root_dir=root_dir,
        assets_dir=assets_dir,
    )
    emit_cardinality_log("schema_adapter", stats)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(staged, indent=2, ensure_ascii=False), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
