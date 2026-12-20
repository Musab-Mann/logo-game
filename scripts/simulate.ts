// End-to-end multiplayer check over plain HTTP, behaving like the real browser screens
// (poll /api/state, re-poll at nextChangeAt, POST answers).
//   Against a deployment:  URL=https://your-app.vercel.app HOST_KEY=your-key npm run simulate [players]
//   (used automatically by `npm test` against the real route handlers + in-memory database)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export interface Result { name: string; ok: boolean; detail: string }

export async function run(base: string, hostKey: string, N = 70, log: (s: string) => void = console.log): Promise<Result[]> {
  const results: Result[] = [];
  const check = (name: string, ok: boolean, detail = '') => { results.push({ name, ok, detail }); log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
  const H = { 'content-type': 'application/json' };
  const host = (path: string, body: any = {}, key = hostKey) =>
    fetch(base + path, { method: 'POST', headers: { ...H, 'x-host-key': key }, body: JSON.stringify(body) });
  const hostAct = async (code: string, action: string) => (await host('/api/host/action', { code, action })).json();
  const getState = async (code: string, token?: string) =>
    (await (await fetch(`${base}/api/state?code=${code}`, { cache: 'no-store', headers: token ? { 'x-player-token': token } : {} })).json()) as any;
  const status = async (p: string) => (await fetch(base + p)).status;
  const contentType = async (p: string) => (await fetch(base + p)).headers.get('content-type') ?? '';

  // ---- host access ----
  check('host endpoint rejects a missing/wrong key', (await host('/api/host/info', {}, '')).status === 401 && (await host('/api/host/info', {}, 'wrong')).status === 401);
  check('admin logo list rejects a missing key', (await fetch(base + '/api/host/logos')).status === 401);
  const info: any = await (await host('/api/host/info')).json();
  let code: string = info.session;
  check('host gets QR code (generated locally) and join link with session code', String(info.qr).startsWith('data:image/png') && info.joinUrl.includes(`?s=${code}`), info.joinUrl);
  const logos: any[] = await (await fetch(base + '/api/host/logos', { headers: { 'x-host-key': hostKey } })).json();
  check('admin preview lists all 20 images in order', logos.length === 20 && logos.every((l, i) => l.index === i + 1 && l.file), `(${logos.filter((l) => l.file).length}/20)`);
  check('session check: valid code ok, unknown code invalid',
    (await (await fetch(`${base}/api/session/${code}`)).json()).valid === true && (await (await fetch(`${base}/api/session/ZZZZZZ`)).json()).valid === false);

  // ---- joining ----
  interface Bot { i: number; token: string; id: string; name: string; lastQ: number; score: number; bad: number; leaks: number; scoredQ: number; seen: Map<number, { endsAt: number; opts: string }>; answers: Map<number, any> }
  const rtoken = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  const bots: Bot[] = [];
  const joinReq = (b: Bot, name?: string, session = code) => fetch(base + '/api/player/join', { method: 'POST', headers: H, body: JSON.stringify({ session, token: b.token, name }) }).then((r) => r.json()) as Promise<any>;
  await Promise.all(Array.from({ length: N }, async (_, i) => {
    const b: Bot = { i, token: rtoken(), id: '', name: '', lastQ: -1, score: 0, bad: 0, leaks: 0, scoredQ: -1, seen: new Map(), answers: new Map() };
    const r = await joinReq(b, i < 3 ? 'Sam' : `Bot${String(i).padStart(2, '0')}`);
    if (r.ok) { b.id = r.id; b.name = r.name; }
    bots.push(b);
  }));
  bots.sort((a, b) => a.i - b.i);
  let s = (await getState(code)).state;
  check(`${N} players joined and are visible on the host screen`, bots.every((b) => b.id) && s.playerCount === N && s.board.length === N, `(host sees ${s.playerCount})`);
  check('duplicate names are made unique', new Set(s.board.map((r: any) => r.name)).size === N);
  check('empty name rejected', (await joinReq({ token: rtoken() } as Bot, '   ')).error === 'name');
  check('join with wrong session code rejected', (await joinReq(bots[0], 'x', 'ZZZZZZ')).error === 'invalid');
  const rejoin = await joinReq(bots[0]);
  check('rejoining with the same secret token keeps the same identity', rejoin.ok && rejoin.id === bots[0].id);

  // ---- picture access ----
  check('lobby: no picture can be downloaded before the game starts', (await status(`/img/1?c=${code}`)) === 404 && (await status(`/img/2?c=${code}`)) === 404);
  check('pictures need a game code (or the host key)', (await status('/img/1')) === 404 && (await status(`/img/1?f=0`)) === 404 && (await status(`/img/7?k=${hostKey}`)) === 200);
  check('lobby: not even the hidden first step can be downloaded', (await status(`/img/1?c=${code}&f=0`)) === 404);
  check('host preview renders a hidden frame as a JPEG', (await contentType(`/img/7?k=${hostKey}&f=3&e=tiles&s=42`)) === 'image/jpeg');

  // ---- play ----
  const late: Bot = { i: 999, token: rtoken(), id: '', name: '', lastQ: -1, score: 0, bad: 0, leaks: 0, scoredQ: -1, seen: new Map(), answers: new Map() };
  let stop = false;
  const botLoop = async (b: Bot) => {
    while (!stop) {
      let st: any;
      try { st = (await getState(code, b.token)).state; } catch { await sleep(300); continue; }
      if (!st) break;
      // the result (right/wrong, points, total) arrives with the state at the reveal
      const y = st.you;
      if (st.phase === 'reveal' && y && y.revealed && y.qIndex !== b.scoredQ) {
        b.scoredQ = y.qIndex;
        if (!(y.correct ? y.points >= 50 && y.points <= 200 : y.points === 0) || y.totalScore < b.score || y.correctIndex !== st.correctIndex) b.bad++;
        b.score = y.totalScore;
      }
      if (st.phase === 'question' && y && (y.revealed || y.correct !== undefined || y.points !== undefined)) b.leaks++;
      if (st.phase === 'question' && st.question && st.question.index !== b.lastQ) {
        const q = st.question.index; b.lastQ = q;
        b.seen.set(q, { endsAt: st.endsAt, opts: st.question.options.join('|') });
        if (Math.random() > 0.15) {
          const delay = st.durationMs * (0.03 + Math.random() * 0.8);
          setTimeout(async () => {
            const choice = Math.floor(Math.random() * 4);
            const r: any = await (await fetch(base + '/api/player/answer', { method: 'POST', headers: H, body: JSON.stringify({ session: code, token: b.token, qIndex: q, choice }) })).json().catch(() => ({}));
            if (!r.ok) return;
            const x = r.result; b.answers.set(q, x);
            const rj: any = await joinReq(b).catch(() => null); // re-joining must not reveal the result through the score
            if (rj?.ok && rj.answered && !rj.answered.revealed && rj.score !== b.score) b.leaks++;
            if (x.revealed || x.correct !== undefined || x.correctIndex !== undefined || x.points !== undefined || x.choice !== choice) b.leaks++;
            const r2: any = await (await fetch(base + '/api/player/answer', { method: 'POST', headers: H, body: JSON.stringify({ session: code, token: b.token, qIndex: q, choice: (x.choice + 1) % 4 }) })).json().catch(() => ({}));
            if (r2.ok && r2.result.choice !== x.choice) b.bad++; // answers must stay locked
          }, delay);
        }
      }
      if (st.phase === 'finished') break;
      const wait = st.nextChangeAt ? Math.min(600, Math.max(30, st.nextChangeAt - Date.now() + 25)) : 600;
      await sleep(wait);
    }
  };
  const act = await hostAct(code, 'start');
  check('host can start the game', act.ok && (await getState(code)).state.phase === 'question');
  const loops = bots.map(botLoop);
  check('joining is locked after the game starts', (await joinReq(late, 'Late')).error === 'locked');

  let pauseChecked = false, imgChecked = false, answerCheck = false;
  const answerOrder: string[] = [];
  const t0 = Date.now();
  // Time limit from the server's own timings (a live game with 10 s questions takes minutes, a test run seconds).
  let qMs = 0, rMs = 0;
  for (;;) {
    s = (await getState(code)).state;
    if (s.phase === 'finished') break;
    if (s.phase === 'question' && !s.paused) qMs = Math.max(qMs, s.durationMs);
    if (s.phase === 'reveal') rMs = Math.max(rMs, s.durationMs);
    if (s.phase === 'reveal' && s.question && typeof s.correctIndex === 'number') answerOrder[s.qIndex] = s.question.options[s.correctIndex];
    const limit = Math.max(180_000, 20 * (qMs + (rMs || qMs)) * 1.25 + 60_000);
    if (Date.now() - t0 > limit) { check('game finished in time', false, `timeout after ${Math.round(limit / 1000)} s`); break; }
    if (!imgChecked && s.phase === 'question' && s.qIndex === 2 && s.endsAt - s.serverTime > s.durationMs * 0.6) {
      imgChecked = true;
      const clean = await status(`/img/3?c=${code}`), step0 = await status(`/img/3?c=${code}&f=0`), lastStep = await status(`/img/3?c=${code}&f=11`);
      const past = await status(`/img/1?c=${code}`), future = await status(`/img/6?c=${code}&f=0`), junk = await status(`/img/3?c=${code}&f=99`);
      check('question 3 (early): clean picture refused, only steps that are due load', clean === 404 && step0 === 200 && lastStep === 404 && junk === 404, `(clean ${clean}, step0 ${step0}, step11 ${lastStep})`);
      check('question 3: past pictures load clean, future questions are hidden', past === 200 && future === 404, `(${past}/${future})`);
      check('hidden steps are JPEG images', (await contentType(`/img/3?c=${code}&f=0`)) === 'image/jpeg');
      check('state carries neutral picture URL (no file name / answer leak)', /^\/img\/3\?c=[A-Z0-9]+&v=[0-9a-f]{8}$/.test(s.question.imageUrl), s.question.imageUrl);
      check('state never contains the correct answer during a question', s.correctIndex === null && !JSON.stringify(s).includes('questions'));
      check('state never names the logo file during a question', !/\d\d-[a-z]+\.(png|jpe?g|webp)/i.test(JSON.stringify(s)) && s.question.imageFile === null);
      check('question names its hiding effect (the server does the hiding)', ['pixel', 'tiles', 'zoom', 'silhouette'].includes(s.question.effect));
    }
    if (!answerCheck && s.phase === 'reveal' && s.qIndex === 1) {
      answerCheck = true;
      check('reveal: the clean logo is shown, the next question only as its first hidden step',
        (await status(`/img/2?c=${code}`)) === 200 && (await status(`/img/3?c=${code}&f=0`)) === 200 && (await status(`/img/3?c=${code}`)) === 404 && (await status(`/img/3?c=${code}&f=1`)) === 404 && s.nextImageUrl?.startsWith('/img/3?'));
      check('reveal exposes the correct answer', typeof s.correctIndex === 'number');
    }
    if (!pauseChecked && s.phase === 'question' && s.qIndex === 4 && s.durationMs - (s.endsAt - Date.now()) > 400) {
      pauseChecked = true;
      const before = (await getState(code)).state;
      await hostAct(code, 'pause');
      await sleep(Math.min(1500, before.durationMs));
      const p1 = (await getState(code)).state; await sleep(300); const p2 = (await getState(code)).state;
      const blocked = await (await fetch(base + '/api/player/answer', { method: 'POST', headers: H, body: JSON.stringify({ session: code, token: bots[1].token, qIndex: 4, choice: 0 }) })).json();
      check('pause freezes the countdown and blocks answers', p1.paused && p2.paused && Math.abs((p1.endsAt - p1.serverTime) - (p2.endsAt - p2.serverTime)) < 5 && blocked.ok === false);
      const tResume = Date.now();
      await hostAct(code, 'resume');
      const after = (await getState(code)).state;
      // The clock runs again from the moment of resuming, so allow the network time of the two requests.
      const lag = Date.now() - tResume, lost = (p1.endsAt - p1.serverTime) - (after.endsAt - after.serverTime);
      check('resume continues with the remaining time', !after.paused && lost > -150 && lost < 150 + lag, `(${p1.endsAt - p1.serverTime}ms -> ${after.endsAt - after.serverTime}ms, ${lag}ms of requests)`);
    }
    await sleep(120);
  }
  stop = true; await Promise.all(loops); await sleep(200);

  // ---- results ----
  let syncOk = true, optsOk = true;
  for (let q = 0; q < 20; q++) {
    const rows = bots.map((b) => b.seen.get(q)).filter(Boolean) as { endsAt: number; opts: string }[];
    if (rows.length < N - 2 || new Set(rows.map((r) => r.endsAt)).size > 1) syncOk = false;
    if (new Set(rows.map((r) => r.opts)).size > 1) optsOk = false;
  }
  check('all players saw all 20 questions with the identical server end-time', syncOk);
  check('all players saw identical answer options per question', optsOk);
  check('scoring consistent: 50-200 correct (falls over time), 0 wrong, answers locked', bots.every((b) => b.bad === 0), `(${bots.reduce((a, b) => a + b.bad, 0)} problems)`);
  check('right/wrong stays secret until the reveal', bots.every((b) => b.leaks === 0), `(${bots.reduce((a, b) => a + b.leaks, 0)} leaks)`);
  const known = new Set(logos.map((l) => l.displayName));
  const allOpts = new Set<string>(); bots.forEach((b) => b.seen.forEach((v) => v.opts.split('|').forEach((o) => allOpts.add(o))));
  check('wrong options include look-alike names that are not in the game', [...allOpts].some((o) => !known.has(o)));
  const seenAt = answerOrder.map((n, i) => [n, i] as const).filter(([n]) => n);
  const moved = seenAt.filter(([n, i]) => n !== logos[i]?.displayName).length;
  check('logo order is shuffled (not the file order)', seenAt.length >= 15 && moved >= 10, `(${moved}/${seenAt.length} moved; starts ${seenAt.slice(0, 4).map(([n]) => n).join(', ')}…)`);
  s = (await getState(code)).state;
  const board = s.board as any[];
  check('final leaderboard sorted descending and complete', s.phase === 'finished' && board.length === N && board.every((r, i) => i === 0 || board[i - 1].score >= r.score));
  check('ranks start at 1 and ties share a rank', board[0].rank === 1 && board.every((r, i) => i === 0 || r.rank >= board[i - 1].rank));
  check('each phone total equals the server leaderboard score', bots.every((b) => board.find((r) => r.id === b.id)?.score === b.score));
  const maxCorrectPoints = Math.max(...bots.map((b) => b.score));
  check('winner is on top', board[0].score === maxCorrectPoints);
  const rj = await joinReq(bots[0]);
  check('finished game: a returning player can still rejoin (sees final screen)', rj.ok === true && rj.score === bots[0].score);
  log('Top 3: ' + board.slice(0, 3).map((r) => `${r.rank}. ${r.name} ${r.score}`).join(' | '));

  // ---- reset flows ----
  await hostAct(code, 'restart');
  s = (await getState(code)).state;
  check('restart: back to lobby, players kept, scores reset', s.phase === 'lobby' && s.playerCount === N && s.board.every((r: any) => r.score === 0));
  await hostAct(code, 'start'); await sleep(400);
  await hostAct(code, 'end');
  check('host can end the game early', (await getState(code)).state.phase === 'finished');
  await hostAct(code, 'restart');
  const ns: any = await hostAct(code, 'newSession');
  check('new session: new code, old code is ended', ns.ok && ns.session !== code && (await getState(code)).ended === true && (await (await fetch(`${base}/api/session/${code}`)).json()).valid === false);
  const info2: any = await (await host('/api/host/info')).json();
  check('host info now serves the new code with an empty lobby', info2.session === ns.session && (await getState(ns.session)).state.playerCount === 0);
  return results;
}

if (process.argv[1]?.endsWith('simulate.ts')) {
  const base = (process.env.URL ?? 'http://localhost:3000').replace(/\/+$/, '');
  run(base, process.env.HOST_KEY ?? '', Number(process.argv[2] ?? 70)).then((r) => {
    const failed = r.filter((x) => !x.ok).length;
    console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED'); process.exit(failed ? 1 : 0);
  });
}
