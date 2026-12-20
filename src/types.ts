export type Phase = 'lobby' | 'question' | 'reveal' | 'finished';

export interface PlayerRow {
  id: string; name: string; score: number; correct: number; rank: number; connected: boolean;
}
export interface PublicQuestion {
  index: number; imageUrl: string | null; imageFile: string; options: string[];
}
export interface GameState {
  serverTime: number; phase: Phase; paused: boolean; qIndex: number; total: number;
  question: PublicQuestion | null; endsAt: number; durationMs: number;
  nextImageUrl: string | null; nextChangeAt: number | null; correctIndex: number | null; answeredCount: number; playerCount: number; connectedCount: number;
  board: PlayerRow[]; joinLocked: boolean; missing: string[];
}
export interface HostInfo {
  joinUrl: string; qr: string; ip: string; ips: { name: string; address: string }[]; port: number; session: string; isPublic: boolean;
}
export interface AnswerResult {
  qIndex: number; choice: number; correct: boolean; correctIndex: number; points: number; totalScore: number;
}
export interface LogoSlot {
  index: number; expected: string; displayName: string; file: string | null; url: string | null; v?: number | string;
}
