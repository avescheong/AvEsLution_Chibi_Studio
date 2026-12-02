"""AvEsLuTion What-If-Born Engine: Core Vector, Color, Motion & UI Primitives."""
import math
import cairo
import cv2
import numpy as np

W, H = 1920, 1080
FPS = 30

# Named RGB palette registry (0.0 - 1.0 floats)
PALETTE = {
    "ink": (0.12, 0.10, 0.10),
    "white": (0.98, 0.97, 0.95),
    "cream": (0.96, 0.93, 0.86),
    "cream_dark": (0.87, 0.82, 0.72),
    "gold": (0.88, 0.69, 0.27),
    "gold_light": (0.98, 0.85, 0.45),
    "gold_dark": (0.68, 0.49, 0.16),
    "bronze": (0.78, 0.56, 0.26),
    "bronze_dark": (0.58, 0.39, 0.16),
    "crimson": (0.75, 0.17, 0.17),
    "crimson_dark": (0.52, 0.10, 0.10),
    "stamp_red": (0.76, 0.12, 0.12),
    "check_green": (0.18, 0.64, 0.33),
    "skin_hero": (0.91, 0.73, 0.57),
    "skin_hero_shade": (0.78, 0.58, 0.43),
    "skin_light": (0.95, 0.81, 0.68),
    "skin_light_shade": (0.83, 0.66, 0.52),
    "skin_tan": (0.84, 0.64, 0.48),
    "skin_tan_shade": (0.70, 0.50, 0.36),
    "skin_deep": (0.52, 0.35, 0.24),
    "skin_deep_shade": (0.38, 0.24, 0.16),
    "teal_mystic": (0.24, 0.82, 0.82),
    "blue_royal": (0.20, 0.38, 0.65),
    "blue_royal_dark": (0.13, 0.25, 0.46),
    "slate": (0.36, 0.42, 0.50),
    "slate_dark": (0.22, 0.26, 0.34),
}

INK = PALETTE["ink"]
WHITE = PALETTE["white"]
CREAM = PALETTE["cream"]
GOLD = PALETTE["gold"]
GOLD_LIGHT = PALETTE["gold_light"]
BRONZE = PALETTE["bronze"]
CRIMSON = PALETTE["crimson"]
STAMP_RED = PALETTE["stamp_red"]
CHECK_GREEN = PALETTE["check_green"]


def resolve_color(val, default=INK):
    """Resolve a named palette color, #RRGGBB hex string, or RGB/RGBA tuple."""
    if val is None:
        return None
    if isinstance(val, str):
        key = val.strip().lower()
        if key in PALETTE:
            return PALETTE[key]
        if key.startswith("#") and len(key) in (7, 9):
            r = int(key[1:3], 16) / 255.0
            g = int(key[3:5], 16) / 255.0
            b = int(key[5:7], 16) / 255.0
            if len(key) == 9:
                a = int(key[7:9], 16) / 255.0
                return (r, g, b, a)
            return (r, g, b)
        return default
    if isinstance(val, (list, tuple)) and len(val) in (3, 4):
        return tuple(float(c) for c in val)
    return default


def clamp(v, lo=0.0, hi=1.0):
    return max(lo, min(hi, v))


def lerp(a, b, t):
    return a + (b - a) * t


def ease_out_cubic(t):
    t = clamp(t)
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_cubic(t):
    t = clamp(t)
    return 4 * t * t * t if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2


def spring_pop(t, overshoot=1.15):
    t = clamp(t)
    if t <= 0:
        return 0.0
    if t >= 1:
        return 1.0
    return 1.0 - math.exp(-7.5 * t) * math.cos(t * math.pi * 2.4) * (overshoot - 0.15)


def stamp_scale(t):
    """Slams from 1.65 down to 1.0 in ~0.2s."""
    t = clamp(t)
    if t < 0.75:
        u = t / 0.75
        return lerp(1.65, 0.95, u * u)
    u = (t - 0.75) / 0.25
    return lerp(0.95, 1.0, ease_out_cubic(u))


