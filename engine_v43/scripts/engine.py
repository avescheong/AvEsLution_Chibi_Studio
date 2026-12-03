"""AvEsLuTion What-If-Born Engine v3.0: Tier 1-3 Unified Cute-Chibi RGBA, Motion, Emotes, 3-Plane Parallax & Cinema VFX."""
import argparse
import json
import math
import os
import subprocess
from multiprocessing import Pool
import cairo
import cv2
import numpy as np

from primitives import (
    W, H, FPS, INK, WHITE, GOLD, GOLD_LIGHT, CRIMSON, STAMP_RED,
    clamp, lerp, ease_out_cubic, ease_in_out_cubic, spring_pop,
    shake_offset, rounded_rect, fill_stroke, draw_text_outlined,
    draw_callout_label, draw_ink_stamp, draw_cream_card, draw_icon_card,
    draw_meter, draw_sparkle, draw_impact_burst, draw_location_tag,
    draw_caption_bar, draw_flames_row, draw_vignette, surface_to_bgr
)
from rigs import draw_adult_character, draw_chibi_baby
from sets import build_all_sets, draw_sunburst_bg, draw_corkboard_scene, draw_chapter_card
from chibi_fx import draw_chibi_emote, draw_fg_parallax
from cinema_fx import apply_whip_blur, apply_impact_flash, draw_comic_sfx, draw_karaoke_caption

_SB = None
_BGS = {}
_SPRITES = {}
_SPRITES_SIL = {}
_OVERLAY_SURFACES = {}
_ENV = None


def _eval_num(val, u, easing="linear"):
    if isinstance(val, (list, tuple)) and len(val) == 2:
        if easing == "ease_out":
            t = ease_out_cubic(u)
        elif easing == "ease_in_out":
            t = ease_in_out_cubic(u)
        elif easing == "spring":
            t = spring_pop(u)
        else:
            t = clamp(u)
        return lerp(float(val[0]), float(val[1]), t)
    return float(val)


def _bgra_to_cairo_surface(bgra):
    h, w = bgra.shape[:2]
    alpha = bgra[:, :, 3:4].astype(np.float32) / 255.0
    premul = bgra.copy()
    premul[:, :, :3] = np.clip(bgra[:, :, :3].astype(np.float32) * alpha, 0, 255).astype(np.uint8)
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h)
    buf = np.ndarray(shape=(h, w, 4), dtype=np.uint8, buffer=surf.get_data())
    np.copyto(buf, premul)
    surf.mark_dirty()
    return surf


def _load_rgba_sprite(path, silhouette=False):
    img = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise FileNotFoundError(f"Sprite not found: {path}")
    if img.shape[2] == 3:
        img = np.dstack([img, np.full(img.shape[:2], 255, dtype=np.uint8)])
    if silhouette:
        sil = img.copy()
        sil[:, :, 0] = 14
        sil[:, :, 1] = 13
        sil[:, :, 2] = 15
        return _bgra_to_cairo_surface(sil)
    return _bgra_to_cairo_surface(img)


