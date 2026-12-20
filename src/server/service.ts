import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { getDb, type Db, type GameRow } from './db';
import { LOGO_MANIFEST } from './logo-manifest';
import {
  TOTAL, MAX_PLAYERS, CONNECTED_WINDOW_MS, buildQuestions, cleanName, imageAllowed, pointsFor, rankRows, timeline, uniqueName,
} from './engine';
import { broadcastRefresh } from './realtime';
import type { AnswerResult, GameState, HostInfo, LogoSlot } from '../types';

export interface Ctx { db: Db; now: () => number; rnd: (n: number) => number }
export async function makeCtx(): Promise<Ctx> { return { db: await getDb(), now: () => Date.now(), rnd: (n) => crypto.randomInt(n) }; }

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const makeCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from(crypto.randomBytes(6), (b) => A[b % A.length]).join(''); };
const validCode = (c: unknown): c is string => typeof c === 'string' && /^[A-Z0-9]{4,12}$/.test(c);
const tokenOk = (t: unknown): t is string => typeof t === 'string' && t.length >= 16 && t.length <= 64;
const imgUrl = (code: string, i: number) => {
  const l = LOGO_MANIFEST[i];
  return l?.file ? `/img/${i + 1}?c=${code}&v=${l.v}` : null;
};

// ------------------------------------------------------------------ state
export async function buildState(ctx: Ctx, game: GameRow): Promise<GameState> {
  const now = ctx.now();
  const tl = timeline(game, now);
  const rows = rankRows(await ctx.db.board(game.id, tl.boardUpto));
  const q = tl.phase === 'question' || tl.phase === 'reveal' ? game.questions?.[tl.qIndex] : undefined;
  const answeredCount = q ? await ctx.db.countAnswers(game.id, tl.qIndex) : 0;
  const nextN = tl.phase === 'lobby' ? 0 : tl.phase === 'reveal' && tl.qIndex + 1 < TOTAL ? tl.qIndex + 1 : -1;
  const connected = (r: { lastSeenMs: number }) => now - r.lastSeenMs < CONNECTED_WINDOW_MS;
  return {
    serverTime: now, phase: tl.phase, paused: tl.paused, qIndex: tl.qIndex, total: TOTAL,
    question: q ? { index: tl.qIndex, imageUrl: imgUrl(game.code, tl.qIndex), imageFile: LOGO_MANIFEST[tl.qIndex].expected, options: q.options } : null,
    nextImageUrl: nextN >= 0 ? imgUrl(game.code, nextN) : null,
    nextChangeAt: tl.nextChangeAt,
    endsAt: tl.endsAt, durationMs: tl.durationMs,
    correctIndex: tl.phase === 'reveal' && q ? q.correctIndex : null,
    answeredCount, playerCount: rows.length, connectedCount: rows.filter(connected).length,
    board: rows.map((r) => ({ id: r.publicId, name: r.name, score: r.score, correct: r.correct, rank: r.rank, connected: connected(r) })),
    joinLocked: tl.phase !== 'lobby',
    missing: tl.phase === 'lobby' ? LOGO_MANIFEST.filter((l) => !l.file).map((l) => l.expected) : [],
  };
}

export async function getState(ctx: Ctx, code: string, opts: { token?: string; heartbeat?: boolean } = {}) {
  if (!validCode(code)) return { ended: true as const };
  const game = await ctx.db.getGameByCode(code);
  if (!game || game.status === 'closed') return { ended: true as const };
  if (opts.heartbeat && tokenOk(opts.token)) {
    const p = await ctx.db.getPlayerByTokenHash(game.id, sha(opts.token));
    if (p) await ctx.db.touchPlayer(p.id, ctx.now());
  }
  return { state: await buildState(ctx, game) };
}

export async function sessionCheck(ctx: Ctx, code: string) {
  const game = validCode(code) ? await ctx.db.getGameByCode(code) : null;
  const valid = !!game && game.status !== 'closed';
  return { valid, locked: valid && timeline(game!, ctx.now()).phase !== 'lobby' };
}

