# Broken Tech Logo Challenge (Next.js + Supabase edition, for Vercel)

The same game as before (same screens, design, animations, scoring, 20 images), now built with **Next.js 15 (App Router)**
so it runs on **Vercel**, with **Supabase** for game state and real-time updates.

## How it works on Vercel

Vercel runs short-lived serverless functions: no permanent WebSocket connections, no timers, no memory shared between requests.
So the Socket.IO server was replaced with:

| Need | How it works now |
|---|---|
| Game state, players, answers | Supabase Postgres (server-side only, tables locked with Row Level Security) |
| Countdown / question changes | Stored start time. The phase (question / reveal / finished) is calculated from the clock, so every phone and the projector agree without any server timer |
| Instant updates (start, pause, joins) | Supabase Realtime "Broadcast" sent by the server; screens also poll every few seconds as a safety net |
| Answers, joining | `POST /api/player/answer`, `POST /api/player/join` (validated on the server, one answer per question enforced by a database constraint) |
| Host controls | `POST /api/host/action`, protected by `HOST_KEY` |
| Pictures | `/img/N` follows the game timeline: hidden steps only when due, the clean logo only from the reveal; `/logos/*` is host-only |

## How the logos are made harder to guess

- **Progressive reveal, done on the server.** The logo is hidden behind one of four effects that clears up as the
  15-second timer runs down: *Pixelated*, *Scrambled tiles*, *Extreme close-up* (zoomed into one random spot) and
  *Blurry shadow* (a blurred, rotated silhouette). Colour (a big clue) stays grey until late. The server renders each
  question as 12 hidden pictures (`src/server/obscure.ts`, using `sharp`) and hands out each one only when its moment
  has come; the clean logo is only served from the reveal on. So there is no clean picture to find in the page or by
  opening picture links. Allowed pictures are cached by Vercel's CDN, so each is rendered once, not once per phone.
- **Early guesses are worth more.** A correct answer is worth **200** points at the start and falls steadily to **50**
  at the last second; the phones and the projector show the live value ("worth 164"). Waiting for a clearer picture is
  safe but cheap. Change the numbers in `src/scoring.ts`.
- **Look-alike answers.** Wrong options are well-known brands that look similar (same colours or shapes, e.g. NVIDIA vs
  Android / Spotify / Xbox, Docker vs Telegram / MySQL), some not in the game, so options cannot be ruled out at a glance.
  Edit `LOOKALIKES` in `src/server/engine.ts` to change them.
- **Shuffled order.** The 20 logos come in a different order every game, each with a different effect.
- **No early answers to copy.** A phone only shows "Locked in" after answering; right/wrong appears for everyone at the reveal.
  The game state never contains the logo file name, and picture links cannot be matched to a logo.
- **One standard difficulty.** Tune it in `TUNING` in `src/server/obscure.ts`. Preview every logo with every effect and
  moment of the timer on `/admin`.

## 1. Supabase setup (about 5 minutes)

1. Go to https://supabase.com, create a free account and **New project**. Choose a region close to your players (and use the same area for Vercel, see step 3).
2. Open **SQL Editor > New query**, paste the whole file `supabase/schema.sql`, press **Run**. This creates the tables, the leaderboard function and the security rules.
3. Open **Project Settings > API** and copy:
   - **Project URL**
   - **anon public** key
   - **service_role** key (secret: only ever goes into Vercel's environment variables)
4. Real-time: Broadcast works by default. If you changed Realtime settings, make sure public access is allowed (**Project Settings > Realtime**). Without Realtime the game still works using polling (updates may take up to about 5 seconds).

## 2. Put the project on GitHub

Create a repository and push this folder (including `public/logos`). `.env` files are ignored by git on purpose.

## 3. Deploy on Vercel

1. https://vercel.com > **Add New > Project** > import the GitHub repository. Framework is detected as **Next.js**; leave build settings as they are (`npm run build`).
2. Before pressing Deploy, add **Environment Variables** (see `.env.example`):

| Name | Value |
|---|---|
| `HOST_KEY` | a long random password (this is how you sign in on `/host`) |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key |

3. **Deploy.** Optionally set **Settings > Functions > Function Region** to the region closest to your Supabase project (this makes every request faster).
4. Open `https://YOUR-PROJECT.vercel.app/host`, type the host key, and project that page. The QR code contains the public address, so phones join over any Wi-Fi or mobile data.
   People who cannot scan can open the site and type the 6-character game code shown under the QR code.
   Admin image preview (also previews the effects): `https://YOUR-PROJECT.vercel.app/admin` (same host key).

If you use a custom domain, open `/host` on that domain (or set `PUBLIC_URL`).

## Run on your laptop

```powershell
npm install
copy .env.example .env.local     # fill in the Supabase values and a HOST_KEY (HOST_KEY may stay empty locally)
npm run dev                      # http://localhost:3000/host
```

No Supabase yet? `npm run dev:memory` runs everything in memory (one laptop only, data lost on restart). Phones on the same Wi-Fi can scan the QR code from `http://<laptop-ip>:3000/host`.
Never use memory mode on Vercel (it refuses to start there).

## Clean logos (the picture the pieces come together into)

Put the real, unbroken logos in `public/logos/clean`, named like the broken ones (`01-github.png`, `02-microsoft.svg`…;
PNG, JPG, WebP or SVG, a transparent or white background works best). The last step of the timer and the reveal then
show the clean logo, so the broken pieces visibly come together into the real thing. A logo without a clean version
ends on its broken picture. `/admin` shows which ones are present.

## Your images

They live in `public/logos` exactly as before (unchanged, byte for byte). Matching rule is unchanged too: `01-github.png`, or any file starting with `01-` (so your `.png.png` files work).
To change an image: replace the file, commit and push; Vercel redeploys and the build refreshes `src/server/logo-manifest.ts` automatically (`npm run manifest` does it by hand).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js development / production build / production server |
| `npm test` | Plays a full 70-player game against the real API route handlers with an in-memory database (about 1.5 minutes) |
| `npm run simulate` | Same game over HTTP against any server: `URL=https://your-app.vercel.app HOST_KEY=... npm run simulate 70` |
| `npm run typecheck` | TypeScript check |

## Event-day notes

- Open `/host` a few minutes early and check the QR code with your own phone.
- Players poll lightly (about one request every 5 seconds each, plus one at every question change). 70 players is far below Vercel/Supabase free limits.
- Vercel's free "Hobby" plan is meant for personal, non-commercial projects; a student community event is normally fine, but check Vercel's current terms.
- Do not delete the Supabase project during the event. Old games are cleaned up automatically after 36 hours.
