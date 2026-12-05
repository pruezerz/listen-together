# Listen Together — ฟังเพลงด้วยกัน

Collaborative music queue web app for cars and hangouts. One device acts as the **Host Player** (HTML5 `<audio>` + Media Session API for lock-screen & Bluetooth car controls) while everyone else scans a QR code or enters the room code from any device to queue YouTube songs or playlists.

## Features
- **Background / Lock-Screen Autoplay:** Pre-fetches `.m4a` audio via `yt-dlp` and serves HTTP Range (`206 Partial Content`) streams so mobile devices auto-advance even when locked.
- **Car Mode & Wake Lock:** Pure-black OLED fullscreen mode with large controls, screen dimmer, and Screen Wake Lock toggle.
- **Multi-Room & Auth:** 6-character code, QR code, share link, Host reconnect token, Host transfer, offline-Host takeover, and mandatory Supabase Auth.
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

Tests:
```bash
npm test -w server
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
- **Best option (most reliable for lock-screen playback):** Set `YT_DLP_PROXY` to a Residential Proxy URL (e.g. `http://user:pass@host:port`) so `yt-dlp` avoids Cloud/Datacenter IP blocks.
- **Alternative (cookies):** Export YouTube cookies as `cookies.txt` from an **Incognito window using a dedicated account** (close the window immediately without reusing that account in a browser so YouTube does not rotate the cookies), base64-encode it, and set `YT_DLP_COOKIES_B64` in your cloud service environment variables:
```bash
base64 -w 0 cookies.txt
```
The Docker image includes `ffmpeg` to convert non-m4a streams (e.g. `.webm`/`.opus`) to `.m4a` for iOS Safari compatibility, and the server caches YouTube search results/metadata in memory with a single retry on transient errors.

### Supabase Auth & Permissions
Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `.env` (or cloud env vars). All users must sign in to use the app:
- New signups default to `access_status = 'pending'` and can join existing rooms and queue tracks.
- Creating rooms requires `access_status = 'active'` (unexpired) or `role = 'admin'`.
- Users with `access_status = 'suspended'` (non-admin) are blocked everywhere.
- Sign-ups include an in-app email verification & callback screen; add your app URL to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs** (and consider enabling **Leaked Password Protection** under Auth settings).
- Approve or suspend users from the in-app **Admin Panel** or **Supabase Dashboard → Table Editor → `profiles`**.

See [.env.example](./.env.example) for all optional environment variables.
