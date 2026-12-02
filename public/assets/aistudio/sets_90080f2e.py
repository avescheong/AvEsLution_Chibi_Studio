"""AvEsLuTion What-If-Born Engine: Blurred Parallax Sets, Sunbursts & Multi-Note Corkboard."""
import math
import cairo
from primitives import (
    W, H, INK, WHITE, CREAM, GOLD, GOLD_LIGHT, CRIMSON, CHECK_GREEN,
    rounded_rect, fill_stroke, draw_greek_meander, draw_text_outlined,
    draw_torch, spring_pop, blur_surface, mean_luminance
)


def _surf():
    return cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)


def build_cliffs_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.42, 0.68, 0.92)
    pat.add_color_stop_rgb(0.58, 0.85, 0.90, 0.96)
    pat.add_color_stop_rgb(1.0, 0.96, 0.88, 0.72)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    ctx.arc(1480, 250, 115, 0, math.pi * 2); fill_stroke(ctx, (1.0, 0.96, 0.80), None, 0)
    for cx, cy, sc in ((320, 210, 1.0), (960, 170, 0.85), (1680, 340, 0.75)):
        ctx.set_source_rgba(1.0, 0.99, 0.97, 0.85)
        for dx, dy, r in ((-60, 10, 44), (0, -8, 56), (62, 10, 42)):
            ctx.arc(cx + dx * sc, cy + dy * sc, r * sc, 0, math.pi * 2); ctx.fill()
    ctx.rectangle(0, 620, W, 240); fill_stroke(ctx, (0.28, 0.56, 0.78), None, 0)
    ctx.move_to(0, 560); ctx.line_to(480, 540); ctx.line_to(720, 690); ctx.line_to(0, 820); ctx.close_path()
    fill_stroke(ctx, (0.76, 0.68, 0.54), INK, 2.5)
    ctx.rectangle(160, 455, 220, 90); fill_stroke(ctx, (0.94, 0.91, 0.84), INK, 2.5)
    ctx.move_to(140, 455); ctx.line_to(270, 400); ctx.line_to(400, 455); ctx.close_path()
    fill_stroke(ctx, GOLD, INK, 2.5)
    ctx.rectangle(0, 790, W, 290); fill_stroke(ctx, (0.82, 0.72, 0.52), INK, 3.0)
    return blur_surface(s, 23, 10.5)


def build_fortress_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.58, 0.34, 0.28)
    pat.add_color_stop_rgb(0.55, 0.90, 0.58, 0.32)
    pat.add_color_stop_rgb(1.0, 0.96, 0.78, 0.48)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    ctx.move_to(0, 620); ctx.curve_to(400, 460, 900, 520, 1400, 480)
    ctx.line_to(W, 560); ctx.line_to(W, H); ctx.line_to(0, H); ctx.close_path()
    fill_stroke(ctx, (0.64, 0.44, 0.32), None, 0)
    ctx.rectangle(980, 260, 860, 520); fill_stroke(ctx, (0.76, 0.68, 0.56), INK, 3.5)
    for mx in range(990, 1820, 74):
        ctx.rectangle(mx, 224, 44, 40); fill_stroke(ctx, (0.76, 0.68, 0.56), INK, 3.0)
    ctx.arc(1410, 620, 110, math.pi, 0); ctx.line_to(1520, 780); ctx.line_to(1300, 780); ctx.close_path()
    fill_stroke(ctx, (0.34, 0.24, 0.18), INK, 4.0)
    ctx.rectangle(0, 760, W, 320); fill_stroke(ctx, (0.74, 0.60, 0.42), INK, 3.0)
    return blur_surface(s, 21, 9.5)