// ------------------------------------------------------------------ players
async function resultFor(ctx: Ctx, game: GameRow, playerId: string, qIndex: number): Promise<AnswerResult | null> {
  const answers = await ctx.db.getPlayerAnswers(playerId);
  const a = answers.find((x) => x.qIndex === qIndex);
  const q = game.questions?.[qIndex];
  if (!a || !q) return null;
  return { qIndex, choice: a.choice, correct: a.correct, correctIndex: q.correctIndex, points: a.points, totalScore: answers.reduce((s, x) => s + x.points, 0) };
}

export async function join(ctx: Ctx, input: { session?: unknown; token?: unknown; name?: unknown }) {
  const bad = (error: string, message: string) => ({ ok: false as const, error, message });
  const code = input.session;
  const game = validCode(code) ? await ctx.db.getGameByCode(code) : null;
  if (!game || game.status === 'closed') return bad('invalid', 'This QR code is no longer valid. Scan the code on the projector again.');
  if (!tokenOk(input.token)) return bad('invalid', 'Something went wrong. Scan the QR code again.');
  const tl = timeline(game, ctx.now());
  let p = await ctx.db.getPlayerByTokenHash(game.id, sha(input.token));
  if (!p) {
    if (tl.phase !== 'lobby') return bad('locked', 'This game has already started, so joining is closed.');
    const names = (await ctx.db.board(game.id, 0)).map((r) => r.name);
    if (names.length >= MAX_PLAYERS) return bad('full', 'This game is full.');
    const name = cleanName(input.name);
    if (!name) return bad('name', 'Enter your name to join.');
    p = await ctx.db.insertPlayer({
      gameId: game.id, publicId: crypto.randomBytes(6).toString('hex'), tokenHash: sha(input.token),
      name: uniqueName(name, names), joinedAtMs: ctx.now(), lastSeenMs: ctx.now(),
    });
    // Serverless calls run in parallel, so two people typing the same name in the same instant can both pass the check
    // above. Resolve it deterministically: among identical names the earliest joiner keeps it, the others get " 2", " 3"...
    const wanted = cleanName(input.name).toLowerCase();
    const rows = (await ctx.db.board(game.id, 0)).filter((r) => r.name.toLowerCase() === p!.name.toLowerCase() || r.name.toLowerCase() === wanted);
    if (rows.length > 1) {
      rows.sort((x, y) => x.joinedAtMs - y.joinedAtMs || x.publicId.localeCompare(y.publicId));
      const idx = rows.findIndex((r) => r.publicId === p!.publicId);
      if (idx > 0) {
        const all = (await ctx.db.board(game.id, 0)).filter((r) => r.publicId !== p!.publicId).map((r) => r.name);
        const base = cleanName(input.name);
        const want = `${base.slice(0, 17)} ${idx + 1}`;
        const fresh = all.some((n) => n.toLowerCase() === want.toLowerCase()) ? uniqueName(base, all) : want;
        await ctx.db.renamePlayer(p.id, fresh);
        p = { ...p, name: fresh };
      }
    }
    await broadcastRefresh(game.code);
  } else {
    await ctx.db.touchPlayer(p.id, ctx.now());
  }
  const answered = tl.phase === 'question' || tl.phase === 'reveal' ? await resultFor(ctx, game, p.id, tl.qIndex) : null;
  const score = (await ctx.db.getPlayerAnswers(p.id)).reduce((s, a) => s + a.points, 0);
  return { ok: true as const, id: p.publicId, name: p.name, score, answered };
}

export async function answer(ctx: Ctx, input: { session?: unknown; token?: unknown; qIndex?: unknown; choice?: unknown }) {
  const fail = (error: string) => ({ ok: false as const, error });
  const game = validCode(input.session) ? await ctx.db.getGameByCode(input.session) : null;
  if (!game || !tokenOk(input.token)) return fail('closed');
  const p = await ctx.db.getPlayerByTokenHash(game.id, sha(input.token));
  const tl = timeline(game, ctx.now());
  if (!p || tl.phase !== 'question' || tl.paused) return fail('closed');
  if (input.qIndex !== tl.qIndex) return fail('stale');
  const choice = Number(input.choice);
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) return fail('bad');
  const q = game.questions?.[tl.qIndex];
  if (!q) return fail('closed');
  const correct = choice === q.correctIndex;
  const points = pointsFor(correct, tl.remainingMs);
  // The database enforces one answer per player per question (unique constraint): the first answer wins and can never change.
  await ctx.db.insertAnswer(game.id, { playerId: p.id, qIndex: tl.qIndex, choice, correct, points, answeredAtMs: ctx.now() });
  const result = await resultFor(ctx, game, p.id, tl.qIndex);
  return result ? { ok: true as const, result } : fail('closed');
}

