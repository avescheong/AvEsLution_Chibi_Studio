"""AvEsLuTion v4.1 Visual Alpha Auditor: Detects Trapped Background Pockets, Chroma Spill & Edge Halos."""
import argparse
import glob
import json
import os
import cv2
import numpy as np


def _checkerboard(h, w, cell=20):
    yy, xx = np.indices((h, w))
    cb = (((yy // cell) + (xx // cell)) % 2 == 0)
    bg = np.zeros((h, w, 3), dtype=np.uint8)
    bg[cb] = (72, 66, 78)
    bg[~cb] = (46, 42, 52)
    return bg


def audit_sprite(path):
    """
    Inspect an RGBA sprite PNG for:
    1. Trapped pure-white patches outside the central eye zone (hands/limbs/weapon gaps).
    2. Residual neon green (#00FF00) or magenta (#FF00FF) chroma spill pixels.
    3. Bright white outer edge halo ratio on the 2px alpha boundary.
    """
    img = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if img is None or img.shape[2] < 4:
        return {"file": os.path.basename(path), "passed": False, "error": "Not an RGBA PNG"}

    h, w = img.shape[:2]
    bgr, alpha = img[:, :, :3], img[:, :, 3]
    opaque = alpha > 200
    issues = []
    boxes = []

    # 1. Check residual neon green / magenta chroma spill on the 3px outer silhouette rim
    k5 = np.ones((5, 5), np.uint8)
    edge_band = (cv2.dilate((alpha > 180).astype(np.uint8), k5) - cv2.erode((alpha > 180).astype(np.uint8), k5)) > 0
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    H_ch, S_ch, V_ch = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    green_spill = int(np.sum(opaque & edge_band & (H_ch >= 48) & (H_ch <= 76) & (S_ch >= 180) & (V_ch >= 160)))
    mag_spill = int(np.sum(opaque & edge_band & (H_ch >= 142) & (H_ch <= 162) & (S_ch >= 180) & (V_ch >= 160)))
    if green_spill > 60:
        issues.append(f"green_chroma_spill={green_spill}px")
    if mag_spill > 60:
        issues.append(f"magenta_chroma_spill={mag_spill}px")

    # 2. Check trapped pure-white patches outside eye zone (R,G,B > 246)
    pure_white = opaque & (bgr[:, :, 0] > 246) & (bgr[:, :, 1] > 246) & (bgr[:, :, 2] > 246)
    n_lbl, lbls, stats, cents = cv2.connectedComponentsWithStats(pure_white.astype(np.uint8), connectivity=8)
    trapped_count = 0
    for l in range(1, n_lbl):
        area = int(stats[l, cv2.CC_STAT_AREA])
        cx, cy = float(cents[l][0]) / w, float(cents[l][1]) / h
        # Protected head/eye/hair highlight zone (includes white/silver hair buns at cy = 0.08..0.15)
        in_eye_zone = (0.18 <= cx <= 0.82) and (0.04 <= cy <= 0.56)
        if area >= 3800 or (area >= 180 and not in_eye_zone):
            trapped_count += 1
            x0, y0, bw, bh = int(stats[l, 0]), int(stats[l, 1]), int(stats[l, 2]), int(stats[l, 3])
            boxes.append((x0, y0, x0 + bw, y0 + bh))
    if trapped_count > 0:
        issues.append(f"trapped_white_pockets={trapped_count}")

    # 3. Check bright white halo on 2px outer silhouette rim
    k3 = np.ones((3, 3), np.uint8)
    rim = (cv2.dilate((alpha > 180).astype(np.uint8), k3) - cv2.erode((alpha > 180).astype(np.uint8), k3)) > 0
    rim_px = int(np.sum(rim))
    bright_rim = int(np.sum(rim & (bgr[:, :, 0] > 238) & (bgr[:, :, 1] > 238) & (bgr[:, :, 2] > 238)))
    halo_pct = round(100.0 * bright_rim / max(1, rim_px), 1)
    if halo_pct > 18.0:
        issues.append(f"white_edge_halo={halo_pct}%")

    return {
        "file": os.path.basename(path),
        "size": f"{w}x{h}",
        "halo_pct": halo_pct,
        "trapped_pockets": trapped_count,
        "green_spill": green_spill,
        "magenta_spill": mag_spill,
        "boxes": boxes,
        "passed": len(issues) == 0,
        "issues": issues,
    }


def render_audit_sheet(paths, results, out_png):
    """Render every sprite over a dark high-contrast checkerboard with red defect boxes."""
    cell_w, cell_h = 420, 460
    cols = min(4, max(1, len(paths)))
    rows = (len(paths) + cols - 1) // cols
    sheet = np.zeros((rows * cell_h, cols * cell_w, 3), dtype=np.uint8)

    for idx, (p, res) in enumerate(zip(paths, results)):
        r, c = divmod(idx, cols)
        tile = _checkerboard(cell_h, cell_w)
        img = cv2.imread(p, cv2.IMREAD_UNCHANGED)
        if img is not None and img.shape[2] == 4:
            ih, iw = img.shape[:2]
            sc = min((cell_w - 40) / float(iw), (cell_h - 90) / float(ih))
            nw, nh = max(1, int(iw * sc)), max(1, int(ih * sc))
            rs = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)
            ox, oy = (cell_w - nw) // 2, 56 + (cell_h - 76 - nh) // 2
            a = rs[:, :, 3:4].astype(np.float32) / 255.0
            roi = tile[oy:oy + nh, ox:ox + nw].astype(np.float32)
            tile[oy:oy + nh, ox:ox + nw] = np.clip(rs[:, :, :3].astype(np.float32) * a + roi * (1.0 - a), 0, 255).astype(np.uint8)
            for bx0, by0, bx1, by1 in res.get("boxes", []):
                cv2.rectangle(tile, (ox + int(bx0 * sc), oy + int(by0 * sc)),
                              (ox + int(bx1 * sc), oy + int(by1 * sc)), (0, 0, 255), 3)

        status_col = (80, 220, 120) if res["passed"] else (60, 70, 255)
        tag = "PASS" if res["passed"] else "FAIL: " + ", ".join(res["issues"])
        cv2.rectangle(tile, (0, 0), (cell_w, 46), (22, 20, 26), -1)
        cv2.putText(tile, res["file"].replace(".png", ""), (12, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1, cv2.LINE_AA)
        cv2.putText(tile, tag[:44], (12, 39), cv2.FONT_HERSHEY_SIMPLEX, 0.48, status_col, 1, cv2.LINE_AA)
        sheet[r * cell_h:(r + 1) * cell_h, c * cell_w:(c + 1) * cell_w] = tile

    os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
    cv2.imwrite(out_png, sheet)
    print(f"Alpha audit checkerboard sheet -> {out_png}")


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion v4.1 Visual Alpha Auditor")
    p.add_argument("--sprites-dir", required=True, help="Directory of RGBA sprite PNGs")
    p.add_argument("--out-sheet", required=True, help="Output checkerboard audit PNG")
    args = p.parse_args()

    paths = sorted(glob.glob(os.path.join(args.sprites_dir, "*.png")))
    results = [audit_sprite(p) for p in paths]
    render_audit_sheet(paths, results, args.out_sheet)
    failed = [r for r in results if not r["passed"]]
    print(json.dumps({"total": len(results), "passed": len(results) - len(failed), "failed": failed}, indent=2))
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