def build_nursery_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.92, 0.80, 0.58)
    pat.add_color_stop_rgb(0.75, 0.84, 0.69, 0.46)
    pat.add_color_stop_rgb(1.0, 0.68, 0.52, 0.34)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    draw_greek_meander(ctx, 0, 0, W, 46)
    ctx.rectangle(0, 790, W, 290); fill_stroke(ctx, (0.66, 0.48, 0.30), INK, 4.0)
    ctx.rectangle(110, 300, 440, 22); fill_stroke(ctx, (0.52, 0.34, 0.18), INK, 3.5)
    for vx, vc in ((175, (0.76, 0.36, 0.20)), (265, (0.28, 0.56, 0.62)),
                   (355, (0.86, 0.66, 0.24)), (455, (0.72, 0.30, 0.28))):
        ctx.arc(vx, 258, 34, 0, math.pi * 2); fill_stroke(ctx, vc, INK, 3.0)
        ctx.rectangle(vx - 14, 204, 28, 28); fill_stroke(ctx, vc, INK, 3.0)
    rounded_rect(ctx, 1380, 175, 340, 320, 8); fill_stroke(ctx, (0.62, 0.82, 0.96), INK, 5.0)
    ctx.move_to(1550, 175); ctx.line_to(1550, 495)
    ctx.move_to(1380, 335); ctx.line_to(1720, 335)
    ctx.set_source_rgb(*INK); ctx.set_line_width(7.0); ctx.stroke()
    ctx.save(); ctx.translate(W / 2, 910); ctx.scale(1.0, 0.28)
    ctx.arc(0, 0, 460, 0, math.pi * 2); fill_stroke(ctx, (0.24, 0.56, 0.68), INK, 6.0)
    ctx.restore()
    return blur_surface(s, 17, 7.5)


def build_mystic_river_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.16, 0.26, 0.42)
    pat.add_color_stop_rgb(0.50, 0.24, 0.46, 0.58)
    pat.add_color_stop_rgb(1.0, 0.32, 0.68, 0.72)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    ctx.arc(1540, 210, 90, 0, math.pi * 2); fill_stroke(ctx, (0.94, 0.98, 0.96), None, 0)
    ctx.move_to(0, 480); ctx.line_to(520, 380); ctx.line_to(840, 560)
    ctx.line_to(1380, 420); ctx.line_to(W, 500); ctx.line_to(W, H); ctx.line_to(0, H); ctx.close_path()
    fill_stroke(ctx, (0.20, 0.32, 0.44), INK, 2.5)
    pat2 = cairo.LinearGradient(0, 640, 0, H)
    pat2.add_color_stop_rgb(0.0, 0.28, 0.78, 0.80)
    pat2.add_color_stop_rgb(1.0, 0.14, 0.48, 0.58)
    ctx.set_source(pat2); ctx.rectangle(0, 640, W, 440); ctx.fill()
    for wy in (700, 770, 860, 950):
        ctx.set_source_rgba(0.75, 0.98, 0.98, 0.35)
        ctx.rectangle(160, wy, W - 320, 12); ctx.fill()
    return blur_surface(s, 21, 9.5)


def build_camp_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.44, 0.72, 0.94)
    pat.add_color_stop_rgb(0.60, 0.84, 0.92, 0.98)
    pat.add_color_stop_rgb(1.0, 0.96, 0.90, 0.78)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    ctx.rectangle(0, 520, W, 240); fill_stroke(ctx, (0.24, 0.54, 0.78), None, 0)
    for sx, sy in ((380, 540), (1460, 520)):
        ctx.move_to(sx - 110, sy); ctx.line_to(sx + 110, sy)
        ctx.line_to(sx + 80, sy + 42); ctx.line_to(sx - 80, sy + 42); ctx.close_path()
        fill_stroke(ctx, (0.50, 0.34, 0.20), INK, 2.5)
        ctx.rectangle(sx - 56, sy - 110, 112, 95); fill_stroke(ctx, CREAM, INK, 2.5)
        ctx.rectangle(sx - 56, sy - 76, 112, 24); fill_stroke(ctx, CRIMSON, None, 0)
    ctx.rectangle(0, 720, W, 360); fill_stroke(ctx, (0.88, 0.78, 0.56), INK, 3.0)
    for tx in (180, 1620):
        ctx.move_to(tx - 130, 760); ctx.line_to(tx, 580); ctx.line_to(tx + 130, 760); ctx.close_path()
        fill_stroke(ctx, CREAM, INK, 3.0)
    return blur_surface(s, 21, 9.5)