// ------------------------------------------------------------------ host
async function ensureGame(ctx: Ctx): Promise<GameRow> {
  const latest = await ctx.db.getLatestGame();
  if (latest) return latest;
  for (let i = 0; i < 5; i++) {
    try { return await ctx.db.createGame(makeCode(), ctx.now()); } catch (e: any) { if (e?.code !== '23505') throw e; }
  }
  throw new Error('Could not create a game code');
}

export async function hostInfo(ctx: Ctx, baseUrl: string): Promise<HostInfo> {
  const game = await ensureGame(ctx);
  const base = (process.env.PUBLIC_URL || baseUrl).replace(/\/+$/, '');
  const joinUrl = `${base}/?s=${game.code}`;
  const qr = await QRCode.toDataURL(joinUrl, { width: 800, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0b1230', light: '#ffffff' } });
  return { joinUrl, qr, ip: '', ips: [], port: 0, session: game.code, isPublic: true };
}

export type HostAction = 'start' | 'pause' | 'resume' | 'end' | 'restart' | 'newSession';
export async function hostAction(ctx: Ctx, code: unknown, action: unknown) {
  const game = validCode(code) ? await ctx.db.getGameByCode(code) : null;
  if (!game || game.status === 'closed') return { ok: false as const, error: 'invalid' };
  const now = ctx.now();
  const tl = timeline(game, now);
  let session = game.code;
  switch (action as HostAction) {
    case 'start': {
      if (game.status !== 'lobby' || (await ctx.db.countPlayers(game.id)) === 0) break;
      await ctx.db.updateGame(game.id, { status: 'running', questions: buildQuestions(ctx.rnd), startedAtMs: now, pausedAtMs: null, pausedTotalMs: 0 });
      break;
    }
    case 'pause':
      if (game.status === 'running' && !tl.paused && (tl.phase === 'question' || tl.phase === 'reveal')) await ctx.db.updateGame(game.id, { pausedAtMs: now });
      break;
    case 'resume':
      if (game.status === 'running' && game.pausedAtMs != null) await ctx.db.updateGame(game.id, { pausedAtMs: null, pausedTotalMs: game.pausedTotalMs + (now - game.pausedAtMs) });
      break;
    case 'end':
      if (game.status === 'running') await ctx.db.updateGame(game.id, { status: 'finished', pausedAtMs: null });
      break;
    case 'restart': // keep players, reset scores, back to the lobby
      await ctx.db.resetGame(game.id, true);
      await ctx.db.updateGame(game.id, { status: 'lobby', questions: null, startedAtMs: null, pausedAtMs: null, pausedTotalMs: 0 });
      break;
    case 'newSession': { // new QR code, all players removed
      await ctx.db.updateGame(game.id, { status: 'closed' });
      const fresh = await ctx.db.createGame(makeCode(), now);
      session = fresh.code;
      await ctx.db.deleteGamesOlderThan(now - 36 * 3600_000);
      break;
    }
    default: return { ok: false as const, error: 'bad action' };
  }
  await broadcastRefresh(game.code);
  if (session !== game.code) await broadcastRefresh(session);
  return { ok: true as const, session };
}

// ------------------------------------------------------------------ images
export async function imageAccessible(ctx: Ctx, code: unknown, n: number) {
  const game = validCode(code) ? await ctx.db.getGameByCode(code) : null;
  if (!game || game.status === 'closed') return false;
  return imageAllowed(timeline(game, ctx.now()), n);
}
export const imageFile = (n: number) => LOGO_MANIFEST[n - 1]?.file ?? null;
export const adminLogos = (): LogoSlot[] => LOGO_MANIFEST.map((l) => ({
  index: l.index, expected: l.expected, displayName: l.displayName, file: l.file, v: l.v,
  url: l.file ? `/logos/${encodeURIComponent(l.file)}?v=${l.v}` : null,
}));
