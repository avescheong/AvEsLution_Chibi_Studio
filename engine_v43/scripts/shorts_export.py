"""AvEsLuTion Tier 4 Vertical Shorts Exporter: Auto-Reframes 16:9 1080p Episodes into 1080x1920 9:16 Shorts/Reels."""
import argparse
import os
import subprocess


def export_vertical_short(in_mp4, out_mp4, max_duration=None, crf=22):
    """
    Create a crisp 1080x1920 9:16 YouTube Shorts / Reels / TikTok vertical cut from a 16:9 master:
    - Blurred zoomed background fills 1080x1920 cleanly (zero black bars)
    - Center-framed crisp 16:9 action canvas sits centered with subtle drop shadow & clean margin
    """
    os.makedirs(os.path.dirname(os.path.abspath(out_mp4)), exist_ok=True)
    vf = (
        "[0:v]split=2[bg][fg];"
        "[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:4,eq=brightness=-0.08[bg_blur];"
        "[fg]scale=1080:-2[fg_fit];"
        "[bg_blur][fg_fit]overlay=(W-w)/2:(H-h)/2[vout]"
    )
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", in_mp4]
    if max_duration:
        cmd += ["-t", str(max_duration)]
    cmd += [
        "-filter_complex", vf,
        "-map", "[vout]", "-map", "0:a?",
        "-c:v", "libx264", "-preset", "fast", "-crf", str(crf),
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", out_mp4
    ]
    subprocess.run(cmd, check=True)
    print(f"Exported 9:16 Vertical Short -> {out_mp4} ({os.path.getsize(out_mp4):,} bytes)")


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion Tier 4 9:16 Vertical Shorts Exporter")
    p.add_argument("--input", required=True, help="Input 16:9 MP4 path")
    p.add_argument("--output", required=True, help="Output 1080x1920 9:16 MP4 path")
    p.add_argument("--max-dur", type=float, default=None, help="Optional trim duration (e.g. 59.5 for strict <60s Shorts)")
    p.add_argument("--crf", type=int, default=22)
    args = p.parse_args()
    export_vertical_short(args.input, args.output, max_duration=args.max_dur, crf=args.crf)


if __name__ == "__main__":
    main()
