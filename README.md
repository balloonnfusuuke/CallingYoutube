# Watch Together

Private mobile web app for two people to watch YouTube in sync while on a video call.

## Stack

- Vite + React + TypeScript
- PeerJS (WebRTC signaling)
- YouTube IFrame Player API
- Vercel serverless function `/api/search` (YouTube Data API v3)

## Local development

```bash
npm install
cp .env.example .env   # optional
npm run dev
```

Open `http://localhost:5173`.

| | Local (`npm run dev`) | Production (Vercel) |
|---|---|---|
| Frontend | Vite dev server | Static files from `dist/` |
| `/api/search` | Vite middleware (`server/searchHandler.ts`) | Vercel Function (`api/search.ts`) |
| `YOUTUBE_API_KEY` | From `.env` in project root (Vite loads it for the Node middleware via `process.env`) | Project → Settings → Environment Variables |
| Camera / mic | `localhost` is treated as secure | Requires HTTPS |

Without `YOUTUBE_API_KEY`, or when the API returns quota/errors, search returns sample results and the Select screen shows a small notice (e.g. `Sample results (API key not set)`).

## Deploy to Vercel

1. Push this repo and import it in [Vercel](https://vercel.com) (Framework Preset: Vite, Root Directory: `.`).
2. Build settings (defaults are fine):
   - Build Command: `npm run build`
   - Output Directory: `dist`
3. Environment Variables → add `YOUTUBE_API_KEY` for Production (and Preview if you want real search there).
4. Deploy. `vercel.json` rewrites SPA routes to `index.html` and keeps `/api/*` on Functions.
5. Open the HTTPS URL on two phones and use a room link (`/r/<code>`).

### Confirming `/api/search` on Vercel

After deploy:

```bash
curl "https://YOUR_DOMAIN/api/search?q=lofi&filter=all"
```

Expect JSON like `{ "results": [...], "fallback": false }` when the key works, or `fallback: true` with `notice` when the key is missing / quota is hit.

## Rooms

- `/` — Create a room
- `/r/<room-code>` — Join that room
- First joiner is host, second is guest, third sees “This room is full”

## Screenshots

See `screenshots/app/` (implementation) and `screenshots/stitch/` (design reference).
