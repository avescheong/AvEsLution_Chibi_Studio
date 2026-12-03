"""AvEsLuTion Tier 2 Visual FX: Anime Chibi Emotes & 3-Plane Foreground Parallax Atmosphere."""
import math
import cairo
from primitives import W, H, INK, WHITE, GOLD_LIGHT, CRIMSON, fill_stroke, draw_sparkle, draw_text_outlined


def draw_chibi_emote(ctx, emote_type, x, y, t_sec=0.0, scale=1.0):
    """Draw animated anime-style chibi reaction emotes near a character's head."""
    if not emote_type:
        return
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(scale, scale)

    if emote_type == "sweat":
        # Sliding, pulsing anime blue sweat drop
        drop_y = (t_sec * 38.0) % 26.0
        sc = 1.0 + 0.08 * math.sin(t_sec * 10.0)
        ctx.translate(0, drop_y)
        ctx.scale(sc, sc)
        ctx.move_to(0, -34)
        ctx.curve_to(-22, -4, -24, 24, 0, 26)
        ctx.curve_to(24, 24, 22, -4, 0, -34)
        ctx.close_path()
        fill_stroke(ctx, (0.50, 0.84, 1.0), INK, 4.0)
        ctx.arc(-6, 4, 5.5, 0, math.pi * 2)
        fill_stroke(ctx, WHITE, None, 0)

    elif emote_type == "anger":
        # Throbbing crimson 4-arc anime anger vein pop
        pulse = 1.0 + 0.16 * abs(math.sin(t_sec * 12.0))
        ctx.scale(pulse, pulse)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        for ang in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
            ctx.save()
            ctx.rotate(ang)
            ctx.move_to(8, -26)
            ctx.curve_to(8, -10, 10, -8, 26, -8)
            ctx.set_source_rgb(*INK); ctx.set_line_width(11.0); ctx.stroke_preserve()
            ctx.set_source_rgb(0.92, 0.16, 0.22); ctx.set_line_width(5.5); ctx.stroke()
            ctx.restore()

    elif emote_type == "sparkle":
        # Three orbiting golden chibi joy/smug stars
        for i, (ox, oy, r) in enumerate(((-28, -18, 24), (24, -34, 18), (32, 16, 15))):
            pulse = 0.78 + 0.28 * math.sin(t_sec * 8.0 + i * 2.1)
            draw_sparkle(ctx, ox, oy, r * pulse, GOLD_LIGHT, rot=t_sec * 2.2 + i)

    elif emote_type == "shock":
        # Jagged anime shock lightning bursts radiating outward
        pulse = 1.0 + 0.12 * math.sin(t_sec * 18.0)
        ctx.scale(pulse, pulse)
        for ang in (-0.9, -0.35, 0.25):
            ctx.save()
            ctx.rotate(ang)
            ctx.move_to(0, -18); ctx.line_to(14, -46); ctx.line_to(4, -50); ctx.line_to(22, -82)
            ctx.set_source_rgb(*INK); ctx.set_line_width(10.0); ctx.stroke_preserve()
            ctx.set_source_rgb(1.0, 0.92, 0.32); ctx.set_line_width(5.0); ctx.stroke()
            ctx.restore()

    elif emote_type == "question":
        # Bouncing tilted question mark
        bob = math.sin(t_sec * 7.0) * 8.0
        ctx.translate(0, bob)
        ctx.rotate(math.radians(8.0 * math.sin(t_sec * 4.0)))
        draw_text_outlined(ctx, "?", 0, 18, size=72, color=GOLD_LIGHT, outline=INK, outline_w=10.0)

    elif emote_type == "heart":
        # Pulsing crimson-pink anime heart
        pulse = 1.0 + 0.14 * abs(math.sin(t_sec * 6.5))
        ctx.scale(pulse, pulse)
        ctx.move_to(0, 18)
        ctx.curve_to(-28, -2, -26, -28, -12, -28)
        ctx.curve_to(-4, -28, 0, -20, 0, -16)
        ctx.curve_to(0, -20, 4, -28, 12, -28)
        ctx.curve_to(26, -28, 28, -2, 0, 18)
        ctx.close_path()
        fill_stroke(ctx, (0.94, 0.24, 0.42), INK, 4.5)

    ctx.restore()


