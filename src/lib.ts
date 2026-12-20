import { useCallback, useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import type { GameState, HostInfo } from './types';

let offset = 0; // serverTime - localTime, refreshed on every state response
export const serverNow = () => Date.now() + offset;

export function remainingMs(s: GameState): number {
  return s.paused ? Math.max(0, s.endsAt - s.serverTime) : Math.max(0, s.endsAt - serverNow());
}

/** 0 when a question starts, 1 when its time is up. Same value on every screen, because it follows the server clock. */
export function questionProgress(s: GameState): number {
  if (s.phase !== 'question') return 1;
  return Math.min(1, Math.max(0, 1 - remainingMs(s) / (s.durationMs || 1)));
}

// ---------------------------------------------------------------------------------------------------------------
// Transport. The original game used a Socket.IO connection. Vercel runs short-lived serverless functions, so the
// same screens now (1) read the game state from /api/state, (2) re-read it exactly when the server timeline says the
// phase changes (nextChangeAt), (3) re-read it instantly when Supabase Realtime announces a host action, and
// (4) poll every few seconds as a safety net. Players' answers/joins are plain POST requests.
// ---------------------------------------------------------------------------------------------------------------
export interface SyncOpts {
  code: string | null; enabled: boolean;
  token?: string;      // player secret (sent as a header, enables heartbeat)
  hostKey?: string;    // host password (host screens poll faster while a question is running)
}

export function useGameState(opts: SyncOpts) {
  const [st, setSt] = useState<GameState | null>(null);
  const [online, setOnline] = useState(true);
  const [ended, setEnded] = useState(false);
  const o = useRef(opts); o.current = opts;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const lastHb = useRef(0);
  const fetchRef = useRef<() => Promise<void>>(async () => {});

  const schedule = useCallback((s: GameState | null) => {
    if (timer.current) clearTimeout(timer.current);
    const host = !!o.current.hostKey;
    let delay = s ? (host ? (s.phase === 'question' ? 1500 : 3000) : 5000) : 2000;
    if (s && s.nextChangeAt != null) {
      const toBoundary = s.nextChangeAt - serverNow() + 30 + Math.random() * 150; // small random spread so phones don't all hit at once
      delay = Math.max(50, Math.min(delay, toBoundary));
    }
    timer.current = setTimeout(() => void fetchRef.current(), delay);
  }, []);

  const fetchState = useCallback(async () => {
    const cur = o.current;
    if (!cur.enabled || !cur.code) return;
    const mine = ++seq.current;
    try {
      const hb = !!cur.token && Date.now() - lastHb.current > 10_000;
      const headers: Record<string, string> = {};
      if (cur.token) headers['x-player-token'] = cur.token;
      const t0 = Date.now();
      const r = await fetch(`/api/state?code=${encodeURIComponent(cur.code)}${hb ? '&hb=1' : ''}`, { cache: 'no-store', headers });
      const t1 = Date.now();
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (mine !== seq.current) return; // a newer request already answered
      if (hb) lastHb.current = Date.now();
      setOnline(true);
      if (d.ended) { setEnded(true); return; }
      const s: GameState = d.state;
      offset = s.serverTime - (t0 + t1) / 2; // compensates for half the round trip
      setSt(s);
      schedule(s);
    } catch {
      if (mine !== seq.current) return;
      setOnline(false);
      schedule(null);
    }
  }, [schedule]);
  fetchRef.current = fetchState;

  useEffect(() => {
    if (!opts.enabled || !opts.code) return;
    setEnded(false);
    void fetchState();
    const onVis = () => { if (document.visibilityState === 'visible') void fetchState(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onVis);
    // Supabase Realtime: instant "refresh" nudges (optional; the game still works with polling only)
    let dead = false;
    let off = () => {};
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (url && anon) {
      import('@supabase/supabase-js').then(({ createClient }) => {
        if (dead) return;
        const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
        const ch = sb.channel(`game-${opts.code}`).on('broadcast', { event: 'refresh' }, () => void fetchRef.current()).subscribe();
        off = () => { void sb.removeChannel(ch); };
      }).catch(() => {});
    }
    return () => {
      dead = true; off();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onVis);
      if (timer.current) clearTimeout(timer.current);
      seq.current++;
    };
  }, [opts.enabled, opts.code, fetchState]);

  return { st, online, ended, refresh: fetchState };
}

// ---- host session (key gate, QR info, actions) ----
export function useHostSession() {
  const [info, setInfo] = useState<HostInfo | null>(null);
  const [gate, setGate] = useState<null | { wrong: boolean; message?: string }>(null);
  const [key, setKey] = useState('');

  const load = useCallback(async (k: string) => {
    try {
      const r = await fetch('/api/host/info', { method: 'POST', cache: 'no-store', headers: { 'x-host-key': k, 'content-type': 'application/json' }, body: '{}' });
      if (r.status === 401) { setGate({ wrong: !!k }); return; }
      const d = await r.json();
      if (!r.ok) { setGate({ wrong: false, message: d.message ?? 'Server error' }); return; }
      setHostKey(k); setKey(k); setInfo(d); setGate(null);
    } catch { setGate({ wrong: false, message: 'Cannot reach the server.' }); }
  }, []);
  useEffect(() => { void load(getHostKey()); }, [load]);

  const sync = useGameState({ code: info?.session ?? null, enabled: !!info, hostKey: key || 'local' });

  const act = useCallback(async (action: string) => {
    if (!info) return;
    const r = await fetch('/api/host/action', { method: 'POST', cache: 'no-store', headers: { 'x-host-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ action, code: info.session }) });
    const d = await r.json().catch(() => ({}));
    if (action === 'newSession' && d?.session) await load(key); // new code: reload QR/join link
    else await sync.refresh();
  }, [info, key, load, sync]);

  return { info, gate, submitKey: (k: string) => load(k), act, ...sync };
}

export function useTick(ms = 100) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function fireConfetti(ms = 7000) {
  const end = Date.now() + ms;
  const colors = ['#38bdf8', '#8b5cf6', '#f472b6', '#facc15', '#34d399'];
  (function frame() {
    confetti({ particleCount: 6, angle: 60, spread: 70, origin: { x: 0, y: 0.85 }, colors });
    confetti({ particleCount: 6, angle: 120, spread: 70, origin: { x: 1, y: 0.85 }, colors });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
}

export const LETTERS = ['A', 'B', 'C', 'D'];
export const OPT_GRADIENTS = [
  'from-sky-500 to-blue-700', 'from-violet-500 to-purple-800',
  'from-cyan-500 to-teal-700', 'from-fuchsia-500 to-pink-700',
];
export const medal = (rank: number) => (rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '');

// ---- host key (public deployments) ----
export const getHostKey = () => sessionStorage.getItem('btl_hostkey') ?? '';
export const setHostKey = (k: string) => sessionStorage.setItem('btl_hostkey', k);
export const withKey = (url: string) => {
  const k = getHostKey();
  return k ? `${url}${url.includes('?') ? '&' : '?'}k=${encodeURIComponent(k)}` : url;
};
