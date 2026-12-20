# Test report

Environment used: Linux sandbox, Node 22, **no internet access**. This limits what could be verified (see "Not tested").

## Passed (actually executed)

Command: `npm test`, run twice, **33/33 checks passed both times** (70 simulated players, all 20 questions, real route handlers, in-memory database, shortened timers of 2 s per question instead of 10 s).

- Host access: missing/wrong host key rejected on host info and image-admin endpoints; correct key accepted.
- QR code generated locally (PNG) and join link contains the session code.
- Admin image list: all 20 images found, in the correct order (including your `.png.png` files).
- Session validation: valid and unknown codes.
- 70 players join; host sees 70; duplicate names (including simultaneous joins) get unique names; empty name rejected; wrong code rejected; rejoining with the same secret token keeps the same identity.
- Joining locked after the game starts.
- All players saw all 20 questions with the **identical server end time** and identical shuffled options.
- Scoring: 100 to 150 points for correct answers, 0 for wrong/no answer; a second answer never changes the first (locked).
- Each phone's total equals the server leaderboard; leaderboard sorted descending, ranks with ties, winner on top; standings only update at the reveal.
- Pause freezes the countdown and rejects answers; resume continues with the remaining time.
- Pictures: lobby allows only picture 1 (preload); during a question the current and past pictures load and future ones return 404; next picture is preloadable during the reveal; no filename or correct answer appears in the state sent to players.
- Host end-game early, restart (players kept, scores reset), new session (new code, old code reported as ended).
- All 20 image files in the project are byte-identical to the ones in your uploaded ZIP; `ui.tsx` and the stylesheet are identical to v2.
- TypeScript: the application sources and scripts compile with no errors (`next` and `@supabase/supabase-js` were replaced by minimal stubs for this check because they could not be installed).

## Not tested (could not be done here)

- `npm install`, `npm run build` (the Next.js production build) and the Next.js type check. Nothing was compiled by Next.js itself. If the first build reports an error, it will name the file and line; the most likely areas are the Next 15 route-handler signatures and `middleware.ts`.
- Any real Supabase project: `schema.sql`, the Supabase database layer (`db-supabase.ts`), Row Level Security, and Realtime Broadcast were written to Supabase's documented APIs but never run. The in-memory database used in the tests implements the same interface.
- The `/logos/*` host-only middleware and reading pictures from disk inside a Vercel function (with a fallback included).
- Deployment on Vercel itself, and behaviour under real network latency.
- Rendering in a browser: the screens were not opened on desktop or phones, so the unchanged design and animations are not visually re-verified after the migration. The UI components were edited only at the connection points (about 67 lines in each of Host and Player, 2 in Admin); all visual markup and styles are untouched.
- Scanning the QR code with a real phone.
- Sounds: the game has none, so there was nothing to migrate.

## Known differences from the Socket.IO version

- Updates now arrive through Supabase Realtime plus polling instead of a socket. Phase changes follow the server timeline and arrive within about 0.2 s. The host's "answered" counter refreshes about every 1.5 s.
- A phone is shown as "connected" while it sends its heartbeat (every 10 s) instead of while its socket is open.
- The Wi-Fi address selector on the host screen is gone (the QR code uses the Vercel address).
- Next.js 15.5 was chosen because I could not check the package registry for the newest release from the sandbox; change `next` in `package.json` if you want a newer major version.