def build_battlement_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.38, 0.62, 0.88)
    pat.add_color_stop_rgb(0.65, 0.86, 0.82, 0.72)
    pat.add_color_stop_rgb(1.0, 0.94, 0.78, 0.56)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    ctx.arc(380, 240, 105, 0, math.pi * 2); fill_stroke(ctx, (1.0, 0.95, 0.78), None, 0)
    ctx.move_to(0, 740); ctx.line_to(500, 560); ctx.line_to(1100, 680)
    ctx.line_to(1650, 540); ctx.line_to(W, 640); ctx.line_to(W, H); ctx.line_to(0, H); ctx.close_path()
    fill_stroke(ctx, (0.68, 0.58, 0.48), None, 0)
    return blur_surface(s, 23, 10.5)


def build_sunrise_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.44, 0.52, 0.76)
    pat.add_color_stop_rgb(0.45, 0.92, 0.68, 0.52)
    pat.add_color_stop_rgb(0.75, 0.98, 0.86, 0.62)
    pat.add_color_stop_rgb(1.0, 0.92, 0.80, 0.58)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    ctx.arc(W / 2, 560, 140, 0, math.pi * 2); fill_stroke(ctx, (1.0, 0.96, 0.80), None, 0)
    ctx.rectangle(0, 560, W, 240); fill_stroke(ctx, (0.40, 0.56, 0.72), None, 0)
    ctx.set_source_rgba(1.0, 0.92, 0.65, 0.48)
    for ry, rw in ((590, 260), (630, 340), (675, 220), (725, 160)):
        ctx.rectangle(W / 2 - rw / 2, ry, rw, 14); ctx.fill()
    ctx.rectangle(0, 770, W, 310); fill_stroke(ctx, (0.86, 0.74, 0.54), INK, 3.0)
    return blur_surface(s, 19, 8.5)


def build_palace_bg():
    s = _surf(); ctx = cairo.Context(s)
    pat = cairo.LinearGradient(0, 0, 0, H)
    pat.add_color_stop_rgb(0.0, 0.88, 0.82, 0.72)
    pat.add_color_stop_rgb(1.0, 0.74, 0.64, 0.50)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    draw_greek_meander(ctx, 0, 0, W, 46)
    for px in (200, 620, 1220, 1640):
        ctx.rectangle(px, 46, 95, 760); fill_stroke(ctx, (0.94, 0.90, 0.82), INK, 3.0)
    ctx.rectangle(0, 790, W, 290); fill_stroke(ctx, (0.78, 0.68, 0.54), INK, 3.5)
    return blur_surface(s, 21, 9.5)


SET_BUILDERS = {
    "cliffs": (build_cliffs_bg, "day"),
    "fortress": (build_fortress_bg, "day"),
    "troy": (build_fortress_bg, "day"),
    "nursery": (build_nursery_bg, "day"),
    "mystic_river": (build_mystic_river_bg, "night"),
    "styx": (build_mystic_river_bg, "night"),
    "camp": (build_camp_bg, "day"),
    "battlement": (build_battlement_bg, "day"),
    "sunrise": (build_sunrise_bg, "day"),
    "palace": (build_palace_bg, "day"),
}


def build_all_sets(requested_keys=None):
    keys = requested_keys or ["cliffs", "fortress", "nursery", "mystic_river", "camp", "battlement", "sunrise", "palace"]
    cache = {}
    for k in keys:
        builder, _ = SET_BUILDERS.get(k, (build_cliffs_bg, "day"))
        cache[k] = builder()
    return cache


def audit_set_luminance(cache):
    """Returns list of (key, mode, mean_lum, passed) against day>=0.45 / night>=0.32."""
    report = []
    for k, surf in cache.items():
        _, mode = SET_BUILDERS.get(k, (None, "day"))
        lum = mean_luminance(surf)
        floor = 0.32 if mode == "night" else 0.45
        report.append((k, mode, lum, lum >= floor))
    return report


