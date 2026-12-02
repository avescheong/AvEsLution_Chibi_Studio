"""AvEsLuTion v4.1 Asset Cleaner: Smart Chroma-Key (Green/Magenta) + Trapped-Pocket White Cleaner & Set Preprocessor."""
import argparse
import os
import cv2
import numpy as np


def _detect_key_mode(bg_bgr):
    """Auto-detect whether corner background is chroma_green, chroma_magenta, or white."""
    b, g, r = float(bg_bgr[0]), float(bg_bgr[1]), float(bg_bgr[2])
    if g > 170 and g > r + 55 and g > b + 55:
        return "chroma_green"
    if r > 170 and b > 170 and g < 110:
        return "chroma_magenta"
    return "white_smart"


def strip_background_to_rgba(in_path, out_path, mode="auto", tol=28, erode_px=1, feather_px=1):
    """
    Extract an isolated chibi character into a crisp, halo-free RGBA PNG:
    - chroma_green (#00FF00) / chroma_magenta (#FF00FF): Global HSV chroma-keying removes BOTH
      outer background AND all enclosed interior pockets (between arms, hands, weapon shafts, capes)
      with automatic edge spill suppression (despill) while keeping white eyes/teeth 100% opaque.
    - white_smart (#FFFFFF fallback): Outer flood-fill PLUS smart enclosed-pocket detection for
      pure flat white gaps trapped between limbs/weapons outside the upper-center eye zone.
    """
    bgr = cv2.imread(in_path, cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Could not read image: {in_path}")
    h, w = bgr.shape[:2]

    corners = np.array([bgr[2, 2], bgr[2, w - 3], bgr[h - 3, 2], bgr[h - 3, w - 3]], dtype=np.float32)
    bg_bgr = np.median(corners, axis=0)
    resolved_mode = _detect_key_mode(bg_bgr) if mode == "auto" else mode

    if resolved_mode in ("chroma_green", "chroma_magenta"):
        hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
        H_ch, S_ch, V_ch = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
        if resolved_mode == "chroma_green":
            # Neon green hue ~38..82 in OpenCV 0-179 scale, high saturation & value
            key_mask = ((H_ch >= 38) & (H_ch <= 84) & (S_ch >= 90) & (V_ch >= 80)).astype(np.uint8)
            # Despill: clamp green channel on edge pixels to max(R, B)
            spill = (bgr[:, :, 1].astype(np.int16) > np.maximum(bgr[:, :, 2], bgr[:, :, 0]).astype(np.int16) + 22) & (key_mask == 0)
            bgr_clean = bgr.copy()
            bgr_clean[spill, 1] = np.maximum(bgr[spill, 2], bgr[spill, 0])
        else:
            # Neon magenta hue ~135..168, high saturation & value
            key_mask = ((H_ch >= 134) & (H_ch <= 168) & (S_ch >= 90) & (V_ch >= 80)).astype(np.uint8)
            spill = ((bgr[:, :, 0].astype(np.int16) > bgr[:, :, 1].astype(np.int16) + 45) &
                     (bgr[:, :, 2].astype(np.int16) > bgr[:, :, 1].astype(np.int16) + 45) & (key_mask == 0))
            bgr_clean = bgr.copy()
            # Mild magenta despill on 1px fringe
            k3 = np.ones((3, 3), np.uint8)
            near_key = cv2.dilate(key_mask, k3, iterations=2) > 0
            edge_spill = spill & near_key
            avg_rb = ((bgr[edge_spill, 0].astype(np.int16) + bgr[edge_spill, 2].astype(np.int16)) // 2).astype(np.uint8)
            bgr_clean[edge_spill, 1] = np.maximum(bgr_clean[edge_spill, 1], (avg_rb * 0.75).astype(np.uint8))

        fg_mask = (key_mask == 0).astype(np.uint8) * 255
        bgr = bgr_clean
    else:
        # white_smart: Outer flood-fill + enclosed trapped-white pocket remover (hands/weapons/limbs)
        diff = np.linalg.norm(bgr.astype(np.float32) - bg_bgr, axis=2)
        bg_cand = (diff < tol).astype(np.uint8)
        work = bg_cand.copy()
        ff_mask = np.zeros((h + 2, w + 2), np.uint8)
        for x in range(0, w, 4):
            if work[0, x] == 1:
                cv2.floodFill(work, ff_mask, (x, 0), 2)
            if work[h - 1, x] == 1:
                cv2.floodFill(work, ff_mask, (x, h - 1), 2)
        for y in range(0, h, 4):
            if work[y, 0] == 1:
                cv2.floodFill(work, ff_mask, (0, y), 2)
            if work[y, w - 1] == 1:
                cv2.floodFill(work, ff_mask, (w - 1, y), 2)

        fg_mask = (work != 2).astype(np.uint8) * 255

        # Detect trapped interior pure-white pockets (very bright, near-zero saturation)
        # Skip small regions (<120 px) and skip the central eye band (y in 25%..55% of fg bbox, x in 32%..68%)
        ys0, xs0 = np.where(fg_mask > 0)
        if len(xs0) > 0:
            fx0, fx1 = int(xs0.min()), int(xs0.max())
            fy0, fy1 = int(ys0.min()), int(ys0.max())
            fw, fh = max(1, fx1 - fx0), max(1, fy1 - fy0)
            trapped = ((diff < 18) & (work == 1)).astype(np.uint8)
            n_lbl, lbls, stats, cents = cv2.connectedComponentsWithStats(trapped, connectivity=8)
            for l in range(1, n_lbl):
                area = int(stats[l, cv2.CC_STAT_AREA])
                cx, cy = float(cents[l][0]), float(cents[l][1])
                rx, ry = (cx - fx0) / fw, (cy - fy0) / fh
                in_face_eye_zone = (0.18 <= rx <= 0.82) and (0.20 <= ry <= 0.56)
                # Large pure-white pockets (>= 3800 px) are ALWAYS trapped background gaps (e.g. weapon/head/arm loops),
                # while smaller pockets inside the face/eye band are preserved as eye sclera / teeth.
                if area >= 3800 or (area >= 180 and not in_face_eye_zone):
                    # Dilate pocket mask by 1px to eat anti-aliased fringe cleanly
                    p_mask = cv2.dilate((lbls == l).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1)
                    fg_mask[p_mask > 0] = 0

    # Remove tiny stray outer specks
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(fg_mask, connectivity=8)
    if num_labels > 1:
        areas = stats[1:, cv2.CC_STAT_AREA]
        max_area = int(areas.max()) if len(areas) else 0
        clean_fg = np.zeros_like(fg_mask)
        for lbl in range(1, num_labels):
            if stats[lbl, cv2.CC_STAT_AREA] >= max(200, int(max_area * 0.015)):
                clean_fg[labels == lbl] = 255
        fg_mask = clean_fg

    if erode_px > 0:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (erode_px * 2 + 1, erode_px * 2 + 1))
        fg_mask = cv2.erode(fg_mask, k, iterations=1)
    if feather_px > 0:
        fg_mask = cv2.GaussianBlur(fg_mask, (feather_px * 2 + 1, feather_px * 2 + 1), 0.7)

    ys, xs = np.where(fg_mask > 20)
    if len(xs) > 0 and len(ys) > 0:
        pad = 12
        x0, x1 = max(0, int(xs.min()) - pad), min(w, int(xs.max()) + pad + 1)
        y0, y1 = max(0, int(ys.min()) - pad), min(h, int(ys.max()) + pad + 1)
        bgr = bgr[y0:y1, x0:x1]
        fg_mask = fg_mask[y0:y1, x0:x1]

    bgra = np.dstack([bgr, fg_mask])
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    cv2.imwrite(out_path, bgra)
    return bgra.shape[1], bgra.shape[0], resolved_mode


def prepare_blurred_set(in_path, out_path, target_w=1920, target_h=1080,
                        mode="day", ksize=21, sigma=9.5):
    bgr = cv2.imread(in_path, cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Could not read set image: {in_path}")
    bgr = cv2.resize(bgr, (target_w, target_h), interpolation=cv2.INTER_LANCZOS4)
    f = bgr.astype(np.float32) / 255.0
    lum = float((0.0722 * f[:, :, 0] + 0.7152 * f[:, :, 1] + 0.2126 * f[:, :, 2]).mean())
    floor = 0.32 if mode == "night" else 0.45
    if lum < floor and lum > 0.01:
        gain = min(1.45, (floor + 0.03) / lum)
        f = np.clip(f * gain, 0.0, 1.0)
        bgr = (f * 255.0).astype(np.uint8)
        lum = float((0.0722 * f[:, :, 0] + 0.7152 * f[:, :, 1] + 0.2126 * f[:, :, 2]).mean())
    blurred = cv2.GaussianBlur(bgr, (ksize, ksize), sigma)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    cv2.imwrite(out_path, blurred)
    return lum


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion v4.1 Smart Chroma & White Alpha Cleaner")
    p.add_argument("--mode", choices=["sprite", "set"], required=True)
    p.add_argument("--key", choices=["auto", "chroma_green", "chroma_magenta", "white_smart"], default="auto")
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--tol", type=int, default=28)
    p.add_argument("--lighting", choices=["day", "night"], default="day")
    args = p.parse_args()
    if args.mode == "sprite":
        w, h, used = strip_background_to_rgba(args.input, args.output, mode=args.key, tol=args.tol)
        print(f"Sprite RGBA ({used}) -> {args.output} ({w}x{h})")
    else:
        lum = prepare_blurred_set(args.input, args.output, mode=args.lighting)
        print(f"Blurred Set -> {args.output} (BT.709 mean lum={lum:.3f})")


if __name__ == "__main__":
    main()
