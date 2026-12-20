import crypto from 'node:crypto';
import type { AnswerRec, Db, GameRow, PlayerRec } from './db';
import type { RawBoardRow } from './engine';

/** In-memory storage. For automated tests and `npm run dev:memory` only (single process, lost on restart). */
export class MemoryDb implements Db {
  games = new Map<string, GameRow>();
  players = new Map<string, PlayerRec>();
  answers: (AnswerRec & { gameId: string })[] = [];

  async createGame(code: string, nowMs: number) {
    if ([...this.games.values()].some((g) => g.code === code)) throw Object.assign(new Error('dup'), { code: '23505' });
    const g: GameRow = { id: crypto.randomUUID(), code, status: 'lobby', questions: null, startedAtMs: null, pausedAtMs: null, pausedTotalMs: 0, createdAtMs: nowMs };
    this.games.set(g.id, g); return { ...g };
  }
  async getGameByCode(code: string) { const g = [...this.games.values()].find((x) => x.code === code); return g ? { ...g } : null; }
  async getLatestGame() {
    const l = [...this.games.values()].filter((g) => g.status !== 'closed').sort((a, b) => b.createdAtMs - a.createdAtMs)[0];
    return l ? { ...l } : null;
  }
  async updateGame(id: string, patch: Partial<GameRow>) { const g = this.games.get(id); if (g) Object.assign(g, patch); }
  async deleteGamesOlderThan(ms: number) {
    for (const g of [...this.games.values()]) if (g.createdAtMs < ms) {
      this.games.delete(g.id);
      for (const p of [...this.players.values()]) if (p.gameId === g.id) this.players.delete(p.id);
      this.answers = this.answers.filter((a) => a.gameId !== g.id);
    }
  }
  async resetGame(gameId: string, keepPlayers: boolean) {
    this.answers = this.answers.filter((a) => a.gameId !== gameId);
    if (!keepPlayers) for (const p of [...this.players.values()]) if (p.gameId === gameId) this.players.delete(p.id);
  }
  async getPlayerByTokenHash(gameId: string, tokenHash: string) {
    const p = [...this.players.values()].find((x) => x.gameId === gameId && x.tokenHash === tokenHash); return p ? { ...p } : null;
  }
  async insertPlayer(p: Omit<PlayerRec, 'id'>) { const r = { ...p, id: crypto.randomUUID() }; this.players.set(r.id, r); return { ...r }; }
  async touchPlayer(id: string, ms: number) { const p = this.players.get(id); if (p) p.lastSeenMs = ms; }
  async renamePlayer(id: string, name: string) { const p = this.players.get(id); if (p) p.name = name; }
  async countPlayers(gameId: string) { return [...this.players.values()].filter((p) => p.gameId === gameId).length; }
  async insertAnswer(gameId: string, a: AnswerRec) {
    const existing = this.answers.find((x) => x.playerId === a.playerId && x.qIndex === a.qIndex);
    if (existing) return { inserted: false, existing: { ...existing } };
    this.answers.push({ ...a, gameId }); return { inserted: true };
  }
  async getPlayerAnswers(playerId: string) { return this.answers.filter((a) => a.playerId === playerId).map((a) => ({ ...a })); }
  async countAnswers(gameId: string, qIndex: number) { return this.answers.filter((a) => a.gameId === gameId && a.qIndex === qIndex).length; }
  async board(gameId: string, upto: number): Promise<RawBoardRow[]> {
    return [...this.players.values()].filter((p) => p.gameId === gameId).map((p) => {
      const mine = this.answers.filter((a) => a.playerId === p.id && a.qIndex < upto);
      return { publicId: p.publicId, name: p.name, score: mine.reduce((s, a) => s + a.points, 0), correct: mine.filter((a) => a.correct).length, joinedAtMs: p.joinedAtMs, lastSeenMs: p.lastSeenMs };
    });
  }
}
