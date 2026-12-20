export type Phase = 'lobby' | 'question' | 'reveal' | 'finished';

/** How a logo is hidden while a question runs. It clears up a little more every second. */
export type Effect = 'pixel' | 'tiles' | 'zoom' | 'silhouette';

export interface PlayerRow {
  id: string; name: string; score: number; correct: number; rank: number; connected: boolean;
}
export interface PublicQuestion {
  index: number; imageUrl: string | null;
  /** Only set when the picture is missing on the server (so the host can fix it). Never names an existing logo. */
  imageFile: string | null;
  options: string[]; effect: Effect;
}
export interface GameState {
  serverTime: number; phase: Phase; paused: boolean; qIndex: number; total: number;
  question: PublicQuestion | null; endsAt: number; durationMs: number;
  nextImageUrl: string | null; nextChangeAt: number | null; correctIndex: number | null; answeredCount: number; playerCount: number; connectedCount: number;
  board: PlayerRow[]; joinLocked: boolean; missing: string[];
  /** The asking player's answer to the current question (only when the request carries the player's token). */
  you: AnswerResult | null;
}
export interface HostInfo {
  joinUrl: string; qr: string; ip: string; ips: { name: string; address: string }[]; port: number; session: string; isPublic: boolean;
}
/** While the question is running only `choice` is known: whether it was right stays secret until the reveal,
 *  so a player who answers first cannot show their screen to the people next to them. */
export interface AnswerResult {
  qIndex: number; choice: number; revealed: boolean;
  correct?: boolean; correctIndex?: number; points?: number; totalScore?: number;
}
export interface LogoSlot {
  index: number; expected: string; displayName: string; file: string | null; url: string | null; v?: number | string;
  /** The real, unbroken logo (public/logos/clean), shown at the end of the timer and at the reveal. */
  clean?: string | null;
}
