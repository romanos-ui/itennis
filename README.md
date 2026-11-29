# iTennis

Browser tennis where your phone is the racket. The game runs on a computer/TV browser; the phone
opens a controller page by scanning a QR code and streams its motion sensors to the game.

**Status: step 1** — QR room connection + live raw sensor data on the game screen.

## How it connects

- Game page (`/`) creates a 5-letter room code and registers as PeerJS peer `itennis-v1-<ROOM>`.
- QR code opens `controller/?room=<ROOM>` on the phone, which connects to that peer.
- After the handshake (via the free PeerJS cloud broker), data flows **directly** phone → computer
  over a WebRTC DataChannel. On the same Wi-Fi this is typically a few ms.
- No backend: `dist/` is a static site you can host anywhere with HTTPS (Netlify, Vercel, GitHub Pages).

If no direct link opens within 4 s, both sides fall back to a relay: our own Cloudflare Worker
(`relay/`, one Durable Object per room) when `VITE_RELAY_WS` is set at build time, otherwise
public MQTT brokers (slow, rate-limited). GitHub Actions deploys the Worker (when the
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets exist) and then the site to GitHub Pages.

## Run locally

```bash
npm install
npm run dev      # https://localhost:5173 (self-signed certificate)
```

The QR code automatically uses your computer's LAN IP, so the phone (on the same Wi-Fi) can reach it.
Accept the certificate warning on both the computer and the phone.

## Build & deploy

```bash
npm run build    # outputs dist/
```

Upload the `dist` folder to any static host with HTTPS (e.g. drag it onto https://app.netlify.com/drop).

## Config

All tunables are in `src/config.ts`. To use a self-hosted PeerServer instead of the public cloud,
set `VITE_PEER_HOST` and `VITE_PEER_PORT` at build time.

## Layout

```
index.html                 game screen
controller/index.html      phone controller
src/config.ts              tunable values
src/shared/protocol.ts     message types between phone and game
src/shared/room.ts         room codes + PeerJS options
src/game/main.ts           game screen logic (QR, receive, display, ping)
src/controller/main.ts     phone logic (permissions, sensors, send)
```
