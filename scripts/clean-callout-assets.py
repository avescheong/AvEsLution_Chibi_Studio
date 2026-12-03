"""
Clean & optimize user-provided green-screen comic callout JPEGs into
tight-cropped, halo-free RGBA PNGs under public/assets/callouts/.

Uses connected-component chroma analysis so enclosed pure #00FF00 pockets
are removed while preserving bright lime-yellow interior fills (e.g. PLOT TWIST!).
"""
import os
import cv2
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "asset", "Callout")
OUT_DIR = os.path.join(ROOT, "public", "assets", "callouts")

MAPPING = {
    "Gemini_Generated_Image_4fmqvb4fmqvb4fmq.jpg": "boom.png",
    "Gemini_Generated_Image_52f6jl52f6jl52f6.jpg": "pow.png",
    "Gemini_Generated_Image_dkmaz4dkmaz4dkma.jpg": "betrayal.png",
    "Gemini_Generated_Image_t4mbiwt4mbiwt4mb.jpg": "gasps.png",
    "Gemini_Generated_Image_vx50fgvx50fgvx50.jpg": "plot_twist.png",
}


def clean_callout(src_path: str, out_path: str) -> None:
    bgr = cv2.imread(src_path, cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Could not read image: {src_path}")

    h, w = bgr.shape[:2]
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)

    r = rgb[:, :, 0].astype(np.int16)
    g = rgb[:, :, 1].astype(np.int16)
    b = rgb[:, :, 2].astype(np.int16)
    h_ch = hsv[:, :, 0]
    s_ch = hsv[:, :, 1]

    # Candidate bright chroma-green pixels
    cand = (
        (g > 135)
        & ((g - np.maximum(r, b)) > 40)
        & (h_ch >= 38)
        & (h_ch <= 86)
        & (s_ch > 85)
    ).astype(np.uint8)

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(cand, connectivity=8)
    bg_mask = np.zeros((h, w), dtype=bool)

    for lbl in range(1, num_labels):
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        touches_border = x == 0 or y == 0 or (x + bw) >= w or (y + bh) >= h

        comp_mask = labels == lbl
        if touches_border:
            bg_mask |= comp_mask
        else:
            # Remove only enclosed trapped pure-chroma-green pockets (never lime-yellow fills where R >= 85)
            med_r = float(np.median(r[comp_mask]))
            med_g = float(np.median(g[comp_mask]))
            med_b = float(np.median(b[comp_mask]))
            if med_r < 80 and med_g > 150 and med_b < 80 and (med_g - max(med_r, med_b)) > 65:
                bg_mask |= comp_mask

    # 1-2px green fringe cleanup along removed background borders
    k3 = np.ones((3, 3), dtype=np.uint8)
    bg_u8 = bg_mask.astype(np.uint8)
    dil1 = cv2.dilate(bg_u8, k3, iterations=1).astype(bool)
    fringe1 = dil1 & (~bg_mask)
    green_fringe = fringe1 & ((g - np.maximum(r, b)) > 26) & (h_ch >= 36) & (h_ch <= 88)
    bg_mask |= green_fringe

    # Build alpha channel and softly feather only the 3px boundary band
    alpha = np.where(bg_mask, 0, 255).astype(np.uint8)
    dil3 = cv2.dilate(bg_mask.astype(np.uint8), k3, iterations=2).astype(bool)
    erode1 = cv2.erode(alpha, k3, iterations=1)
    edge_band = dil3 & (~bg_mask)

    blurred_alpha = cv2.GaussianBlur(alpha, (3, 3), 0.7)
    alpha_out = alpha.copy()
    alpha_out[edge_band] = np.minimum(alpha_out[edge_band], blurred_alpha[edge_band])
    # Slightly tighten very faint exterior haze
    alpha_out[bg_mask] = 0

    # 3px outer-rim green despill (never touches interior fills)
    rgb_out = rgb.copy()
    despill_mask = edge_band & (g > np.maximum(r, b))
    max_rb = np.maximum(r, b).clip(0, 255).astype(np.uint8)
    rgb_out[:, :, 1][despill_mask] = np.minimum(rgb_out[:, :, 1][despill_mask], max_rb[despill_mask])
    # Darken faint green rim on dark ink edges
    dark_ink_rim = edge_band & (erode1 < 128) & (r < 65) & (b < 65)
    rgb_out[:, :, 1][dark_ink_rim] = np.minimum(rgb_out[:, :, 1][dark_ink_rim], max_rb[dark_ink_rim])

    rgba = np.dstack([rgb_out, alpha_out])

    # Auto-crop to alpha > 15 bounding box with 12px transparent margin
    ys, xs = np.where(alpha_out > 15)
    if len(xs) > 0 and len(ys) > 0:
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        cropped = rgba[y0:y1, x0:x1]
        pad = 12
        ch, cw = cropped.shape[:2]
        padded = np.zeros((ch + pad * 2, cw + pad * 2, 4), dtype=np.uint8)
        padded[pad : pad + ch, pad : pad + cw] = cropped
    else:
        padded = rgba

    img = Image.fromarray(padded, mode="RGBA")
    mw, mh = img.size
    max_dim = 720
    if max(mw, mh) > max_dim:
        scale = max_dim / float(max(mw, mh))
        img = img.resize(
            (max(16, int(round(mw * scale))), max(16, int(round(mh * scale)))),
            Image.Resampling.LANCZOS,
        )

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    img.save(out_path, format="PNG", optimize=True)
    kb = os.path.getsize(out_path) / 1024.0
    print(f"Cleaned {os.path.basename(src_path)} -> {os.path.basename(out_path)} ({img.size[0]}x{img.size[1]}, {kb:.1f} KB)")


def main() -> None:
    for src_name, out_name in MAPPING.items():
        src_path = os.path.join(SRC_DIR, src_name)
        out_path = os.path.join(OUT_DIR, out_name)
        clean_callout(src_path, out_path)


if __name__ == "__main__":
    main()
