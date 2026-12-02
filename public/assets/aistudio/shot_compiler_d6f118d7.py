"""AvEsLuTion Tier 4 Engine 4 (Shot Compiler): Auto-Compiles Shot Plan + VO Pauses -> Validated storyboard.json."""
import argparse
import json
import os

VERB_TO_SFX = [
    (("bad idea", "wrong", "oops", "freeze", "wait"), ("record_scratch", 0.58, True)),
    (("crush", "smash", "shatter", "slam", "kill", "defeat", "boom"), ("impact_boom", 0.60, True)),
    (("slash", "blade", "sword", "cut", "erase"), ("sword_slash", 0.52, False)),
    (("arrow", "bow", "shoot", "fire"), ("bow_twang", 0.54, False)),
    (("leap", "jump", "fly", "somersault", "dash", "pass"), ("whoosh", 0.50, False)),
    (("river", "water", "sea", "dip", "ocean"), ("water_shimmer", 0.48, False)),
    (("remember", "stamp", "years", "trapped", "bet"), ("stamp_thud", 0.60, True)),
    (("baby", "no ", "card"), ("pop", 0.44, False)),
]


def infer_sfx_and_impact(spoken_text, t_start):
    low = (spoken_text or "").lower()
    for keywords, (sfx_type, gain, is_heavy) in VERB_TO_SFX:
        if any(k in low for k in keywords):
            return {"t": round(t_start + 0.12, 2), "type": sfx_type, "gain": gain}, is_heavy
    return {"t": round(t_start + 0.12, 2), "type": "ding", "gain": 0.40}, False


def compile_storyboard(plan, probe_data=None):
    """
    Compile a compact shot_plan.json + optional audio_engine --probe output
    into a full v4.0 storyboard.json with auto-snapped boundaries, SFX, shakes,
    impacts, and gold word-pop karaoke captions.
    """
    total_dur = float(
        (probe_data or {}).get("recommended_total_duration")
        or plan["meta"].get("duration", 60.0)
    )
    beats = plan.get("beats", [])
    assert beats, "shot_plan.json must contain non-empty 'beats' list"

    # Compute shot boundaries: honor explicit start/end OR snap proportionally to VO pauses
    pauses = [p["mid"] for p in (probe_data or {}).get("pauses", []) if 0.5 < p["mid"] < total_dur - 1.0]
    n = len(beats)
    boundaries = [0.0]
    for i in range(1, n):
        if "start" in beats[i]:
            boundaries.append(float(beats[i]["start"]))
        else:
            ideal = total_dur * (i / float(n))
            if pauses:
                nearest = min(pauses, key=lambda x: abs(x - ideal))
                boundaries.append(round(nearest if abs(nearest - ideal) < 1.8 else ideal, 2))
            else:
                boundaries.append(round(ideal, 2))
    boundaries.append(round(total_dur, 2))

    shots, captions, sfx, shakes, impacts = [], [], [], [], []
    for i, b in enumerate(beats):
        s0, s1 = boundaries[i], max(boundaries[i] + 0.5, boundaries[i + 1])
        shot = {
            "start": s0, "end": s1,
            "bg": b.get("bg", "cliffs"),
            "camera": b.get("camera", {"zoom": [1.0, 1.08]}),
            "actors": b.get("actors", []),
            "props": b.get("props", []),
            "overlays": b.get("overlays", []),
        }
        for opt in ("location_tag", "fg_parallax", "transition", "sunburst_palette", "notes", "chapter_num", "chapter_title", "clip_path"):
            if opt in b:
                shot[opt] = b[opt]
        shots.append(shot)

        spoken = b.get("spoken", "").strip()
        if spoken:
            captions.append({"start": round(s0 + 0.08, 2), "end": round(s1 - 0.08, 2), "text": spoken})
            ev, is_heavy = infer_sfx_and_impact(spoken, s0)
            sfx.append(ev)
            if is_heavy:
                shakes.append({"t": ev["t"], "frames": 6, "amp": 13.0})
                impacts.append({"t": ev["t"], "style": "chromatic"})

    return {
        "meta": {
            "title": plan["meta"]["title"],
            "slug": plan["meta"].get("slug", "aveslution_compiled"),
            "duration": total_dur,
            "fps": int(plan["meta"].get("fps", 30)),
            "music_mood": plan["meta"].get("music_mood", "epic_minor"),
            "captions_mode": "karaoke",
            "vignette": 0.14,
        },
        "sprites": plan.get("sprites", {}),
        "custom_sets": plan.get("custom_sets", {}),
        "character_sheet": plan.get("character_sheet", []),
        "corkboard_notes": plan.get("corkboard_notes", {}),
        "audio_acts": plan.get("audio_acts", []),
        "shakes": shakes,
        "impacts": impacts,
        "sfx": sfx,
        "captions": captions,
        "shots": shots,
    }


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion Tier 4 Shot Compiler")
    p.add_argument("--plan", required=True, help="Path to shot_plan.json")
    p.add_argument("--probe-json", help="Optional JSON output from audio_engine.py --probe")
    p.add_argument("--out", required=True, help="Output storyboard.json path")
    args = p.parse_args()

    plan = json.load(open(args.plan, encoding="utf-8"))
    probe_data = json.load(open(args.probe_json, encoding="utf-8")) if args.probe_json else None
    sb = compile_storyboard(plan, probe_data)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    json.dump(sb, open(args.out, "w", encoding="utf-8"), indent=2)
    print(f"Compiled {len(sb['shots'])} shots, {len(sb['sfx'])} auto-SFX, {len(sb['captions'])} karaoke captions -> {args.out}")


if __name__ == "__main__":
    main()
