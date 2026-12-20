// Pure game rules. No I/O. On Vercel there are no long-running timers, so the phase of a game is a pure function of
// (stored timestamps, current time). Every device and every serverless call therefore agrees on what is happening.
import { LOGO_MANIFEST } from './logo-manifest';
import type { Phase } from '../types';

export const TOTAL = LOGO_MANIFEST.length; // 20
export const QUESTION_MS = Number(process.env.QUESTION_MS) || 10_000; // env override exists only for automated tests
export const REVEAL_MS = Number(process.env.REVEAL_MS) || 5_000;
export const CYCLE_MS = QUESTION_MS + REVEAL_MS;
export const MAX_PLAYERS = 150;
export const CONNECTED_WINDOW_MS = 25_000;

export interface QData { options: string[]; correctIndex: number }
export type GameStatus = 'lobby' | 'running' | 'finished' | 'closed';
export interface TimelineInput { status: GameStatus; startedAtMs: number | null; pausedAtMs: number | null; pausedTotalMs: number }
export interface Timeline {
  phase: Phase; paused: boolean; qIndex: number; remainingMs: number; endsAt: number; durationMs: number;
  nextChangeAt: number | null; boardUpto: number;
}

export function timeline(g: TimelineInput, now: number): Timeline {
  const none = { remainingMs: 0, endsAt: 0, durationMs: 0, nextChangeAt: null as number | null };
  if (g.status === 'lobby' || g.status === 'closed' || g.startedAtMs == null)
    return { phase: 'lobby', paused: false, qIndex: -1, boardUpto: 0, ...none };
  if (g.status === 'finished') return { phase: 'finished', paused: false, qIndex: TOTAL - 1, boardUpto: TOTAL, ...none };
  const paused = g.pausedAtMs != null;
  const clock = g.pausedAtMs ?? now;
  const elapsed = Math.max(0, clock - g.startedAtMs - g.pausedTotalMs);
  const idx = Math.floor(elapsed / CYCLE_MS);
  if (idx >= TOTAL) return { phase: 'finished', paused: false, qIndex: TOTAL - 1, boardUpto: TOTAL, ...none };
  const within = elapsed - idx * CYCLE_MS;
  const inQuestion = within < QUESTION_MS;
  const remainingMs = inQuestion ? QUESTION_MS - within : CYCLE_MS - within;
  const endsAt = now + remainingMs;
  return {
    phase: inQuestion ? 'question' : 'reveal', paused, qIndex: idx, remainingMs, endsAt,
    durationMs: inQuestion ? QUESTION_MS : REVEAL_MS, nextChangeAt: paused ? null : endsAt,
    boardUpto: inQuestion ? idx : idx + 1,
  };
}

/** 100 points for a correct answer + up to 50 speed bonus. Wrong or no answer = 0. */
export const pointsFor = (correct: boolean, remainingMs: number) =>
  correct ? 100 + Math.round(50 * Math.min(1, Math.max(0, remainingMs) / QUESTION_MS)) : 0;

export const shuffle = <T,>(arr: T[], rnd: (n: number) => number): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** Same rules as the original game: fixed question order, 4 shuffled options (correct + 3 random others). */
export function buildQuestions(rnd: (n: number) => number): QData[] {
  const names = LOGO_MANIFEST.map((l) => l.displayName);
  return LOGO_MANIFEST.map((l) => {
    const others = shuffle(names.filter((n) => n !== l.displayName), rnd).slice(0, 3);
    const options = shuffle([l.displayName, ...others], rnd);
    return { options, correctIndex: options.indexOf(l.displayName) };
  });
}

export interface RawBoardRow { publicId: string; name: string; score: number; correct: number; joinedAtMs: number; lastSeenMs: number }
export function rankRows(rows: RawBoardRow[]) {
  const sorted = [...rows].sort((a, b) => b.score - a.score || b.correct - a.correct || a.joinedAtMs - b.joinedAtMs);
  let rank = 0;
  return sorted.map((r, i) => {
    const prev = sorted[i - 1];
    if (!prev || prev.score !== r.score || prev.correct !== r.correct) rank = i + 1;
    return { ...r, rank };
  });
}

export const cleanName = (raw: unknown) =>
  String(raw ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
export function uniqueName(n: string, taken: string[]) {
  const t = new Set(taken.map((x) => x.toLowerCase()));
  if (!t.has(n.toLowerCase())) return n;
  for (let i = 2; ; i++) { const c = `${n.slice(0, 17)} ${i}`; if (!t.has(c.toLowerCase())) return c; }
}

/** Players may only download the picture of the current / already played questions (plus preloading the next one). */
export function imageAllowed(tl: Timeline, n: number) {
  return (tl.phase !== 'lobby' && n - 1 <= tl.qIndex) ||
    (tl.phase === 'reveal' && n - 1 === tl.qIndex + 1) ||
    (tl.phase === 'lobby' && n === 1);
}
