# Listen Together — ฟังเพลงด้วยกัน

Collaborative music queue web app for cars and hangouts. One device acts as the **Host Player** (HTML5 `<audio>` + Media Session API for lock-screen & Bluetooth car controls) while everyone else scans a QR code or enters the room code from any device to queue YouTube songs or playlists.

## Features
- **Background / Lock-Screen Autoplay:** Pre-fetches `.m4a` audio via `yt-dlp` and serves HTTP Range (`206 Partial Content`) streams so mobile devices auto-advance even when locked.
- **Car Mode & Wake Lock:** Pure-black OLED fullscreen mode with large controls, screen dimmer, and Screen Wake Lock toggle.
- **Multi-Room & No Login:** 6-character code, QR code, share link, Host reconnect token, Host transfer, and offline-Host takeover.
- **Strict FIFO Queue + Controls:** Up/Down/Top reorder, Guest self-delete, Host **Open Control** toggle, Play History (1-click re-add), YouTube Playlist import (up to 50), duplicate protection, nicknames, and **TH / EN** language switch.

## Local Development

Requirements: **Node.js 20+** and **`yt-dlp`** (or `python -m pip install yt-dlp`).

```bash
npm install
npm run dev
```
- Client dev server: `http://localhost:5173`
- Backend API / Socket.IO: `http://localhost:3001`

Production build & run:
```bash
npm run build
npm start
```

## Cloud Deploy (Railway / Render / VPS)

This repo includes a single-container `Dockerfile`, `railway.toml`, and `render.yaml`:
- **Railway:** Connect GitHub repo → Railway auto-detects `Dockerfile` & `railway.toml`.
- **Render:** Create a **Web Service** (Docker) or use **Blueprint** with `render.yaml`.
- **Docker:**
  ```bash
  docker build -t listen-together .
  docker run -p 3001:3001 listen-together
  ```

### If YouTube blocks Cloud IP (`Sign in to confirm you're not a bot`)
Export YouTube cookies as `cookies.txt`, base64-encode it, and set `YT_DLP_COOKIES_B64` in your cloud service environment variables:
```bash
base64 -w 0 cookies.txt
```

### Supabase Auth & Host Permissions
Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `.env` (or cloud env vars) to require sign-in and approval before creating rooms (Guests joining via QR/code still need no login).
- New signups default to `access_status = 'pending'`.
- Approve users in **Supabase Dashboard → Table Editor → `profiles`** by setting `access_status` to `'active'` (or `role` to `'admin'`).

See [.env.example](./.env.example) for all optional environment variables.
