# Offline Studio Fonts (`shared_assets/fonts/`)

Place canonical `.ttf` / `.otf` studio fonts in this directory so headless Python/Cairo renders use identical comic typography offline without falling back to system DejaVu Sans:

- `ComicNeue-Bold.ttf` — Dialogue & speech bubbles
- `Bangers-Regular.ttf` — Comic SFX bursts & callout banners
- `NotoSansCJKtc-Bold.otf` — Traditional/Simplified Chinese & multilingual captions

When running inside Docker (`Dockerfile`), system `fonts-liberation` and `fonts-noto-cjk` are installed automatically, and any `.ttf`/`.otf` files placed in `shared_assets/fonts/` are copied into `/usr/local/share/fonts/studio/` and registered via `fc-cache -f`.
