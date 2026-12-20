import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AnswerRec, Db, GameRow, PlayerRec } from './db';
import type { RawBoardRow } from './engine';

// Server only. Uses the service-role key, which never reaches the browser (no NEXT_PUBLIC_ prefix).
function makeClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase is not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
const num = (v: unknown) => (v == null ? null : Number(v));
const toGame = (r: any): GameRow => ({
  id: r.id, code: r.code, status: r.status, questions: r.questions ?? null, startedAtMs: num(r.started_at_ms),
  pausedAtMs: num(r.paused_at_ms), pausedTotalMs: Number(r.paused_total_ms ?? 0), createdAtMs: Number(r.created_at_ms),
});
const toPlayer = (r: any): PlayerRec => ({
  id: r.id, gameId: r.game_id, publicId: r.public_id, tokenHash: r.token_hash, name: r.name,
  joinedAtMs: Number(r.joined_at_ms), lastSeenMs: Number(r.last_seen_ms),
});
const toAnswer = (r: any): AnswerRec => ({
  playerId: r.player_id, qIndex: r.q_index, choice: r.choice, correct: r.correct, points: r.points, answeredAtMs: Number(r.answered_at_ms),
});
function check<T>(res: { data: T; error: any }): T { if (res.error) throw res.error; return res.data; }

export class SupabaseDb implements Db {
  private sb = makeClient();

  async createGame(code: string, nowMs: number) {
    return toGame(check(await this.sb.from('games').insert({ code, status: 'lobby', created_at_ms: nowMs }).select().single()));
  }
  async getGameByCode(code: string) {
    const r = check(await this.sb.from('games').select('*').eq('code', code).maybeSingle());
    return r ? toGame(r) : null;
  }
  async getLatestGame() {
    const r = check(await this.sb.from('games').select('*').neq('status', 'closed').order('created_at_ms', { ascending: false }).limit(1).maybeSingle());
    return r ? toGame(r) : null;
  }
  async updateGame(id: string, p: Partial<Pick<GameRow, 'status' | 'questions' | 'startedAtMs' | 'pausedAtMs' | 'pausedTotalMs'>>) {
    const row: Record<string, unknown> = {};
    if ('status' in p) row.status = p.status;
    if ('questions' in p) row.questions = p.questions;
    if ('startedAtMs' in p) row.started_at_ms = p.startedAtMs;
    if ('pausedAtMs' in p) row.paused_at_ms = p.pausedAtMs;
    if ('pausedTotalMs' in p) row.paused_total_ms = p.pausedTotalMs;
    check(await this.sb.from('games').update(row).eq('id', id));
  }
  async deleteGamesOlderThan(ms: number) { check(await this.sb.from('games').delete().lt('created_at_ms', ms)); } // cascades to players/answers
  async resetGame(gameId: string, keepPlayers: boolean) {
    if (keepPlayers) check(await this.sb.from('answers').delete().eq('game_id', gameId));
    else check(await this.sb.from('players').delete().eq('game_id', gameId)); // answers cascade
  }
  async getPlayerByTokenHash(gameId: string, tokenHash: string) {
    const r = check(await this.sb.from('players').select('*').eq('game_id', gameId).eq('token_hash', tokenHash).maybeSingle());
    return r ? toPlayer(r) : null;
  }
  async insertPlayer(p: Omit<PlayerRec, 'id'>) {
    return toPlayer(check(await this.sb.from('players').insert({
      game_id: p.gameId, public_id: p.publicId, token_hash: p.tokenHash, name: p.name, joined_at_ms: p.joinedAtMs, last_seen_ms: p.lastSeenMs,
    }).select().single()));
  }
  async touchPlayer(id: string, ms: number) { check(await this.sb.from('players').update({ last_seen_ms: ms }).eq('id', id)); }
  async renamePlayer(id: string, name: string) { check(await this.sb.from('players').update({ name }).eq('id', id)); }
  async countPlayers(gameId: string) {
    const res = await this.sb.from('players').select('id', { count: 'exact', head: true }).eq('game_id', gameId);
    if (res.error) throw res.error; return res.count ?? 0;
  }
  async insertAnswer(gameId: string, a: AnswerRec) {
    const res = await this.sb.from('answers').insert({
      game_id: gameId, player_id: a.playerId, q_index: a.qIndex, choice: a.choice, correct: a.correct, points: a.points, answered_at_ms: a.answeredAtMs,
    });
    if (!res.error) return { inserted: true };
    if (res.error.code === '23505') { // unique (player_id, q_index): the first answer wins, answers can never change
      const ex = check(await this.sb.from('answers').select('*').eq('player_id', a.playerId).eq('q_index', a.qIndex).single());
      return { inserted: false, existing: toAnswer(ex) };
    }
    throw res.error;
  }
  async getPlayerAnswers(playerId: string) { return (check(await this.sb.from('answers').select('*').eq('player_id', playerId)) as any[]).map(toAnswer); }
  async countAnswers(gameId: string, qIndex: number) {
    const res = await this.sb.from('answers').select('id', { count: 'exact', head: true }).eq('game_id', gameId).eq('q_index', qIndex);
    if (res.error) throw res.error; return res.count ?? 0;
  }
  async board(gameId: string, upto: number): Promise<RawBoardRow[]> {
    const rows = check(await this.sb.rpc('game_board', { p_game: gameId, p_upto: upto })) as any[];
    return rows.map((r) => ({ publicId: r.public_id, name: r.name, score: Number(r.score), correct: Number(r.correct), joinedAtMs: Number(r.joined_at_ms), lastSeenMs: Number(r.last_seen_ms) }));
  }
}
