import type { GameStatus, QData, RawBoardRow } from './engine';

export interface GameRow {
  id: string; code: string; status: GameStatus; questions: QData[] | null;
  startedAtMs: number | null; pausedAtMs: number | null; pausedTotalMs: number; createdAtMs: number;
}
export interface PlayerRec { id: string; gameId: string; publicId: string; tokenHash: string; name: string; joinedAtMs: number; lastSeenMs: number }
export interface AnswerRec { playerId: string; qIndex: number; choice: number; correct: boolean; points: number; answeredAtMs: number }

/** Everything the game needs from storage. Implemented for Supabase (production) and memory (tests / local demo). */
export interface Db {
  createGame(code: string, nowMs: number): Promise<GameRow>;
  getGameByCode(code: string): Promise<GameRow | null>;
  getLatestGame(): Promise<GameRow | null>; // newest game that is not closed
  updateGame(id: string, patch: Partial<Pick<GameRow, 'status' | 'questions' | 'startedAtMs' | 'pausedAtMs' | 'pausedTotalMs'>>): Promise<void>;
  deleteGamesOlderThan(ms: number): Promise<void>;
  resetGame(gameId: string, keepPlayers: boolean): Promise<void>;
  getPlayerByTokenHash(gameId: string, tokenHash: string): Promise<PlayerRec | null>;
  insertPlayer(p: Omit<PlayerRec, 'id'>): Promise<PlayerRec>;
  touchPlayer(id: string, ms: number): Promise<void>;
  renamePlayer(id: string, name: string): Promise<void>;
  countPlayers(gameId: string): Promise<number>;
  insertAnswer(gameId: string, a: AnswerRec): Promise<{ inserted: boolean; existing?: AnswerRec }>;
  getPlayerAnswers(playerId: string): Promise<AnswerRec[]>;
  countAnswers(gameId: string, qIndex: number): Promise<number>;
  /** Every player with score/correct counted over questions with index < upto. */
  board(gameId: string, upto: number): Promise<RawBoardRow[]>;
}

export async function getDb(): Promise<Db> {
  const g = globalThis as unknown as { __btlDb?: Db };
  if (g.__btlDb) return g.__btlDb;
  if (process.env.DB_DRIVER === 'memory') {
    if (process.env.VERCEL) throw new Error('DB_DRIVER=memory cannot be used on Vercel. Configure Supabase.');
    g.__btlDb = new (await import('./db-memory')).MemoryDb();
  } else {
    g.__btlDb = new (await import('./db-supabase')).SupabaseDb();
  }
  return g.__btlDb;
}