def shake_offset(frame_idx, trigger_frame, duration=6, amp=13.0):
    dt = frame_idx - trigger_frame
    if 0 <= dt < duration:
        decay = 1.0 - dt / float(duration)
        return math.sin(dt * 3.7) * amp * decay, math.cos(dt * 5.1) * amp * decay
    return 0.0, 0.0


def rounded_rect(ctx, x, y, w, h, r):
    r = min(r, w / 2.0, h / 2.0)
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    ctx.close_path()


def fill_stroke(ctx, fill_rgb, stroke_rgb=INK, lw=4.0, alpha=1.0):
    if fill_rgb is not None:
        if len(fill_rgb) == 4:
            ctx.set_source_rgba(*fill_rgb)
        else:
            ctx.set_source_rgba(*fill_rgb, alpha)
        ctx.fill_preserve()
    if stroke_rgb is not None and lw > 0:
        if len(stroke_rgb) == 4:
            ctx.set_source_rgba(*stroke_rgb)
        else:
            ctx.set_source_rgba(*stroke_rgb, alpha)
        ctx.set_line_width(lw)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.stroke()
    else:
        ctx.new_path()


def draw_text_outlined(ctx, text, x, y, size=48, color=WHITE, outline=INK,
                       outline_w=7.0, family="Inter Display", bold=True,
                       italic=False, align="center", alpha=1.0):
    slant = cairo.FONT_SLANT_ITALIC if italic else cairo.FONT_SLANT_NORMAL
    weight = cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL
    ctx.select_font_face(family, slant, weight)
    ctx.set_font_size(size)
    ext = ctx.text_extents(text)
    if align == "center":
        tx = x - (ext.width / 2.0 + ext.x_bearing)
    elif align == "right":
        tx = x - (ext.width + ext.x_bearing)
    else:
        tx = x - ext.x_bearing
    ctx.save()
    ctx.move_to(tx, y)
    ctx.text_path(text)
    if outline is not None and outline_w > 0:
        ctx.set_source_rgba(*outline, alpha)
        ctx.set_line_width(outline_w)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        ctx.stroke_preserve()
    ctx.set_source_rgba(*color, alpha)
    ctx.fill()
    ctx.restore()
    return ext.width, ext.height


def draw_callout_label(ctx, main_text, sub_text, x, y, t_prog=1.0,
                       tilt_deg=-3.0, arrow_to=None, align="center",
                       main_size=64, sub_size=34):
    """Bold uppercase display label + tilted italic parenthetical + draw-on Bezier arrow."""
    s = spring_pop(t_prog)
    if s <= 0.01:
        return
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(math.radians(tilt_deg))
    ctx.scale(s, s)
    draw_text_outlined(ctx, main_text, 0, 0, size=main_size, color=WHITE,
                       outline=INK, outline_w=9.0, family="Inter Display",
                       bold=True, align=align)
    if sub_text:
        draw_text_outlined(ctx, sub_text, 0, 44, size=sub_size, color=(0.95, 0.93, 0.85),
                           outline=INK, outline_w=6.0, family="Inter Display",
                           bold=False, italic=True, align=align)
    ctx.restore()

    if arrow_to is not None and t_prog > 0.15:
        ap = clamp((t_prog - 0.15) / 0.5)
        ax0 = x + (10 if arrow_to[0] > x else -10)
        ay0 = y + (56 if sub_text else 18)
        ax1, ay1 = arrow_to
        mx = (ax0 + ax1) * 0.5 + (40 if ay1 > ay0 else -40)
        my = (ay0 + ay1) * 0.5 - 35
        steps = max(4, int(24 * ap))
        pts = []
        for i in range(steps + 1):
            u = i / 24.0
            px = (1 - u) ** 2 * ax0 + 2 * (1 - u) * u * mx + u * u * ax1
            py = (1 - u) ** 2 * ay0 + 2 * (1 - u) * u * my + u * u * ay1
            pts.append((px, py))
        ctx.save()
        ctx.move_to(*pts[0])
        for p in pts[1:]:
            ctx.line_to(*p)
        ctx.set_source_rgba(*INK, 0.9)
        ctx.set_line_width(9.0)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.stroke_preserve()
        ctx.set_source_rgba(*WHITE, 0.98)
        ctx.set_line_width(4.5)
        ctx.stroke()
        if len(pts) >= 2:
            p_end, p_prev = pts[-1], pts[-2]
            ang = math.atan2(p_end[1] - p_prev[1], p_end[0] - p_prev[0])
            for side in (-1, 1):
                hx = p_end[0] - 18 * math.cos(ang + side * 0.55)
                hy = p_end[1] - 18 * math.sin(ang + side * 0.55)
                ctx.move_to(*p_end)
                ctx.line_to(hx, hy)
            ctx.set_source_rgba(*INK, 0.9)
            ctx.set_line_width(8.0)
            ctx.stroke_preserve()
            ctx.set_source_rgba(*WHITE, 0.98)
            ctx.set_line_width(4.0)
            ctx.stroke()
        ctx.restore()