def draw_sunburst_bg(ctx, t_sec, palette="orange"):
    palettes = {
        "crimson": ((0.88, 0.24, 0.14), (0.58, 0.10, 0.10)),
        "gold": ((0.99, 0.84, 0.34), (0.82, 0.52, 0.12)),
        "violet": ((0.64, 0.34, 0.84), (0.34, 0.14, 0.52)),
        "orange": ((0.98, 0.74, 0.24), (0.82, 0.36, 0.12)),
    }
    c1, c2 = palettes.get(palette, palettes["orange"])
    ctx.save()
    ctx.set_source_rgb(*c2); ctx.rectangle(0, 0, W, H); ctx.fill()
    ctx.translate(W / 2, H / 2)
    rot = t_sec * 0.22
    rays = 24
    for i in range(rays):
        a0 = rot + i * (2 * math.pi / rays)
        a1 = a0 + (math.pi / rays)
        ctx.move_to(0, 0)
        ctx.line_to(math.cos(a0) * 1400, math.sin(a0) * 1400)
        ctx.line_to(math.cos(a1) * 1400, math.sin(a1) * 1400)
        ctx.close_path()
        ctx.set_source_rgb(*c1); ctx.fill()
    pat = cairo.RadialGradient(0, 0, 20, 0, 0, 480)
    pat.add_color_stop_rgba(0, 1.0, 0.98, 0.88, 0.92)
    pat.add_color_stop_rgba(1, 1.0, 0.80, 0.30, 0.0)
    ctx.set_source(pat); ctx.arc(0, 0, 480, 0, math.pi * 2); ctx.fill()
    ctx.restore()


def draw_corkboard_scene(ctx, t_sec, notes=None, header="THINGS TO REMEMBER"):
    """Parameterized multi-note corkboard supporting 1-6 pinned notes & per-note checkmarks."""
    notes = notes or [{"title": "THE CLUE", "subtitle": "(remember this)", "pin_prog": 1.0, "checked": False, "check_prog": 0.0}]
    ctx.set_source_rgb(0.62, 0.52, 0.38); ctx.rectangle(0, 0, W, H); ctx.fill()
    draw_greek_meander(ctx, 0, 0, W, 52)
    draw_torch(ctx, 145, 590, t_sec, 1.15)
    draw_torch(ctx, W - 145, 590, t_sec + 0.7, 1.15)
    rounded_rect(ctx, 310, 120, 1300, 840, 20); fill_stroke(ctx, (0.48, 0.30, 0.14), INK, 6.0)
    rounded_rect(ctx, 344, 154, 1232, 772, 10); fill_stroke(ctx, (0.76, 0.56, 0.35), INK, 4.0)
    rounded_rect(ctx, W / 2 - 260, 96, 520, 68, 8); fill_stroke(ctx, CREAM, INK, 4.5)
    draw_text_outlined(ctx, header, W / 2, 142, size=32, color=INK,
                       outline=None, outline_w=0, family="DejaVu Serif", bold=True)

    count = len(notes)
    if count == 1:
        positions = [(W / 2, 520, 1.0)]
    elif count == 2:
        positions = [(W / 2 - 260, 520, 0.88), (W / 2 + 260, 520, 0.88)]
    elif count == 3:
        positions = [(W / 2 - 370, 520, 0.76), (W / 2, 520, 0.76), (W / 2 + 370, 520, 0.76)]
    else:
        positions = []
        for idx in range(min(count, 6)):
            row, col = divmod(idx, 3)
            positions.append((W / 2 - 360 + col * 360, 380 + row * 330, 0.62))

    for idx, note in enumerate(notes[:6]):
        nx, ny, base_sc = positions[idx]
        s = spring_pop(note.get("pin_prog", 1.0)) * base_sc
        if s <= 0.01:
            continue
        ctx.save()
        ctx.translate(nx, ny)
        ctx.rotate(math.radians(note.get("tilt_deg", -2.5 if idx % 2 == 0 else 2.0)))
        ctx.scale(s, s)
        rounded_rect(ctx, -210 + 12, -230 + 14, 420, 460, 10)
        ctx.set_source_rgba(0, 0, 0, 0.25); ctx.fill()
        rounded_rect(ctx, -210, -230, 420, 460, 10)
        fill_stroke(ctx, CREAM, INK, 4.5)
        ctx.arc(0, -196, 18, 0, math.pi * 2); fill_stroke(ctx, CRIMSON, INK, 3.5)

        # Center emblem
        ctx.save(); ctx.translate(0, -45)
        icon = note.get("icon", "target")
        if icon == "heel":
            rounded_rect(ctx, -78, -52, 156, 104, 38)
            fill_stroke(ctx, (0.91, 0.73, 0.57), INK, 4.5)
            ctx.arc(-32, 6, 34, 0, math.pi * 2)
            ctx.set_source_rgb(*CRIMSON); ctx.set_line_width(6.0); ctx.stroke()
        elif icon == "venom":
            ctx.move_to(0, -68); ctx.curve_to(-52, 0, -52, 58, 0, 58)
            ctx.curve_to(52, 58, 52, 0, 0, -68); ctx.close_path()
            fill_stroke(ctx, (0.28, 0.76, 0.36), INK, 4.5)
        else:
            ctx.arc(0, 0, 54, 0, math.pi * 2); fill_stroke(ctx, GOLD_LIGHT, INK, 4.5)
            ctx.arc(0, 0, 26, 0, math.pi * 2); fill_stroke(ctx, CRIMSON, INK, 3.5)
        ctx.restore()

        draw_text_outlined(ctx, note.get("title", "CLUE"), 0, 105, size=44, color=INK,
                           outline=None, outline_w=0, family="Inter Display", bold=True)
        if note.get("subtitle"):
            draw_text_outlined(ctx, note["subtitle"], 0, 154, size=26, color=(0.35, 0.28, 0.22),
                               outline=None, outline_w=0, family="Inter Display", bold=False, italic=True)
        if note.get("checked") and note.get("check_prog", 0.0) > 0.01:
            cs = spring_pop(note["check_prog"], 1.25)
            ctx.save(); ctx.translate(155, 165); ctx.scale(cs, cs)
            ctx.arc(0, 0, 56, 0, math.pi * 2); fill_stroke(ctx, CHECK_GREEN, INK, 5.0)
            ctx.move_to(-24, 2); ctx.line_to(-6, 22); ctx.line_to(26, -20)
            ctx.set_source_rgb(*WHITE); ctx.set_line_width(11.0)
            ctx.set_line_cap(cairo.LINE_CAP_ROUND); ctx.set_line_join(cairo.LINE_JOIN_ROUND)
            ctx.stroke(); ctx.restore()
        ctx.restore()


