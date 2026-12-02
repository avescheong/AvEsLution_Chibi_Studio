"""AvEsLuTion Engine 1 (Reference Scout v4.3): Auto-Research Validator & Smart Chroma-Key Prompt Compiler."""
import argparse
import json
import os

GREEN_KEYWORDS = ("green", "emerald", "jade", "teal", "aqua", "turquoise", "olive", "sage")

SET_STYLE_PREFIX = (
    "Wide 16:9 2D flat-vector animated cartoon background illustration, bright vibrant storybook "
    "cel-shaded palette, clean dark brown-black ink outlines, completely empty scene with zero "
    "characters, zero people, zero animals, zero text, zero UI"
)


def choose_chroma_backdrop(character_spec):
    """
    Auto-select pure neon chroma green (#00FF00) by default, OR pure neon chroma magenta (#FF00FF)
    whenever the character wears green/jade/teal attire (e.g., Guan Yu, Dragon King) so interior
    gaps between hands, weapons, and limbs key out cleanly with zero color spill!
    """
    blob = " ".join([
        str(character_spec.get("attire", "")),
        str(character_spec.get("headgear", "")),
        str(character_spec.get("signature_prop", "")),
        str(character_spec.get("anatomy_or_species", "")),
        " ".join(character_spec.get("canonical_traits", [])),
    ]).lower()
    if any(k in blob for k in GREEN_KEYWORDS):
        return "chroma_magenta", "pure solid flat neon magenta (#FF00FF) chroma-key screen background"
    return "chroma_green", "pure solid flat bright neon green (#00FF00) chroma-key screen background"


def validate_bible(bible):
    errors = []
    if not bible.get("story_title"):
        errors.append("Missing story_title")
    chars = bible.get("characters", [])
    locs = bible.get("locations", [])
    if not chars:
        errors.append("characters list is empty")
    if not locs:
        errors.append("locations list is empty")
    for c in chars:
        cid = c.get("id", "<unnamed>")
        if not c.get("canonical_traits") or len(c["canonical_traits"]) < 2:
            errors.append(f"Character '{cid}' needs at least 2 researched canonical_traits")
        if not c.get("attire"):
            errors.append(f"Character '{cid}' missing researched attire")
        if not c.get("sources"):
            errors.append(f"Character '{cid}' missing web reference sources")
    for loc in locs:
        lid = loc.get("id", "<unnamed>")
        if not loc.get("architecture_and_landmarks"):
            errors.append(f"Location '{lid}' missing architecture_and_landmarks")
        if not loc.get("lighting"):
            errors.append(f"Location '{lid}' missing lighting ('day' or 'night')")
    return errors


def compile_prompts(bible):
    out = {"story_title": bible["story_title"], "character_prompts": {}, "character_chroma": {}, "set_prompts": {}}
    for c in bible.get("characters", []):
        cid = c["id"]
        chroma_mode, bg_phrase = choose_chroma_backdrop(c)
        out["character_chroma"][cid] = chroma_mode
        traits = ", ".join(c["canonical_traits"])
        prop = f", holding {c['signature_prop']}" if c.get("signature_prop") else ""
        headgear = f", wearing {c['headgear']}" if c.get("headgear") else ""
        species = c.get("anatomy_or_species", "humanoid")
        base_prompt = (
            f"Cute 2.2H chibi 2D flat-vector cartoon character illustration, thick uniform dark "
            f"brown-black ink outlines (#1F1A1A), clean flat cel shading, big round expressive glossy eyes, "
            f"soft rosy cheek blush, stubby cute limbs, depicting {c['name']} ({species}), {traits}{headgear}, "
            f"wearing {c['attire']}{prop}, {c.get('default_expression', 'confident friendly expression')}, "
            f"full body centered with generous margin on a {bg_phrase}, no cast shadow, no floor, no text, no labels"
        )
        out["character_prompts"][cid] = {"neutral": base_prompt}
        for expr_key, expr_desc in c.get("expression_variants", {}).items():
            out["character_prompts"][cid][expr_key] = (
                f"Change this exact same cute chibi {c['name']} character into {expr_desc}, "
                f"keeping the exact same face, {headgear.lstrip(', ')}, {c['attire']}, and thick dark ink "
                f"outlines on a {bg_phrase}, no cast shadow, no floor, no text"
            )

    for loc in bible.get("locations", []):
        lid = loc["id"]
        lighting_desc = (
            "luminous blue-hour twilight lighting, bright readable details"
            if loc.get("lighting") == "night"
            else "bright warm sunlit atmosphere"
        )
        out["set_prompts"][lid] = (
            f"{SET_STYLE_PREFIX}, depicting {loc['name']}, {loc['architecture_and_landmarks']}, "
            f"{loc.get('palette_mood', 'rich storybook colors')}, {lighting_desc}"
        )
    return out


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion Engine 1 (v4.3): Reference Scout & Smart Chroma Compiler")
    p.add_argument("--bible", required=True)
    p.add_argument("--out")
    args = p.parse_args()

    with open(args.bible, encoding="utf-8") as f:
        bible = json.load(f)
    errs = validate_bible(bible)
    if errs:
        print("REFERENCE SCOUT VALIDATION FAILED:")
        for e in errs:
            print(f"  - {e}")
        raise SystemExit(1)

    compiled = compile_prompts(bible)
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        json.dump(compiled, open(args.out, "w", encoding="utf-8"), indent=2)
        print(f"Compiled {len(compiled['character_prompts'])} chroma-locked characters + {len(compiled['set_prompts'])} sets -> {args.out}")
    else:
        print(json.dumps(compiled, indent=2))


if __name__ == "__main__":
    main()
