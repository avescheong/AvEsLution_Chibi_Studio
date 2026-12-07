# Offline Studio Fonts (`shared_assets/fonts/`)

Place canonical `.ttf` / `.otf` studio fonts in this directory so headless Python/Cairo renders use identical comic typography offline without falling back to system DejaVu Sans:

- `ComicNeue-Bold.ttf` — Dialogue & speech bubbles
- `Bangers-Regular.ttf` — Comic SFX bursts & callout banners
- `NotoSansCJKtc-Bold.otf` — Traditional/Simplified Chinese & multilingual captions

When running inside Docker (`Dockerfile`), system Liberation/Noto fonts are installed automatically and any `.ttf`/`.otf` placed here are mounted directly into `/app/shared_assets/fonts` and registered via `fc-cache`.