def draw_ink_stamp(ctx, text, cx, cy, t_prog=1.0, angle_deg=-8.5,
                   color=STAMP_RED, size=58):
    """Slammed rubber ink stamp with translucent cream backing and double border."""
    if t_prog <= 0:
        return
    color = resolve_color(color, STAMP_RED)
    sc = stamp_scale(t_prog)
    alpha = clamp(t_prog * 4.0)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(math.radians(angle_deg))
    ctx.scale(sc, sc)
    ctx.select_font_face("Inter Display", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(size)
    ext = ctx.text_extents(text)
    pad_x, pad_y = 32, 20
    bw, bh = ext.width + pad_x * 2, ext.height + pad_y * 2
    rounded_rect(ctx, -bw / 2, -bh / 2, bw, bh, 8)
    ctx.set_source_rgba(0.98, 0.95, 0.90, 0.76 * alpha)
    ctx.fill()
    rounded_rect(ctx, -bw / 2, -bh / 2, bw, bh, 8)
    ctx.set_source_rgba(*color, 0.92 * alpha)
    ctx.set_line_width(7.0)
    ctx.stroke()
    rounded_rect(ctx, -bw / 2 + 8, -bh / 2 + 8, bw - 16, bh - 16, 4)
    ctx.set_source_rgba(*color, 0.65 * alpha)
    ctx.set_line_width(2.5)
    ctx.stroke()
    tx = -(ext.width / 2.0 + ext.x_bearing)
    ty = -(ext.height / 2.0 + ext.y_bearing)
    ctx.move_to(tx, ty)
    ctx.set_source_rgba(*color, 0.95 * alpha)
    ctx.show_text(text)
    ctx.restore()


def draw_cream_card(ctx, cx, cy, w, h, title, lines=None, checks=None,
                    tilt_deg=-1.5, t_prog=1.0):
    """Cream paper card with crimson header rule and optional animated checkboxes."""
    s = spring_pop(t_prog)
    if s <= 0.01:
        return
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(math.radians(tilt_deg))
    ctx.scale(s, s)
    rounded_rect(ctx, -w / 2 + 12, -h / 2 + 14, w, h, 14)
    ctx.set_source_rgba(0.05, 0.04, 0.04, 0.35)
    ctx.fill()
    rounded_rect(ctx, -w / 2, -h / 2, w, h, 14)
    fill_stroke(ctx, CREAM, INK, 4.5)
    draw_text_outlined(ctx, title, 0, -h / 2 + 64, size=34, color=(0.55, 0.14, 0.12),
                       outline=None, outline_w=0, family="DejaVu Serif", bold=True)
    ctx.move_to(-w / 2 + 48, -h / 2 + 86)
    ctx.line_to(w / 2 - 48, -h / 2 + 86)
    ctx.set_source_rgb(0.72, 0.22, 0.18)
    ctx.set_line_width(3.0)
    ctx.stroke()

    if lines:
        y0 = -h / 2 + 152
        step = min(84, (h - 140) / max(1, len(lines)))
        for idx, line in enumerate(lines):
            ly = y0 + idx * step
            if checks is not None and idx < len(checks):
                bx, by = -w / 2 + 64, ly - 32
                rounded_rect(ctx, bx, by, 38, 38, 6)
                fill_stroke(ctx, (1.0, 0.99, 0.96), INK, 3.0)
                if checks[idx] > 0:
                    cp = clamp(checks[idx])
                    ctx.save()
                    ctx.set_source_rgb(*CHECK_GREEN)
                    ctx.set_line_width(6.5)
                    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
                    ctx.set_line_join(cairo.LINE_JOIN_ROUND)
                    ctx.move_to(bx + 7, by + 20)
                    ctx.line_to(bx + 16, by + 30)
                    if cp > 0.4:
                        ctx.line_to(bx + 34, by + 7)
                    ctx.stroke()
                    ctx.restore()
                draw_text_outlined(ctx, line, bx + 58, ly, size=36, color=INK,
                                   outline=None, outline_w=0, family="Inter Display",
                                   bold=True, align="left")
            else:
                draw_text_outlined(ctx, line, 0, ly, size=38, color=INK,
                                   outline=None, outline_w=0, family="Inter Display",
                                   bold=True, align="center")
    ctx.restore()


def draw_icon_card(ctx, cx, cy, label, icon_type="armor", badge="x",
                   t_prog=1.0, tilt_deg=-4.0):
    """Pop-in cream icon card with red X or green checkmark badge."""
    s = spring_pop(t_prog)
    if s <= 0.01:
        return
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(math.radians(tilt_deg))
    ctx.scale(s, s)
    rounded_rect(ctx, -125 + 8, -145 + 10, 250, 290, 16)
    ctx.set_source_rgba(0, 0, 0, 0.25)
    ctx.fill()
    rounded_rect(ctx, -125, -145, 250, 290, 16)
    fill_stroke(ctx, CREAM, INK, 4.5)
    if icon_type == "armor":
        ctx.move_to(-48, -68); ctx.line_to(48, -68); ctx.line_to(38, 28); ctx.line_to(-38, 28)
        ctx.close_path()
        fill_stroke(ctx, BRONZE, INK, 3.8)
    elif icon_type == "spear":
        ctx.save()
        ctx.rotate(0.55)
        ctx.rectangle(-5, -62, 10, 130)
        fill_stroke(ctx, (0.50, 0.34, 0.16), INK, 3.0)
        ctx.move_to(0, -96); ctx.line_to(16, -58); ctx.line_to(-16, -58); ctx.close_path()
        fill_stroke(ctx, (0.86, 0.90, 0.95), INK, 3.0)
        ctx.restore()
    elif icon_type == "crown":
        ctx.move_to(-52, 18); ctx.line_to(-58, -42); ctx.line_to(-22, -10)
        ctx.line_to(0, -54); ctx.line_to(22, -10); ctx.line_to(58, -42); ctx.line_to(52, 18)
        ctx.close_path()
        fill_stroke(ctx, GOLD, INK, 3.8)
    elif icon_type == "sword":
        ctx.save()
        ctx.rotate(0.65)
        ctx.rectangle(-8, -82, 16, 108)
        fill_stroke(ctx, (0.86, 0.90, 0.95), INK, 3.2)
        ctx.rectangle(-30, 22, 60, 14)
        fill_stroke(ctx, GOLD, INK, 3.0)
        ctx.rectangle(-7, 36, 14, 34)
        fill_stroke(ctx, (0.45, 0.28, 0.14), INK, 3.0)
        ctx.restore()
    else:
        ctx.arc(0, -18, 44, 0, math.pi * 2)
        fill_stroke(ctx, GOLD_LIGHT, INK, 3.8)

    draw_text_outlined(ctx, label, 0, 108, size=32, color=INK,
                       outline=None, outline_w=0, family="Inter Display", bold=True)
    if badge == "x":
        ctx.arc(106, -124, 34, 0, math.pi * 2)
        fill_stroke(ctx, STAMP_RED, INK, 4.0)
        ctx.set_source_rgb(*WHITE)
        ctx.set_line_width(8.0)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.move_to(93, -137); ctx.line_to(119, -111)
        ctx.move_to(119, -137); ctx.line_to(93, -111)
        ctx.stroke()
    elif badge == "check":
        ctx.arc(106, -124, 34, 0, math.pi * 2)
        fill_stroke(ctx, CHECK_GREEN, INK, 4.0)
        ctx.set_source_rgb(*WHITE)
        ctx.set_line_width(8.0)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.move_to(92, -122); ctx.line_to(102, -110); ctx.line_to(122, -136)
        ctx.stroke()
    ctx.restore()


def draw_meter(ctx, x, y, w, h, label, progress, fill_color=CRIMSON):
    """Animated live meter bar (e.g. RAGE: MAX, POWER, LOYALTY)."""
    fill_color = resolve_color(fill_color, CRIMSON)
    rounded_rect(ctx, x, y, w, h, 12)
    fill_stroke(ctx, (0.14, 0.12, 0.12), INK, 4.5)
    inner_w = max(24.0, (w - 16) * clamp(progress))
    rounded_rect(ctx, x + 8, y + 8, inner_w, h - 16, 8)
    fill_stroke(ctx, fill_color, None, 0)
    draw_text_outlined(ctx, label, x + 8, y - 24, size=36, color=WHITE,
                       outline=INK, outline_w=7.0, align="left")


def draw_sparkle(ctx, x, y, r=24, color=WHITE, rot=0.0):
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot)
    ctx.move_to(0, -r)
    for i in range(4):
        a1 = i * math.pi / 2 + math.pi / 4
        a2 = (i + 1) * math.pi / 2
        ctx.line_to(math.sin(a1) * r * 0.28, -math.cos(a1) * r * 0.28)
        ctx.line_to(math.sin(a2) * r, -math.cos(a2) * r)
    ctx.close_path()
    fill_stroke(ctx, resolve_color(color, WHITE), INK, 2.5)
    ctx.restore()


