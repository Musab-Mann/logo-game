// Pure game rules. No I/O. On Vercel there are no long-running timers, so the phase of a game is a pure function of
// (stored timestamps, current time). Every device and every serverless call therefore agrees on what is happening.
import { LOGO_MANIFEST } from './logo-manifest';
import type { Effect, Phase } from '../types';
import { pointsAt } from '../scoring';
import { FRAME_STEPS } from '../frames';

export const TOTAL = LOGO_MANIFEST.length; // 20
export const QUESTION_MS = Number(process.env.QUESTION_MS) || 15_000; // env override exists only for automated tests
export const REVEAL_MS = Number(process.env.REVEAL_MS) || 5_000;
export const CYCLE_MS = QUESTION_MS + REVEAL_MS;
export const MAX_PLAYERS = 150;
export const CONNECTED_WINDOW_MS = 25_000;

/** One question. `logo` is the index in LOGO_MANIFEST (the order is shuffled every game). Games saved before this
 *  field existed have no `logo`/`effect`/`seed`; readers fall back to the old fixed order and defaults. */
export interface QData { options: string[]; correctIndex: number; logo?: number; effect?: Effect; seed?: number }
export const EFFECTS: Effect[] = ['pixel', 'tiles', 'zoom', 'silhouette'];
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

/** Correct: 200 points at the start, falling to 50 at the last second (see scoring.ts). Wrong or no answer = 0.
 *  Waiting for a clearer picture is safe but cheap; recognising the logo early is what wins. */
export const pointsFor = (correct: boolean, remainingMs: number) => (correct ? pointsAt(remainingMs / QUESTION_MS) : 0);

export const shuffle = <T,>(arr: T[], rnd: (n: number) => number): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** Wrong answers that look like each logo (same colours or shape), so players cannot rule options out at a glance.
 *  Only well-known names, so nobody loses points to a brand they have never heard of. Names outside the 20 logos are
 *  fine: they are only there to confuse. Keep at least 3 per logo. */
export const LOOKALIKES: Record<string, string[]> = {
  GitHub: ['Linux', 'Apple', 'Discord', 'Reddit', 'X (Twitter)', 'TikTok'],
  Microsoft: ['Windows', 'Google', 'Xbox', 'Slack', 'Chrome', 'Instagram'],
  Google: ['Chrome', 'Gmail', 'Microsoft', 'Android', 'YouTube', 'Instagram'],
  Apple: ['Linux', 'GitHub', 'OpenAI', 'X (Twitter)', 'Samsung', 'Android'],
  Amazon: ['AWS', 'Firebase', 'JavaScript', 'Netflix', 'eBay', 'Alibaba'],
  Meta: ['Facebook', 'Messenger', 'Instagram', 'LinkedIn', 'Docker', 'X (Twitter)'],
  OpenAI: ['Gemini', 'Copilot', 'GitHub', 'Apple', 'Linux', 'Notion'],
  NVIDIA: ['Android', 'Spotify', 'Xbox', 'WhatsApp', 'Intel', 'AMD'],
  Docker: ['Azure', 'Meta', 'LinkedIn', 'Facebook', 'Telegram', 'MySQL'],
  Python: ['Java', 'JavaScript', 'C++', 'PHP', 'Docker', 'Linux'],
  JavaScript: ['TypeScript', 'Python', 'Java', 'Node.js', 'HTML', 'Amazon'],
  React: ['Angular', 'Vue.js', 'Node.js', 'Docker', 'Azure', 'X (Twitter)'],
  Android: ['NVIDIA', 'Spotify', 'Xbox', 'WhatsApp', 'Linux', 'Samsung'],
  Linux: ['Ubuntu', 'Windows', 'Apple', 'GitHub', 'Python', 'Firefox'],
  AWS: ['Amazon', 'Azure', 'Google Cloud', 'Firebase', 'Oracle', 'IBM'],
  Azure: ['Microsoft', 'Windows', 'AWS', 'Google Cloud', 'Docker', 'Meta'],
  Firebase: ['Amazon', 'AWS', 'Firefox', 'JavaScript', 'Google', 'Tinder'],
  Figma: ['Slack', 'Google', 'Microsoft', 'Instagram', 'Canva', 'Photoshop'],
  Slack: ['Figma', 'Google', 'Microsoft', 'Microsoft Teams', 'Discord', 'Instagram'],
  LinkedIn: ['Facebook', 'Meta', 'X (Twitter)', 'Docker', 'Azure', 'Telegram'],
};

/** Effects in a random order where the same effect never appears twice in a row. */
export function effectOrder(n: number, rnd: (n: number) => number): Effect[] {
  const out: Effect[] = [];
  while (out.length < n) {
    const block = shuffle(EFFECTS, rnd);
    if (out.length && block[0] === out[out.length - 1]) [block[0], block[block.length - 1]] = [block[block.length - 1], block[0]];
    out.push(...block);
  }
  return out.slice(0, n);
}

/** A new game: logos in a random order, a hiding effect per question, 4 options (correct + 3 look-alikes). */
export function buildQuestions(rnd: (n: number) => number): QData[] {
  const names = LOGO_MANIFEST.map((l) => l.displayName);
  const order = shuffle(LOGO_MANIFEST.map((_, i) => i), rnd);
  const effects = effectOrder(order.length, rnd);
  return order.map((logo, qi) => {
    const right = LOGO_MANIFEST[logo].displayName;
    const pool = [...new Set((LOOKALIKES[right] ?? []).filter((n) => n !== right))];
    const others = shuffle(pool, rnd).slice(0, 3);
    if (others.length < 3) others.push(...shuffle(names.filter((n) => n !== right && !others.includes(n)), rnd).slice(0, 3 - others.length));
    const options = shuffle([right, ...others], rnd);
    return { options, correctIndex: options.indexOf(right), logo, effect: effects[qi], seed: 1 + rnd(2_000_000_000) };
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

/** The hidden step showing right now for the question on screen: 0 at the start, FRAME_STEPS - 1 near the end. */
export function currentStep(tl: Timeline) {
  if (tl.phase !== 'question') return FRAME_STEPS - 1;
  const elapsed = QUESTION_MS - tl.remainingMs; // frozen while paused
  return Math.min(FRAME_STEPS - 1, Math.max(0, Math.floor((elapsed * FRAME_STEPS) / QUESTION_MS)));
}

// Picture rules. `n` is the question number (1-based), not the logo number: the logo order is shuffled every game.
/** Hidden step `step` of question n: once its moment has come (and for questions already played). During a reveal
 *  the first, most hidden step of the next question may be preloaded. */
export function frameAllowed(tl: Timeline, n: number, step: number) {
  const q = n - 1;
  if (!Number.isInteger(step) || step < 0 || step >= FRAME_STEPS || tl.phase === 'lobby') return false;
  if (tl.phase === 'finished' || q < tl.qIndex) return true;
  if (q === tl.qIndex) return tl.phase === 'reveal' || step <= currentStep(tl);
  return tl.phase === 'reveal' && q === tl.qIndex + 1 && step === 0;
}
/** The clean logo of question n: only from its reveal on. */
export function cleanAllowed(tl: Timeline, n: number) {
  const q = n - 1;
  if (tl.phase === 'lobby') return false;
  return tl.phase === 'finished' || q < tl.qIndex || (q === tl.qIndex && tl.phase === 'reveal');
}
