"""AvEsLuTion Tier 3 Cinema VFX: Whip-Pan Motion Blur, Chromatic Hitstop Flash, Comic SFX & Gold Word-Pop Karaoke Captions."""
import math
import cairo
import cv2
import numpy as np
from primitives import W, H, INK, WHITE, GOLD_LIGHT, CRIMSON, clamp, spring_pop, resolve_color, draw_impact_burst


def apply_whip_blur(bgr, shot_t, transition=None, dur=0.14):
    """Apply crisp 4-frame directional whip-pan or zoom-punch motion blur at shot entry."""
    if not transition or shot_t >= dur or shot_t < 0:
        return bgr
    strength = 1.0 - clamp(shot_t / dur)
    k = int(round(strength * 34))
    if k < 3:
        return bgr
    if k % 2 == 0:
        k += 1

    if transition in ("whip_left", "whip_right"):
        kernel = np.zeros((1, k), dtype=np.float32)
        kernel[0, :] = 1.0 / k
        return cv2.filter2D(bgr, -1, kernel)
    elif transition == "zoom_punch":
        # Subtle punch-in radial energy via fast scale-blend
        sc = 1.0 + 0.05 * strength
        M = cv2.getRotationMatrix2D((W / 2.0, H / 2.0), 0.0, sc)
        zoomed = cv2.warpAffine(bgr, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return cv2.addWeighted(bgr, 0.55, zoomed, 0.45, 0)
    return bgr


def apply_impact_flash(bgr, frame_idx, impacts, fps=30):
    """Apply 2-3 frame white-gold impact flash and horizontal RGB chromatic aberration split."""
    if not impacts:
        return bgr
    out = bgr
    for imp in impacts:
        trig = int(round(float(imp["t"]) * fps)) if isinstance(imp, dict) else int(round(float(imp) * fps))
        style = imp.get("style", "chromatic") if isinstance(imp, dict) else "chromatic"
        dt = frame_idx - trig
        if 0 <= dt <= 2:
            decay = (3 - dt) / 3.0
            if style == "chromatic":
                shift = max(2, int(round(9 * decay)))
                ch = out.copy()
                ch[:, shift:, 2] = out[:, :-shift, 2]   # Red channel right
                ch[:, :-shift, 0] = out[:, shift:, 0]   # Blue channel left
                # Slight bright impact flash on frame 0
                if dt == 0:
                    ch = np.clip(ch.astype(np.float32) * 1.18 + 22.0, 0, 255).astype(np.uint8)
                out = ch
            elif style == "flash":
                boost = 48.0 * decay
                out = np.clip(out.astype(np.float32) + boost, 0, 255).astype(np.uint8)
    return out


def draw_comic_sfx(ctx, text, x, y, t_prog=1.0, color=GOLD_LIGHT, tilt_deg=-10.0, size=68):
    """Pop-in tilted comic onomatopoeia burst (BOOM!, SMASH!, WHOOSH!, GASP!)."""
    if t_prog <= 0:
        return
    sc = max(0.08, spring_pop(t_prog, overshoot=1.28))
    c_rgb = resolve_color(color, GOLD_LIGHT)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(math.radians(tilt_deg))
    ctx.scale(sc, sc)
    # Subtle comic star burst behind text
    draw_impact_burst(ctx, 0, -14, r_outer=size * 1.65, r_inner=size * 0.95, spikes=9, color=CRIMSON, rot=0.15)
    ctx.select_font_face("Inter Display", cairo.FONT_SLANT_ITALIC, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(size)
    ext = ctx.text_extents(text)
    tx = -(ext.width / 2.0 + ext.x_bearing)
    ty = -(ext.height / 2.0 + ext.y_bearing) - 10
    # Drop shadow
    ctx.move_to(tx + 6, ty + 6)
    ctx.text_path(text)
    ctx.set_source_rgba(0.05, 0.04, 0.04, 0.65)
    ctx.fill()
    # Thick outline + vibrant fill
    ctx.move_to(tx, ty)
    ctx.text_path(text)
    ctx.set_source_rgb(*INK)
    ctx.set_line_width(13.0)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND)
    ctx.stroke_preserve()
    ctx.set_source_rgb(*c_rgb)
    ctx.fill()
    ctx.restore()


def draw_karaoke_caption(ctx, text, t, start, end, word_timings=None):
    """Gold active-word-pop karaoke caption bar synced to exact per-word acoustic timestamps."""
    if word_timings:
        words = [wt["w"] for wt in word_timings]
        active_idx = 0
        for i, wt in enumerate(word_timings):
            if t >= float(wt["start"]):
                active_idx = i
            if float(wt["start"]) <= t < float(wt["end"]):
                active_idx = i
                break
    else:
        if not text:
            return
        words = text.split()
        if not words:
            return
        u = clamp((t - start) / max(1e-4, end - start))
        active_idx = min(len(words) - 1, int(u * len(words)))

    if not words:
        return

    base_size = 48
    pop_size = 56
    ctx.select_font_face("Inter Display", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)

    # Measure total width to center cleanly
    widths = []
    space_w = 13.0
    for i, w_str in enumerate(words):
        ctx.set_font_size(pop_size if i == active_idx else base_size)
        widths.append(ctx.text_extents(w_str).x_advance)
    total_w = sum(widths) + space_w * (len(words) - 1)

    # Scale down slightly if line is very long so it never clips 1920px margins
    max_w = W - 160
    fit_scale = min(1.0, max_w / max(1.0, total_w))

    ctx.save()
    ctx.translate(W / 2.0, H - 54)
    ctx.scale(fit_scale, fit_scale)
    cur_x = -total_w / 2.0

    for i, w_str in enumerate(words):
        is_act = (i == active_idx)
        sz = pop_size if is_act else base_size
        ctx.set_font_size(sz)
        wy = -5.0 if is_act else 0.0
        ctx.move_to(cur_x, wy)
        ctx.text_path(w_str)
        ctx.set_source_rgb(*INK)
        ctx.set_line_width(11.0 if is_act else 9.0)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        ctx.stroke_preserve()
        if is_act:
            ctx.set_source_rgb(1.0, 0.88, 0.24)  # Glowing gold active word
        else:
            ctx.set_source_rgb(*WHITE)
        ctx.fill()
        cur_x += widths[i] + space_w

    ctx.restore()
