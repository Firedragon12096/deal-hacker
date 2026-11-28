# Deal Hacker — Website Version

A black-and-purple hacker-terminal deals site with a fidget soundboard, hacker
arcade games, and a **shared Top Hackers leaderboard**. This is a plain,
self-contained package: one Node server, no build step, no dependencies.

## What's inside

```
deal-hacker-web/
├── server.js          # Node server (built-ins only): static files + leaderboard API
├── package.json
├── public/
│   ├── index.html     # the whole app (HTML/CSS/JS in one file)
│   ├── manifest.json  # PWA manifest (installable on Android home screen)
│   ├── sw.js          # service worker (caches the shell; API is always live)
│   ├── icon-192.png / icon-512.png / icon.svg
└── data/              # created at runtime — scores.json lives here
```

Features:

- Boot intro with typed terminal lines and a JACK IN button
- DEALS: Feed, Tech (TVs/headsets/toys inside), Gaming, Home, Accessories,
  Girls, Guys, Food, Intel (upcoming drops) and All Threads (mixed clothing
  hub with Girls Only / Guys Only filters), plus a price filter
  (All / $50 / $100 / $200 / $500 and below) and a Cyber Monday countdown
- Per-category synthesized sounds (WebAudio — no audio files) and tap
  color-splash effects, with a sound on/off toggle
- HACKER GAMES: Fidget Deck, Sequence Breach (memory), Rhythm Breach
  (falling-notes rhythm), Free Jack-In, Signal Light Show (random jingles)
- Leaderboard: Top 10 per game mode, initials entry (1–3 characters),
  shared by everyone who visits the deployed site

> **Sample launch data:** the deals in `public/index.html` are example
> Black Friday–style listings seeded so the site launches full. They are
> not live prices — edit the `DEALS` array in `index.html` to swap in real
> ones. In-person deals are Omaha, Nebraska only, by design.

## Run it locally

Requires Node 18+.

```bash
cd deal-hacker-web
node server.js          # or: npm start
```

Open http://localhost:3000 (set `PORT` env var to change the port).

## Leaderboard API

- `GET /api/scores?mode=memory` (or `mode=rhythm`) → top 10 as JSON
- `POST /api/scores` with JSON `{ "initials": "AAA", "mode": "memory", "score": 7, "detail": "LVL 7" }`
  - initials: 1–3 letters/numbers; score: non-negative number
  - returns the entry's rank and the updated top 10

Scores are stored in `data/scores.json` (max 100 entries per mode kept,
top 10 served). **Storage limit:** hosts with an ephemeral disk (many free
tiers) may wipe `data/` on redeploy/restart, resetting the board. For a
permanent board, swap the `loadScores`/`saveScores` functions in
`server.js` for a real database (e.g. a free Postgres/SQLite-on-volume or a
hosted KV) — the API shape the frontend uses stays the same.

## Deploy it free

The leaderboard needs the Node server, so deploy somewhere that runs Node —
**static-only hosts (Netlify, GitHub Pages, Vercel static) can serve the
page but the leaderboard API will not work there** (the page falls back to
per-device scores, which is not the shared board).

### Option A — Render (free web service)

1. Create a free account at https://render.com and a free GitHub account if
   you don't have one.
2. Push this folder to a GitHub repo (or use Render's manual deploy flow).
3. In Render: **New → Web Service**, connect the repo.
4. Settings: Runtime **Node**, Build Command *(leave empty / `npm install` —
   there are no dependencies)*, Start Command `node server.js`.
5. Deploy. Render gives you a public `https://….onrender.com` URL.
   Note: free services sleep when idle, so the first visit after a nap is
   slow, and the free disk is ephemeral (see leaderboard storage note).

### Option B — Railway

1. Create an account at https://railway.app.
2. **New Project → Deploy from GitHub repo** (push this folder first), or
   use the Railway CLI: `railway init` then `railway up` from this folder.
3. Railway detects Node and runs `npm start`. It sets `PORT` automatically —
   `server.js` already reads it.
4. Open the generated domain from the service's Settings → Networking.
   Attach a volume and point the data folder at it if you want scores to
   survive redeploys (see storage note above).

### After deploying

- Open the URL on an Android phone in Chrome: use the **INSTALL APP**
  button (or Chrome menu → "Add to Home screen") to install it like a
  native app — it opens full-screen with its own icon.
- Share the URL with anyone: they see the same deals, games, and the same
  shared Top Hackers board.

## Make it yours

- **Deals:** edit the `DEALS` and `INTEL` arrays in `public/index.html`
  (`cats` controls which tabs a deal appears in — deals can be cross-listed;
  `p: null` means a percent-off/promo deal shown under ALL PRICES).
- **Games:** add a card to the `GAMES` array in `index.html` plus a panel —
  the hub grid is built to grow (there's a standby slot showing where).
- **Sounds:** every category sound is a small function in `CAT_SOUNDS`.