def draw_fg_parallax(ctx, mode, t_sec, pan_x=0.0):
    """
    3-Plane True Parallax Foreground Layer (moves 1.4x faster than midground set)
    adding rich depth & living atmosphere without obstructing center characters.
    """
    if not mode:
        return
    px = pan_x * 1.4
    ctx.save()

    if mode == "clouds":
        # Drifting luminous foreground clouds along bottom & top edges
        for i, (bx, by, sc, spd) in enumerate((
            (180, 1020, 1.25, 28), (740, 1055, 1.05, 22), (1460, 1030, 1.30, 26),
            (1840, 1010, 1.10, 24), (220, 95, 0.72, 16), (1720, 105, 0.78, 18)
        )):
            cx = (bx + t_sec * spd + px) % (W + 360) - 180
            ctx.set_source_rgba(1.0, 0.98, 0.92, 0.52)
            for dx, dy, r in ((-75, 12, 54), (0, -12, 72), (78, 12, 52)):
                ctx.arc(cx + dx * sc, by + dy * sc, r * sc, 0, math.pi * 2)
                ctx.fill()

    elif mode == "petals":
        # Drifting pink peach-blossom petals sweeping across foreground
        for i in range(18):
            cx = (i * 157 + t_sec * (72 + (i % 4) * 18) + px) % (W + 160) - 80
            cy = (i * 93 + t_sec * (46 + (i % 3) * 14) + math.sin(t_sec * 2.4 + i) * 28) % (H + 100) - 50
            rot = t_sec * (1.8 + (i % 3) * 0.5) + i
            ctx.save()
            ctx.translate(cx, cy)
            ctx.rotate(rot)
            ctx.scale(1.0, 0.55)
            ctx.arc(0, 0, 12 + (i % 6), 0, math.pi * 2)
            ctx.set_source_rgba(1.0, 0.68, 0.78, 0.72)
            ctx.fill()
            ctx.restore()

    elif mode == "bubbles":
        # Rising translucent underwater bubbles in Dragon Palace
        for i in range(20):
            bx = (i * 139 + math.sin(t_sec * 2.1 + i) * 22 + px) % W
            by = H - ((i * 89 + t_sec * (85 + (i % 5) * 18)) % (H + 120)) + 60
            r = 8 + (i % 4) * 5
            ctx.arc(bx, by, r, 0, math.pi * 2)
            ctx.set_source_rgba(0.80, 0.98, 1.0, 0.32)
            ctx.fill_preserve()
            ctx.set_source_rgba(1.0, 1.0, 1.0, 0.65)
            ctx.set_line_width(2.0)
            ctx.stroke()

    elif mode == "embers":
        # Rising glowing battle sparks / embers
        for i in range(24):
            ex = (i * 173 + math.sin(t_sec * 3.5 + i) * 35 + px) % W
            ey = H - ((i * 107 + t_sec * (135 + (i % 5) * 24)) % (H + 100)) + 50
            r = 4 + (i % 5) * 1.6
            ctx.arc(ex, ey, r, 0, math.pi * 2)
            ctx.set_source_rgba(1.0, 0.76, 0.24, 0.78)
            ctx.fill()

    elif mode == "speedlines":
        # Dynamic radial anime speedlines framing high-speed leaps & impacts
        ctx.translate(W / 2, H / 2)
        rot_jit = math.sin(t_sec * 30.0) * 0.04
        for i in range(36):
            ang = i * (2 * math.pi / 36.0) + rot_jit
            r0 = 560 + (i % 3) * 85
            r1 = 1200
            ctx.move_to(math.cos(ang - 0.012) * r1, math.sin(ang - 0.012) * r1)
            ctx.line_to(math.cos(ang) * r0, math.sin(ang) * r0)
            ctx.line_to(math.cos(ang + 0.012) * r1, math.sin(ang + 0.012) * r1)
            ctx.close_path()
            ctx.set_source_rgba(1.0, 1.0, 1.0, 0.36)
            ctx.fill()

    ctx.restore()