def _load_set_image(path):
    bgr = cv2.imread(path, cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Set image not found: {path}")
    if bgr.shape[1] != W or bgr.shape[0] != H:
        bgr = cv2.resize(bgr, (W, H), interpolation=cv2.INTER_LANCZOS4)
    bgra = np.dstack([bgr, np.full((H, W), 255, dtype=np.uint8)])
    return _bgra_to_cairo_surface(bgra)


def _compute_actor_transition(shot_t, shot_dur, enter_trans="fade", exit_trans="fade",
                              fade_in=0.35, fade_out=0.35, enter_delay=0.0):
    safe_dur = max(0.4, float(shot_dur or 3.0))
    delay = max(0.0, min(safe_dur * 0.5, float(enter_delay or 0.0)))
    fi = 0.0 if enter_trans == "none" else max(0.0, min(1.5, float(fade_in if fade_in is not None else 0.35)))
    fo = 0.0 if exit_trans == "none" else max(0.0, min(1.5, float(fade_out if fade_out is not None else 0.35)))
    avail = max(0.2, safe_dur - delay)
    max_sum = avail * 0.85
    if fi + fo > max_sum and (fi + fo) > 0.0:
        ratio = max_sum / (fi + fo)
        fi *= ratio
        fo *= ratio

    if shot_t < delay:
        return 0.0, 0.0, 0.0, 0.92

    active_t = shot_t - delay
    enter_alpha = 1.0
    dx, dy, sc = 0.0, 0.0, 1.0
    if fi > 0.01 and active_t < fi:
        p = ease_out_cubic(clamp(active_t / fi))
        enter_alpha = p
        if enter_trans == "fade_pop":
            sc *= 0.84 + 0.16 * p
            dy += (1.0 - p) * 28.0
        elif enter_trans == "slide_left":
            dx += (1.0 - p) * -140.0
        elif enter_trans == "slide_right":
            dx += (1.0 - p) * 140.0
        elif enter_trans == "slide_up":
            dy += (1.0 - p) * 80.0

    exit_alpha = 1.0
    remaining = max(0.0, safe_dur - shot_t)
    if fo > 0.01 and remaining < fo:
        out_p = clamp(1.0 - remaining / fo)
        e = out_p * out_p * out_p
        exit_alpha = max(0.0, 1.0 - e)
        if exit_trans == "fade_pop":
            sc *= 1.0 - 0.14 * e
            dy += e * 20.0
        elif exit_trans == "slide_left":
            dx += -140.0 * e
        elif exit_trans == "slide_right":
            dx += 140.0 * e
        elif exit_trans == "slide_up":
            dy += 80.0 * e

    return clamp(enter_alpha * exit_alpha), dx, dy, sc


def _draw_sprite_actor(ctx, surf, cx, cy, target_h=560, facing=1, t_sec=0.0,
                       shot_t=0.0, shot_dur=3.0, u=0.0, glow_aura=0.0, silhouette=False,
                       bounce_in=True, vo_level=0.0, shadow=True,
                       motion="idle", emote=None, rotation=0.0, opacity=1.0,
                       enter_transition="fade", exit_transition="fade",
                       fade_in=0.35, fade_out=0.35, enter_delay=0.0):
    t_alpha, t_dx, t_dy, t_sc = _compute_actor_transition(
        shot_t, shot_dur, enter_transition, exit_transition, fade_in, fade_out, enter_delay
    )
    if t_alpha <= 0.01:
        return

    sw, sh = surf.get_width(), surf.get_height()
    base_scale = float(target_h) / max(1.0, float(sh))

    if bounce_in and shot_t < 0.35:
        p = clamp(shot_t / 0.35)
        pop = max(0.08, spring_pop(p, overshoot=1.18))
        sx_b = lerp(1.18, 1.0, ease_out_cubic(p)) * pop
        sy_b = lerp(0.84, 1.0, ease_out_cubic(p)) * pop
        hop_y = -math.sin(p * math.pi) * 34.0
    else:
        sx_b, sy_b, hop_y = 1.0, 1.0, 0.0

    m_dx, m_dy, m_rot, m_sx, m_sy = 0.0, 0.0, 0.0, 1.0, 1.0
    if motion == "hop":
        phase = abs(math.sin(t_sec * 5.2))
        m_dy = -phase * 38.0
        m_sy = 1.0 + (phase - 0.5) * 0.10
        m_sx = 1.0 - (phase - 0.5) * 0.08
    elif motion == "float":
        m_dy = -26.0 + math.sin(t_sec * 2.6) * 16.0
    elif motion == "shake_nervous":
        m_dx = math.sin(t_sec * 42.0) * 6.5
        m_rot = math.sin(t_sec * 36.0) * 0.025
    elif motion == "leap":
        arc = math.sin(clamp(u) * math.pi)
        m_dy = -arc * 145.0
        m_rot = 0.16 * facing * (0.5 - clamp(u))
        m_sy = 1.0 + arc * 0.08
        m_sx = 1.0 - arc * 0.06
    elif motion == "walk_in_left":
        slide = (1.0 - clamp(u * 2.2)) * -220.0
        m_dx = slide
        m_dy = -abs(math.sin(t_sec * 9.0)) * 14.0
    elif motion == "walk_in_right":
        slide = (1.0 - clamp(u * 2.2)) * 220.0
        m_dx = slide
        m_dy = -abs(math.sin(t_sec * 9.0)) * 14.0
    elif motion == "sway":
        m_rot = math.sin(t_sec * 3.0) * 0.09

    if motion == "none":
        breath_y = 1.0
        breath_x = 1.0
        talk_bob = -vo_level * 14.0 if vo_level > 0.15 else 0.0
        talk_tilt = 0.0
    else:
        breath_y = 1.0 + 0.018 * math.sin(t_sec * 3.8)
        breath_x = 1.0 - 0.010 * math.sin(t_sec * 3.8)
        talk_bob = -vo_level * 14.0 if vo_level > 0.15 else 0.0
        talk_tilt = math.sin(t_sec * 11.0) * 0.038 * vo_level if vo_level > 0.15 else math.sin(t_sec * 2.1) * 0.012

    ctx.save()
    ctx.translate(cx + m_dx + t_dx, cy + t_dy)

    if shadow and not silhouette:
        alt_scale = clamp(1.0 + (hop_y + m_dy) / 360.0, 0.45, 1.0)
        ctx.save()
        ctx.translate(0, -10)
        ctx.scale(alt_scale * t_sc, 0.24 * alt_scale * t_sc)
        ctx.arc(0, 0, target_h * 0.28, 0, math.pi * 2)
        ctx.set_source_rgba(0.06, 0.04, 0.03, 0.26 * alt_scale * t_alpha)
        ctx.fill()
        ctx.restore()

    if glow_aura > 0.01 and not silhouette:
        pat = cairo.RadialGradient(0, -target_h * 0.48 + m_dy, 30, 0, -target_h * 0.48 + m_dy, target_h * 0.64)
        pat.add_color_stop_rgba(0, 1.0, 0.90, 0.40, 0.54 * glow_aura * t_alpha)
        pat.add_color_stop_rgba(1, 1.0, 0.72, 0.15, 0.0)
        ctx.set_source(pat)
        ctx.arc(0, -target_h * 0.48 + m_dy, target_h * 0.64, 0, math.pi * 2)
        ctx.fill()

    ctx.translate(0, hop_y + m_dy + talk_bob)
    ctx.rotate(talk_tilt + m_rot + math.radians(float(rotation or 0.0)))
    ctx.scale(base_scale * facing * sx_b * m_sx * breath_x * t_sc, base_scale * sy_b * m_sy * breath_y * t_sc)
    ctx.set_source_surface(surf, -sw / 2.0, -sh)
    op = clamp(float(opacity if opacity is not None else 1.0) * t_alpha, 0.0, 1.0)
    if op < 0.999:
        ctx.paint_with_alpha(op)
    else:
        ctx.paint()
    ctx.restore()

    if emote and not silhouette and t_alpha > 0.15:
        ex = cx + m_dx + t_dx + facing * (target_h * 0.30)
        ey = cy + hop_y + m_dy + t_dy + talk_bob - target_h * 0.78
        draw_chibi_emote(ctx, emote, ex, ey, t_sec=t_sec, scale=clamp(target_h / 560.0, 0.75, 1.35) * t_sc)


def _blit_bg(ctx, key, zoom=1.0, pan_x=0.0, pan_y=0.0):
    ctx.save()
    ctx.translate(W / 2 + pan_x, H / 2 + pan_y)
    ctx.scale(zoom, zoom)
    ctx.translate(-W / 2, -H / 2)
    ctx.set_source_surface(_BGS[key], 0, 0)
    ctx.paint()
    ctx.restore()


def init_worker(storyboard, envelope_path=None):
    global _SB, _BGS, _SPRITES, _SPRITES_SIL, _ENV
    _SB = storyboard
    custom_sets = storyboard.get("custom_sets", {})
    needed_proc = sorted({
        s.get("bg") for s in storyboard.get("shots", [])
        if s.get("bg") and s.get("bg") not in ("sunburst", "corkboard", "chapter") and s.get("bg") not in custom_sets
    })
    _BGS = build_all_sets(needed_proc) if needed_proc else {}
    for k, path in custom_sets.items():
        _BGS[k] = _load_set_image(path)

    _SPRITES = {}
    _SPRITES_SIL = {}
    for cid, path in storyboard.get("sprites", {}).items():
        _SPRITES[cid] = _load_rgba_sprite(path, silhouette=False)
        _SPRITES_SIL[cid] = _load_rgba_sprite(path, silhouette=True)

    _ENV = np.load(envelope_path) if (envelope_path and os.path.exists(envelope_path)) else None


def _find_shot(t):
    shots = _SB.get("shots", [])
    for s in shots:
        if float(s["start"]) <= t < float(s["end"]):
            return s
    return shots[-1] if shots else None


def _find_caption_entry(t):
    for c in _SB.get("captions", []):
        if float(c["start"]) <= t < float(c["end"]):
            return c
    return None


def render_frame(frame_idx):
    fps = int(_SB["meta"].get("fps", FPS))
    t = frame_idx / float(fps)
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    ctx = cairo.Context(surf)

    sx, sy = 0.0, 0.0
    for sh in _SB.get("shakes", []):
        trig = float(sh["t"]) if isinstance(sh, dict) else float(sh)
        dur = int(sh.get("frames", 6)) if isinstance(sh, dict) else 6
        amp = float(sh.get("amp", 13.0)) if isinstance(sh, dict) else 13.0
        ox, oy = shake_offset(frame_idx, int(round(trig * fps)), duration=dur, amp=amp)
        sx += ox; sy += oy

    ctx.save()
    ctx.translate(sx, sy)

    shot = _find_shot(t)
    shot_t = 0.0
    transition = None
    if shot:
        s0, s1 = float(shot["start"]), float(shot["end"])
        shot_t = max(0.0, t - s0)
        u = clamp(shot_t / max(1e-4, s1 - s0))
        transition = shot.get("transition")
        bg = shot.get("bg", "cliffs")
        cam = shot.get("camera", {})
        zoom = _eval_num(cam.get("zoom", 1.0), u, cam.get("ease", "linear"))
        pan_x = _eval_num(cam.get("pan_x", 0.0), u, cam.get("ease", "linear"))
        pan_y = _eval_num(cam.get("pan_y", 0.0), u, cam.get("ease", "linear"))

        # Layer 1 & 2: Background / Set
        if bg == "sunburst":
            draw_sunburst_bg(ctx, t, palette=shot.get("sunburst_palette", "orange"))
        elif bg == "corkboard":
            note_defs = _SB.get("corkboard_notes", {})
            active_notes = []
            for item in shot.get("notes", []):
                base = dict(note_defs.get(item["id"], {}))
                pin_at = float(item.get("pin_at", s0))
                check_at = item.get("check_at")
                base["pin_prog"] = clamp((t - pin_at) / 0.35) if item.get("animate_pin", False) else 1.0
                base["checked"] = bool(item.get("checked", False))
                base["check_prog"] = clamp((t - float(check_at)) / 0.35) if (base["checked"] and check_at is not None) else (1.0 if base["checked"] else 0.0)
                active_notes.append(base)
            draw_corkboard_scene(ctx, t, notes=active_notes, header=shot.get("header", "THINGS TO REMEMBER"))
        elif bg == "chapter":
            draw_chapter_card(ctx, shot.get("chapter_num", "I"), shot.get("chapter_title", "The Beginning"), t)
        else:
            _blit_bg(ctx, bg, zoom=zoom, pan_x=pan_x, pan_y=pan_y)

        # Layer 3: Actors
        chars_reg = _SB.get("characters", {})
        vo_level = float(_ENV[frame_idx]) if (_ENV is not None and frame_idx < len(_ENV)) else 0.0
        for actor in shot.get("actors", []):
            ax = _eval_num(actor.get("x", W / 2), u, actor.get("ease", "ease_out"))
            ay = _eval_num(actor.get("y", 940), u, actor.get("ease", "ease_out"))
            cid = actor.get("id")
            if cid and cid in _SPRITES:
                is_sil = bool(actor.get("silhouette", False))
                sp = _SPRITES_SIL[cid] if is_sil else _SPRITES[cid]
                th = _eval_num(actor.get("height", 580), u, actor.get("ease", "ease_out"))
                facing = -1 if actor.get("flip_x") else int(actor.get("facing", 1))
                _draw_sprite_actor(
                    ctx, sp, ax, ay, target_h=th, facing=facing,
                    t_sec=t, shot_t=shot_t, shot_dur=max(0.4, s1 - s0), u=u,
                    glow_aura=_eval_num(actor.get("glow", 0.0), u),
                    silhouette=is_sil, bounce_in=bool(actor.get("bounce", True)),
                    vo_level=vo_level if actor.get("lipsync", False) else 0.0,
                    shadow=bool(actor.get("shadow", True)),
                    motion=actor.get("motion", "idle"), emote=actor.get("emote"),
                    rotation=float(actor.get("rotation", 0.0)),
                    opacity=float(actor.get("opacity", 1.0)),
                    enter_transition=actor.get("enter_transition", "fade"),
                    exit_transition=actor.get("exit_transition", "fade"),
                    fade_in=actor.get("fade_in", 0.35),
                    fade_out=actor.get("fade_out", 0.35),
                    enter_delay=actor.get("enter_delay", 0.0),
                )
            elif actor.get("type") == "baby":
                asc = _eval_num(actor.get("scale", 1.35), u)
                draw_chibi_baby(ctx, ax, ay, scale=asc, expr=actor.get("expr", "grumpy"))
            else:
                asc = _eval_num(actor.get("scale", 1.35), u)
                draw_adult_character(
                    ctx, cid, ax, ay, scale=asc, facing=int(actor.get("facing", 1)),
                    expr=actor.get("expr", "stoic"), t_sec=t, pose=actor.get("pose", "idle"),
                    held_l=actor.get("held_l"), held_r=actor.get("held_r"),
                    silhouette=bool(actor.get("silhouette", False)),
                    glow_aura=_eval_num(actor.get("glow", 0.0), u),
                    mouth_open=vo_level if actor.get("lipsync", False) else 0.0,
                    custom_registry=chars_reg,
                )

        # Layer 4: Props + 3-Plane Foreground Parallax
        for prop in shot.get("props", []):
            ptype = prop.get("type")
            if ptype == "flames":
                draw_flames_row(ctx, t, y_base=prop.get("y", H + 20), count=int(prop.get("count", 6)))
            elif ptype == "impact_burst":
                if t >= float(prop.get("at", s0)):
                    draw_impact_burst(ctx, prop.get("x", W / 2), prop.get("y", H / 2),
                                      _eval_num(prop.get("r_outer", 185), u),
                                      _eval_num(prop.get("r_inner", 80), u),
                                      color=prop.get("color", (1.0, 0.96, 0.82)), rot=u * 1.6)
            elif ptype == "sparkle":
                draw_sparkle(ctx, prop["x"], prop["y"], prop.get("r", 28), prop.get("color", "gold_light"), t * 4.0)

        if shot.get("fg_parallax"):
            draw_fg_parallax(ctx, shot["fg_parallax"], t, pan_x=pan_x)

        # Layer 5: Sharp Vector Graphic Overlays + Tier 3 Comic SFX Bursts
        if shot.get("location_tag"):
            draw_location_tag(ctx, shot["location_tag"])

        for ov in shot.get("overlays", []):
            otype = ov.get("type")
            at = float(ov.get("at", s0))
            if t < at:
                continue
            prog = clamp((t - at) / float(ov.get("dur", 0.35)))
            if otype == "callout":
                draw_callout_label(
                    ctx, ov["main"], ov.get("sub", ""), ov["x"], ov["y"],
                    t_prog=prog, tilt_deg=float(ov.get("tilt", -3.0)),
                    arrow_to=ov.get("arrow_to"), main_size=int(ov.get("main_size", 60)),
                    sub_size=int(ov.get("sub_size", 32)),
                )
            elif otype == "stamp":
                draw_ink_stamp(
                    ctx, ov["text"], ov["x"], ov["y"],
                    t_prog=clamp((t - at) / 0.22), angle_deg=float(ov.get("angle", -8.0)),
                    color=ov.get("color", STAMP_RED), size=int(ov.get("size", 64)),
                )
            elif otype == "comic_sfx":
                draw_comic_sfx(
                    ctx, ov["text"], ov["x"], ov["y"], t_prog=clamp((t - at) / 0.25),
                    color=ov.get("color", GOLD_LIGHT), tilt_deg=float(ov.get("tilt", -10.0)),
                    size=int(ov.get("size", 64)),
                )
            elif otype == "icon_card":
                draw_icon_card(
                    ctx, ov["x"], ov["y"], ov["label"], icon_type=ov.get("icon", "armor"),
                    badge=ov.get("badge", "x"), t_prog=prog, tilt_deg=float(ov.get("tilt", -4.0)),
                )
            elif otype == "cream_card":
                check_times = ov.get("check_times")
                checks = [clamp((t - float(ct)) / 0.30) for ct in check_times] if check_times else None
                draw_cream_card(
                    ctx, ov["x"], ov["y"], ov.get("w", 960), ov.get("h", 520),
                    ov["title"], lines=ov.get("lines", []), checks=checks,
                    tilt_deg=float(ov.get("tilt", -1.2)), t_prog=prog,
                )
            elif otype == "meter":
                draw_meter(ctx, ov["x"], ov["y"], ov.get("w", 560), ov.get("h", 62),
                           ov["label"], ease_out_cubic(u), fill_color=ov.get("color", CRIMSON))
            elif otype == "final_question":
                a1 = clamp((t - at) / 0.65)
                a2 = clamp((t - (at + 0.65)) / 0.65)
                draw_text_outlined(ctx, ov.get("lead", "SO, TELL ME."), W / 2, 240, size=44,
                                   color=GOLD_LIGHT, outline=INK, outline_w=8.0,
                                   family="DejaVu Serif", bold=True, alpha=a1)
                draw_text_outlined(ctx, ov["question"], W / 2, 330, size=66,
                                   color=WHITE, outline=INK, outline_w=11.0,
                                   family="Inter Display", bold=True, alpha=a2)
            elif otype == "speech_bubble":
                b_sc = max(0.08, spring_pop(prog, overshoot=1.16)) * float(ov.get("scale", 1.0))
                b_text = str(ov.get("text", "")).strip()
                if b_text:
                    ctx.save()
                    ctx.translate(float(ov.get("x", W / 2)), float(ov.get("y", 260)))
                    ctx.scale(b_sc, b_sc)
                    ctx.select_font_face("Inter Display", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
                    ctx.set_font_size(32)
                    ext = ctx.text_extents(b_text)
                    bw = max(140.0, ext.width + 52.0)
                    bh = max(68.0, ext.height + 38.0)
                    col_name = str(ov.get("color", "white"))
                    bg_rgb = (0.98, 0.98, 0.98)
                    fg_rgb = INK
                    bd_rgb = INK
                    if col_name == "gold":
                        bg_rgb = GOLD_LIGHT
                    elif col_name == "dark":
                        bg_rgb = (0.09, 0.12, 0.18)
                        fg_rgb = WHITE
                        bd_rgb = GOLD_LIGHT
                    elif col_name == "crimson":
                        bg_rgb = CRIMSON
                        fg_rgb = WHITE
                        bd_rgb = WHITE
                    rounded_rect(ctx, -bw / 2.0, -bh / 2.0, bw, bh, 22.0)
                    fill_stroke(ctx, bg_rgb, bd_rgb, 5.0)
                    tx = -(ext.width / 2.0 + ext.x_bearing)
                    ty = -(ext.height / 2.0 + ext.y_bearing)
                    ctx.move_to(tx, ty)
                    ctx.set_source_rgb(*fg_rgb)
                    ctx.show_text(b_text)
                    ctx.restore()
            elif otype == "prop_sticker":
                s_sc = max(0.08, spring_pop(prog, overshoot=1.22))
                anim = str(ov.get("animation", "none"))
                dy_s = math.sin(t * 3.0) * 14.0 if anim == "float" else 0.0
                rot_s = float(ov.get("rotation", 0.0))
                if anim == "spin":
                    rot_s = (rot_s + t * 90.0) % 360.0
                elif anim == "shake":
                    rot_s += math.sin(t * 28.0) * 9.0
                if anim == "pulse":
                    s_sc *= 1.0 + 0.12 * math.sin(t * 5.0)
                icon_txt = str(ov.get("icon", "★"))
                sz_s = float(ov.get("size", 110))
                fx = -1.0 if ov.get("flip_x") else 1.0
                ctx.save()
                ctx.translate(float(ov.get("x", W / 2)), float(ov.get("y", 360)) + dy_s)
                ctx.rotate(math.radians(rot_s))
                ctx.scale(s_sc * fx, s_sc)
                draw_text_outlined(ctx, icon_txt, 0, sz_s * 0.32, size=int(sz_s),
                                   color=WHITE, outline=INK, outline_w=8.0,
                                   family="Inter Display", bold=True)
                ctx.restore()
            elif otype == "graphic_asset":
                img_path = str(ov.get("abs_path") or ov.get("src") or "")
                if img_path.lower().endswith(".png") and os.path.exists(img_path):
                    if img_path not in _OVERLAY_SURFACES:
                        try:
                            _OVERLAY_SURFACES[img_path] = _load_rgba_sprite(img_path, silhouette=False)
                        except Exception:
                            _OVERLAY_SURFACES[img_path] = None
                    g_surf = _OVERLAY_SURFACES.get(img_path)
                    if g_surf is not None:
                        gw, gh = g_surf.get_width(), g_surf.get_height()
                        target_w = float(ov.get("size", 380))
                        base_sc = target_w / max(1.0, float(gw))
                        anim = str(ov.get("animation", "none"))
                        anim_sc = 1.0
                        dy_g = 0.0
                        rot_g = float(ov.get("rotation", 0.0))
                        if anim == "pop":
                            anim_sc = max(0.08, spring_pop(prog, overshoot=1.22))
                        elif anim == "float":
                            dy_g = math.sin(t * 3.0) * 14.0
                        elif anim == "pulse":
                            anim_sc = 1.0 + 0.1 * math.sin(t * 5.0)
                        elif anim == "spin":
                            rot_g = (rot_g + t * 90.0) % 360.0
                        elif anim == "shake":
                            rot_g += math.sin(t * 28.0) * 7.0
                        fx_g = -1.0 if ov.get("flip_x") else 1.0
                        ctx.save()
                        ctx.translate(float(ov.get("x", W / 2)), float(ov.get("y", 260)) + dy_g)
                        ctx.rotate(math.radians(rot_g))
                        ctx.scale(base_sc * anim_sc * fx_g, base_sc * anim_sc)
                        ctx.set_source_surface(g_surf, -gw / 2.0, -gh / 2.0)
                        ctx.paint()
                        ctx.restore()

    ctx.restore()
    draw_vignette(ctx, strength=float(_SB["meta"].get("vignette", 0.14)))

    # Tier 3 Gold Word-Pop Karaoke Captions (default in v3.0)
    cap = _find_caption_entry(t)
    if cap:
        if _SB["meta"].get("captions_mode", "karaoke") == "karaoke":
            draw_karaoke_caption(ctx, cap["text"], t, float(cap["start"]), float(cap["end"]), word_timings=cap.get("words"))
        else:
            draw_caption_bar(ctx, cap["text"])

    bgr = surface_to_bgr(surf)

    # Tier 3 Post-Composite Cinema VFX (Whip-pan blur + Chromatic hitstop flash)
    if transition:
        bgr = apply_whip_blur(bgr, shot_t, transition=transition)
    if _SB.get("impacts"):
        bgr = apply_impact_flash(bgr, frame_idx, _SB["impacts"], fps=fps)

    return bgr


def render_character_sheet(storyboard, out_png):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    ctx = cairo.Context(surf)
    ctx.set_source_rgb(0.95, 0.93, 0.89)
    ctx.rectangle(0, 0, W, H); ctx.fill()

    title = storyboard["meta"].get("title", "AvEsLuTion")
    draw_text_outlined(ctx, f"{title.upper()} — CUTE CHIBI CHARACTER SHEET", W / 2, 68,
                       size=40, color=INK, outline=None, outline_w=0, family="Inter Display", bold=True)

    sprites_map = storyboard.get("sprites", {})
    sheet_items = storyboard.get("character_sheet") or [
        {"id": cid, "label": cid.replace("_", " ").upper()}
        for cid in list(sprites_map.keys())[:8]
    ]

    row1 = sheet_items[:4] if len(sheet_items) >= 7 else (sheet_items[:3] if len(sheet_items) == 6 else sheet_items[:4])
    row2 = sheet_items[len(row1):len(row1) + 4]

    for r_idx, row in enumerate((row1, row2)):
        if not row:
            continue
        n = len(row)
        spacing = W / (n + 0.35)
        start_x = (W - spacing * (n - 1)) / 2.0
        foot_y = 485 if r_idx == 0 else 965
        lbl_y = 532 if r_idx == 0 else 1015
        for i, item in enumerate(row):
            cx = start_x + i * spacing
            cid = item.get("id")
            if cid and cid in sprites_map:
                sp = _load_rgba_sprite(sprites_map[cid], silhouette=False)
                _draw_sprite_actor(ctx, sp, cx, foot_y, target_h=345, facing=1,
                                   t_sec=0.0, shot_t=1.0, bounce_in=False, shadow=True)
            draw_text_outlined(ctx, item.get("label", cid or "").upper(), cx, lbl_y,
                               size=24, color=INK, outline=None, outline_w=0, family="Inter Display", bold=True)

    surf.write_to_png(out_png)
    print(f"Character sheet -> {out_png}")


def build_contact_sheet(samples, out_png):
    cols, rows = 4, 6
    grid = np.zeros((rows * 270, cols * 480, 3), dtype=np.uint8)
    for k, (sec, thumb) in enumerate(samples[: cols * rows]):
        r, c = divmod(k, cols)
        cv2.putText(thumb, f"{sec:.1f}s", (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(thumb, f"{sec:.1f}s", (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (255, 255, 255), 2, cv2.LINE_AA)
        grid[r * 270 : (r + 1) * 270, c * 480 : (c + 1) * 480] = thumb
    cv2.imwrite(out_png, grid)
    print(f"QA contact sheet (24 frames) -> {out_png}")


def validate_storyboard(storyboard):
    dur = float(storyboard["meta"]["duration"])
    shots = storyboard.get("shots", [])
    assert shots, "Storyboard must define at least one shot"
    for i, s in enumerate(shots):
        assert float(s["end"]) > float(s["start"]), f"Shot {i} has non-positive duration"
    for k, p in storyboard.get("custom_sets", {}).items():
        assert os.path.exists(p), f"Missing custom set '{k}': {p}"
    for cid, p in storyboard.get("sprites", {}).items():
        assert os.path.exists(p), f"Missing sprite '{cid}': {p}"
    print(f"Validated storyboard: {len(shots)} shots, {dur:.2f}s, {len(storyboard.get('sprites', {}))} sprites, {len(storyboard.get('custom_sets', {}))} sets")
    return True


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion v3.0 Tier 1-3 Unified Cute-Chibi Video Engine")
    p.add_argument("--storyboard", required=True)
    p.add_argument("--audio")
    p.add_argument("--envelope")
    p.add_argument("--work", default="./work")
    p.add_argument("--out", default="./output")
    p.add_argument("--workers", type=int, default=0)
    p.add_argument("--validate-only", action="store_true")
    p.add_argument("--preview-only", action="store_true")
    args = p.parse_args()

    with open(args.storyboard, encoding="utf-8") as f:
        sb = json.load(f)

    os.makedirs(args.work, exist_ok=True)
    os.makedirs(args.out, exist_ok=True)
    validate_storyboard(sb)
    if args.validate_only:
        return

    slug = sb["meta"].get("slug", "aveslution_episode")
    sheet_png = os.path.join(args.out, f"{slug}_character_sheet.png")
    contact_png = os.path.join(args.work, f"{slug}_contact_sheet.png")
    out_mp4 = os.path.join(args.out, f"{slug}.mp4")

    render_character_sheet(sb, sheet_png)

    fps = int(sb["meta"].get("fps", FPS))
    total_dur = float(sb["meta"]["duration"])
    total_frames = int(round(total_dur * fps))
    sample_times = np.linspace(0.4, max(0.5, total_dur - 0.4), 24)
    sample_indices = sorted({int(round(s * fps)) for s in sample_times})

    if args.preview_only:
        init_worker(sb, args.envelope)
        samples = [(idx / float(fps), cv2.resize(render_frame(idx), (480, 270))) for idx in sample_indices]
        build_contact_sheet(samples, contact_png)
        return

    if not args.audio or not os.path.exists(args.audio):
        raise SystemExit("Full MP4 render requires --audio <mixed_audio.wav> (or pass --preview-only)")

    workers = args.workers if args.workers > 0 else max(2, os.cpu_count() or 2)
    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-s", f"{W}x{H}", "-pix_fmt", "bgr24", "-r", str(fps),
        "-i", "-", "-i", args.audio,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", "-shortest", out_mp4
    ]
    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE)
    sample_set = set(sample_indices)
    samples = []

    with Pool(processes=workers, initializer=init_worker, initargs=(sb, args.envelope)) as pool:
        for idx, bgr in enumerate(pool.imap(render_frame, range(total_frames), chunksize=12)):
            proc.stdin.write(bgr.tobytes())
            if idx in sample_set:
                samples.append((idx / float(fps), cv2.resize(bgr, (480, 270))))

    proc.stdin.close()
    if proc.wait() != 0:
        raise RuntimeError("ffmpeg encoding failed")
    build_contact_sheet(samples, contact_png)
    print(f"Rendered {total_frames} frames ({workers} workers) -> {out_mp4}")


if __name__ == "__main__":
    main()