def draw_chapter_card(ctx, chapter_num, title, t_sec):
    pat = cairo.RadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 980)
    pat.add_color_stop_rgb(0.0, 0.30, 0.20, 0.12)
    pat.add_color_stop_rgb(1.0, 0.12, 0.08, 0.06)
    ctx.set_source(pat); ctx.rectangle(0, 0, W, H); ctx.fill()
    for px in (220, W - 300):
        ctx.rectangle(px, 0, 80, H); fill_stroke(ctx, (0.32, 0.26, 0.22), INK, 4.0)
        ctx.rectangle(px - 18, 0, 116, 46); fill_stroke(ctx, (0.38, 0.31, 0.26), INK, 3.5)
        ctx.rectangle(px - 18, H - 46, 116, 46); fill_stroke(ctx, (0.38, 0.31, 0.26), INK, 3.5)
    for i in range(28):
        ex = (i * 197 + t_sec * 42) % W
        ey = H - (i * 131 + t_sec * (55 + (i % 5) * 14)) % H
        ctx.arc(ex, ey, 3 + (i % 4), 0, math.pi * 2)
        ctx.set_source_rgba(1.0, 0.78, 0.35, 0.55); ctx.fill()
    ctx.set_source_rgb(*GOLD); ctx.set_line_width(3.0)
    ctx.move_to(W / 2 - 280, H / 2 - 66); ctx.line_to(W / 2 - 115, H / 2 - 66)
    ctx.move_to(W / 2 + 115, H / 2 - 66); ctx.line_to(W / 2 + 280, H / 2 - 66)
    ctx.stroke()
    draw_text_outlined(ctx, f"CHAPTER {chapter_num}", W / 2, H / 2 - 54, size=30,
                       color=GOLD_LIGHT, outline=None, outline_w=0, family="DejaVu Serif", bold=True)
    draw_text_outlined(ctx, title, W / 2, H / 2 + 46, size=92, color=WHITE,
                       outline=INK, outline_w=10.0, family="DejaVu Serif", bold=True)