def draw_impact_burst(ctx, cx, cy, r_outer=180, r_inner=80, spikes=11,
                      color=(1.0, 0.96, 0.82), rot=0.0):
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    for i in range(spikes * 2):
        ang = i * math.pi / spikes
        rad = r_outer if i % 2 == 0 else r_inner
        px, py = math.cos(ang) * rad, math.sin(ang) * rad
        if i == 0:
            ctx.move_to(px, py)
        else:
            ctx.line_to(px, py)
    ctx.close_path()
    fill_stroke(ctx, resolve_color(color, (1.0, 0.96, 0.82)), INK, 4.0)
    ctx.restore()


def draw_location_tag(ctx, text):
    ctx.save()
    ctx.select_font_face("DejaVu Serif", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(20)
    ext = ctx.text_extents(text)
    pw, ph = ext.width + 44, 44
    x, y = W - pw - 36, 28
    rounded_rect(ctx, x, y, pw, ph, 6)
    fill_stroke(ctx, (0.10, 0.09, 0.11, 0.85), (0.85, 0.78, 0.62), 2.0)
    draw_text_outlined(ctx, text, x + pw / 2, y + 29, size=20, color=(0.95, 0.91, 0.80),
                       outline=None, outline_w=0, family="DejaVu Serif", bold=True)
    ctx.restore()


def draw_caption_bar(ctx, text):
    """Optional burned-in bottom-center subtitle for muted mobile retention."""
    if not text:
        return
    draw_text_outlined(ctx, text, W / 2, H - 56, size=42, color=WHITE,
                       outline=INK, outline_w=9.0, family="Inter Display", bold=True)


def draw_greek_meander(ctx, x, y, w, h=42):
    ctx.save()
    ctx.rectangle(x, y, w, h)
    fill_stroke(ctx, (0.88, 0.80, 0.58), INK, 3.0)
    step = 48
    ctx.set_source_rgb(0.18, 0.25, 0.34)
    ctx.set_line_width(4.5)
    for sx in range(int(x) + 8, int(x + w) - step, step):
        ctx.move_to(sx, y + h - 8)
        ctx.line_to(sx, y + 8)
        ctx.line_to(sx + 34, y + 8)
        ctx.line_to(sx + 34, y + h - 10)
        ctx.line_to(sx + 16, y + h - 10)
        ctx.line_to(sx + 16, y + 18)
        ctx.line_to(sx + 26, y + 18)
        ctx.stroke()
    ctx.restore()


def draw_torch(ctx, x, y, t_sec, scale=1.0):
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(scale, scale)
    ctx.rectangle(-9, 0, 18, 170)
    fill_stroke(ctx, (0.48, 0.35, 0.20), INK, 3.5)
    ctx.move_to(-32, -8); ctx.line_to(32, -8); ctx.line_to(18, 22); ctx.line_to(-18, 22)
    ctx.close_path()
    fill_stroke(ctx, (0.58, 0.44, 0.24), INK, 3.5)
    flicker = 1.0 + 0.08 * math.sin(t_sec * 14.0) + 0.05 * math.cos(t_sec * 23.0)
    pat = cairo.RadialGradient(0, -45, 10, 0, -45, 130 * flicker)
    pat.add_color_stop_rgba(0, 1.0, 0.72, 0.22, 0.42)
    pat.add_color_stop_rgba(1, 1.0, 0.45, 0.05, 0.0)
    ctx.set_source(pat)
    ctx.arc(0, -45, 130 * flicker, 0, math.pi * 2)
    ctx.fill()
    sway = math.sin(t_sec * 9.0) * 6.0
    ctx.move_to(0, -10)
    ctx.curve_to(-36, -24, -28, -75, sway, -105 * flicker)
    ctx.curve_to(28, -75, 36, -24, 0, -10)
    fill_stroke(ctx, (0.96, 0.50, 0.12), INK, 3.0)
    ctx.move_to(0, -12)
    ctx.curve_to(-18, -22, -14, -55, sway * 0.6, -74 * flicker)
    ctx.curve_to(14, -55, 18, -22, 0, -12)
    fill_stroke(ctx, (1.0, 0.88, 0.36), None, 0)
    ctx.restore()


def draw_flames_row(ctx, t_sec, y_base=H + 20, count=6):
    for i in range(count):
        fx = 160 + i * (W - 320) / max(1, count - 1)
        fh = 190 + 45 * math.sin(t_sec * 10.0 + i * 1.4)
        sway = math.sin(t_sec * 7.5 + i) * 18
        ctx.move_to(fx - 95, y_base + 10)
        ctx.curve_to(fx - 110, y_base - fh * 0.5, fx - 35, y_base - fh * 0.8, fx + sway, y_base - fh)
        ctx.curve_to(fx + 35, y_base - fh * 0.8, fx + 110, y_base - fh * 0.5, fx + 95, y_base + 10)
        ctx.close_path()
        fill_stroke(ctx, (0.96, 0.48, 0.12), INK, 3.5)
        ctx.move_to(fx - 52, y_base + 10)
        ctx.curve_to(fx - 50, y_base - fh * 0.35, fx - 18, y_base - fh * 0.55, fx + sway * 0.5, y_base - fh * 0.68)
        ctx.curve_to(fx + 18, y_base - fh * 0.55, fx + 50, y_base - fh * 0.35, fx + 52, y_base + 10)
        ctx.close_path()
        fill_stroke(ctx, (1.0, 0.86, 0.34), None, 0)


def draw_vignette(ctx, strength=0.16):
    pat = cairo.RadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.72)
    pat.add_color_stop_rgba(0, 0, 0, 0, 0.0)
    pat.add_color_stop_rgba(1, 0.05, 0.03, 0.02, strength)
    ctx.set_source(pat)
    ctx.rectangle(0, 0, W, H)
    ctx.fill()


def surface_to_bgr(surface):
    buf = surface.get_data()
    arr = np.ndarray(shape=(H, W, 4), dtype=np.uint8, buffer=buf)
    return arr[:, :, :3].copy()


def blur_surface(surface, ksize=21, sigma=9.5):
    buf = np.ndarray(shape=(H, W, 4), dtype=np.uint8, buffer=surface.get_data()).copy()
    blurred = cv2.GaussianBlur(buf, (ksize, ksize), sigma)
    out = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    np.copyto(np.ndarray(shape=(H, W, 4), dtype=np.uint8, buffer=out.get_data()), blurred)
    out.mark_dirty()
    return out


def mean_luminance(surface):
    """Compute BT.709 mean luminance (0.0-1.0) of a Cairo surface."""
    bgr = surface_to_bgr(surface).astype(np.float32) / 255.0
    lum = 0.0722 * bgr[:, :, 0] + 0.7152 * bgr[:, :, 1] + 0.2126 * bgr[:, :, 2]
    return float(lum.mean())
