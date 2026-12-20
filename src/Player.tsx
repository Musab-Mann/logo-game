import { useEffect, useRef, useState } from 'react';
import { useGameState, useTick, remainingMs, questionProgress, fireConfetti, LETTERS } from './lib';
import { pointsAt } from './scoring';
import LogoCanvas from './LogoCanvas';
import { Icon, Backdrop, AnimatedBoard, RankBadge, Count } from './ui';
import type { AnswerResult } from './types';

const LS = { token: 'btl_token', session: 'btl_session', name: 'btl_name' };
type Screen = 'checking' | 'noqr' | 'invalid' | 'locked' | 'ended' | 'name' | 'joined';
const OPT_GRAD = ['from-sky-500 to-blue-700', 'from-violet-500 to-purple-800', 'from-cyan-500 to-teal-700', 'from-fuchsia-500 to-pink-700'];

function getToken() {
  let t = localStorage.getItem(LS.token);
  if (!t || t.length < 16) {
    // getRandomValues works on plain http (randomUUID does not)
    t = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(LS.token, t);
  }
  return t;
}
const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* not supported (iPhone) */ } };

function Msg({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <Backdrop className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="glass anim-pop grid h-20 w-20 place-items-center rounded-3xl"><Icon name={icon} className="h-10 w-10 text-sky-300" /></div>
      <h1 className="display anim-slide text-3xl">{title}</h1>
      <p className="anim-slide max-w-xs text-white/70" style={{ animationDelay: '.08s' }}>{text}</p>
    </Backdrop>
  );
}

/** Join without the camera: type the code shown on the big screen. Also shown when a saved code has expired. */
function CodeEntry({ title, text }: { title: string; text: string }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const go = async () => {
    if (clean.length < 4 || busy) return;
    setBusy(true); setErr('');
    try {
      const v = await fetch(`/api/session/${encodeURIComponent(clean)}`, { cache: 'no-store' }).then((r) => r.json());
      if (!v.valid) setErr(`No game found with code ${clean}. Check the code on the big screen.`);
      else if (v.locked) setErr('That game has already started, so joining is closed.');
      else { location.assign(`/?s=${clean}`); return; } // same page as scanning the QR code
    } catch { setErr('Connection problem. Check your internet and try again.'); }
    setBusy(false);
  };
  return (
    <Backdrop className="flex h-full flex-col items-center justify-center gap-6 p-6">
      <div className="anim-slide text-center">
        <h1 className="display neon-text text-[2.4rem] leading-[1]">{title}</h1>
        <p className="mx-auto mt-2 max-w-xs text-white/70">{text}</p>
      </div>
      <div className="glass anim-slide w-full max-w-sm rounded-3xl p-6" style={{ animationDelay: '.1s' }}>
        <label className="mb-2 block text-sm font-semibold text-white/80">Game code</label>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={10} autoFocus enterKeyHint="go"
          autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          className="display w-full rounded-2xl border border-white/20 bg-black/30 px-4 py-3 text-center text-3xl tracking-[.25em] outline-none transition focus:border-sky-400 focus:shadow-[0_0_0_4px_rgba(56,189,248,.2)]" placeholder="ABC123" />
        {err && <p className="mt-2 text-rose-300">{err}</p>}
        <button disabled={clean.length < 4 || busy} onClick={go} className="btn-neon display mt-4 w-full rounded-2xl py-3.5 text-2xl">
          {busy ? 'Checking…' : 'Join'}
        </button>
      </div>
      <p className="anim-slide flex items-center gap-2 text-sm text-white/50" style={{ animationDelay: '.2s' }}><Icon name="phone" className="h-4 w-4" />Or scan the QR code with your camera</p>
    </Backdrop>
  );
}

export default function Player() {
  const [screen, setScreen] = useState<Screen>('checking');
  const [name, setName] = useState(localStorage.getItem(LS.name) ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [lockedWorth, setLockedWorth] = useState<number | null>(null); // points a right answer earns, as shown when tapped
  const [code, setCode] = useState<string | null>(null);
  const [imgBad, setImgBad] = useState(false);
  const [prevRank, setPrevRank] = useState<number | null>(null);
  const session = useRef('');
  const joined = useRef(false);
  const canResume = useRef(false);
  const fired = useRef(false);
  const rankRef = useRef<number | null>(null);
  const { st, online, ended } = useGameState({ code, enabled: screen === 'joined' && !!code, token: screen === 'joined' ? getToken() : undefined });
  useTick(100);

  const join = async (nm?: string) => {
    setBusy(true);
    let r: any;
    try {
      r = await fetch('/api/player/join', { method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ session: session.current, token: getToken(), name: nm }) }).then((x) => x.json());
    } catch {
      setBusy(false);
      if (canResume.current) { setTimeout(() => void join(), 2000); return; } // returning player on a bad connection: keep retrying
      setErr('Connection problem. Check your internet and try again.'); setScreen('name'); return;
    }
    setBusy(false);
    if (!r?.ok) {
      joined.current = false; canResume.current = false; setErr(r?.message ?? 'Could not join.');
      setScreen(r?.error === 'locked' ? 'locked' : r?.error === 'invalid' ? 'invalid' : 'name');
      return;
    }
    joined.current = true;
    localStorage.setItem(LS.name, r.name); localStorage.setItem(LS.session, session.current);
    setMe({ id: r.id, name: r.name }); setResult(r.answered ?? null); setErr(''); setCode(session.current); setScreen('joined');
  };

  useEffect(() => {
    const fromUrl = new URLSearchParams(location.search).get('s');
    const stored = localStorage.getItem(LS.session);
    const s = fromUrl ?? stored ?? '';
    if (!s) { setScreen('noqr'); } else {
      session.current = s;
      if (stored !== s) { localStorage.removeItem(LS.token); localStorage.removeItem(LS.name); setName(''); }
      fetch(`/api/session/${encodeURIComponent(s)}`, { cache: 'no-store' }).then((r) => r.json()).then((v) => {
        if (!v.valid) return setScreen('invalid');
        canResume.current = stored === s && !!localStorage.getItem(LS.token) && !!localStorage.getItem(LS.name);
        if (!canResume.current && v.locked) return setScreen('locked');
        if (canResume.current) void join(); else setScreen('name');
      }).catch(() => setScreen('invalid'));
    }
  }, []);

  // the host started a brand-new session (new QR code): this phone's old session is over
  useEffect(() => {
    if (!ended) return;
    joined.current = false; canResume.current = false;
    localStorage.removeItem(LS.token); localStorage.removeItem(LS.session);
    setScreen('ended');
  }, [ended]);

  const qi = st?.question?.index ?? -1;
  const row = st?.board.find((r) => r.id === me?.id);
  useEffect(() => { rankRef.current = row?.rank ?? null; }, [row?.rank]);
  // new question: reset local selection, remember the rank we started this question with
  useEffect(() => { setPending(null); setLockedWorth(null); setImgBad(false); setPrevRank(rankRef.current); }, [qi]);
  // preload the next picture during the reveal so it appears instantly
  useEffect(() => { if (st?.nextImageUrl) new Image().src = `${st.nextImageUrl}&f=0`; }, [st?.nextImageUrl]); // first hidden step of the next question

  useEffect(() => {
    if (st?.phase === 'finished' && !fired.current && row && row.rank <= 3) { fired.current = true; fireConfetti(6000); }
    if (st && st.phase !== 'finished') fired.current = false;
  }, [st?.phase, row?.rank]);

  // right/wrong is only known at the reveal (see AnswerResult): buzz then
  const revealedMine = st?.phase === 'reveal' && st.you && st.you.qIndex === qi && st.you.revealed ? st.you : null;
  useEffect(() => { if (revealedMine) buzz(revealedMine.correct ? [40] : [70, 40, 70]); }, [revealedMine?.qIndex, revealedMine?.correct]);

  const answer = (i: number) => {
    if (!st || st.phase !== 'question' || st.paused || pending !== null || (result && result.qIndex === qi)) return;
    setPending(i); setLockedWorth(pointsAt(1 - questionProgress(st))); buzz(25);
    fetch('/api/player/answer', { method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ session: session.current, token: getToken(), qIndex: qi, choice: i }) })
      .then((x) => x.json())
      .then((r: any) => { if (r?.ok) setResult(r.result); else setPending(null); })
      .catch(() => setPending(null));
  };

  if (screen === 'checking') return <Msg icon="wifi" title="Connecting…" text="One moment." />;
  if (screen === 'noqr') return <CodeEntry title="Join the game" text="Type the code shown on the big screen." />;
  if (screen === 'invalid') return <CodeEntry title="This code has expired" text="Type the code shown on the big screen now, or scan the QR code again." />;
  if (screen === 'locked') return <Msg icon="lock" title="Joining is closed" text={err || 'This game has already started.'} />;
  if (screen === 'ended') return <CodeEntry title="Session ended" text="The host started a new session. Type the new code from the big screen, or scan the new QR code." />;

  if (screen === 'name') {
    return (
      <Backdrop className="flex h-full flex-col items-center justify-center gap-7 p-6">
        <div className="anim-slide text-center">
          <div className="text-sm font-semibold tracking-wide text-sky-300">Microsoft Student Community</div>
          <h1 className="display neon-text text-[2.8rem] leading-[.95]">Broken Tech<br />Logo Challenge</h1>
        </div>
        <div className="glass anim-slide w-full max-w-sm rounded-3xl p-6" style={{ animationDelay: '.1s' }}>
          <label className="mb-2 block text-sm font-semibold text-white/80">Your name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoFocus enterKeyHint="go" autoComplete="off"
            onKeyDown={(e) => e.key === 'Enter' && name.trim() && join(name)}
            className="w-full rounded-2xl border border-white/20 bg-black/30 px-4 py-3.5 text-xl outline-none transition focus:border-sky-400 focus:shadow-[0_0_0_4px_rgba(56,189,248,.2)]" placeholder="e.g. Ayesha" />
          {err && <p className="mt-2 text-rose-300">{err}</p>}
          <button disabled={!name.trim() || busy} onClick={() => join(name)} className="btn-neon display mt-4 w-full rounded-2xl py-3.5 text-2xl">
            {busy ? 'Joining…' : 'Join game'}
          </button>
        </div>
      </Backdrop>
    );
  }

  if (!st || !me) return <Msg icon="wifi" title="Joining…" text="One moment." />;
  // the server's view (st.you) wins: at the reveal it carries correct/points; before that our own POST result is enough
  const mine = (st.you && st.you.qIndex === qi ? st.you : null) ?? (result && result.qIndex === qi ? result : null);
  const score = Math.max(row?.score ?? 0, mine?.totalScore ?? 0);
  const Offline = !online && <div className="bg-rose-600 py-1 text-center text-sm font-bold">Reconnecting…</div>;
  const Top = (
    <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-[max(env(safe-area-inset-top),10px)]">
      <div className="flex min-w-0 items-center gap-2">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-violet-500 text-sm font-black">{me.name.slice(0, 1).toUpperCase()}</span>
        <span className="truncate text-sm font-bold">{me.name}</span>
      </div>
      <div className="flex shrink-0 gap-2 text-sm font-extrabold">
        <span className="glass flex items-center gap-1 rounded-full px-3 py-1"><Icon name="star" fill className="h-4 w-4 text-amber-300" /><Count n={score} /></span>
        {st.phase !== 'lobby' && row && <span className="glass flex items-center gap-1 rounded-full px-3 py-1"><Icon name="trophy" className="h-4 w-4 text-sky-300" />#{row.rank}<span className="font-semibold text-white/50">/{st.playerCount}</span></span>}
      </div>
    </div>
  );

  if (st.phase === 'lobby') {
    return (
      <Backdrop className="flex h-full flex-col">
        {Offline}{Top}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="anim-pop anim-glow grid h-24 w-24 place-items-center rounded-[2rem] bg-gradient-to-br from-sky-500/30 to-violet-500/30"><Icon name="check" className="h-12 w-12 text-emerald-300" /></div>
          <h1 className="display anim-slide text-4xl">You're in, {me.name}!</h1>
          <p className="anim-slide text-white/70" style={{ animationDelay: '.08s' }}>Keep this screen open. The game starts when the host presses Start.</p>
          <div className="glass anim-slide mt-3 flex items-center gap-3 rounded-2xl px-6 py-3" style={{ animationDelay: '.16s' }}>
            <Icon name="users" className="h-6 w-6 text-sky-300" /><b key={st.playerCount} className="display neon-text anim-tick text-4xl">{st.playerCount}</b><span className="text-white/70">players joined</span>
          </div>
        </div>
      </Backdrop>
    );
  }

  if (st.phase === 'finished') {
    const place = row?.rank ?? 0;
    return (
      <Backdrop className="flex h-full flex-col">
        {Offline}{Top}
        <div className="px-4 pb-3 text-center">
          <div className="anim-drop">{place === 1 ? <Icon name="crown" fill className="mx-auto h-16 w-16 text-amber-300 drop-shadow-[0_0_20px_rgba(251,191,36,.8)]" /> : <Icon name="trophy" className="mx-auto h-14 w-14 text-sky-300" />}</div>
          <h1 className="display anim-pop text-4xl"><span className={place === 1 ? 'gold-text' : 'neon-text'}>{row ? (place === 1 ? 'You won!' : `You finished #${place}`) : 'Game over'}</span></h1>
          <p className="text-white/70">{row?.score ?? 0} points · {row?.correct ?? 0} correct</p>
        </div>
        <div className="glass mx-3 mb-[max(env(safe-area-inset-bottom),12px)] min-h-0 flex-1 overflow-y-auto rounded-3xl p-2">
          <AnimatedBoard rows={st.board} limit={10} rowH="52px" meId={me.id} />
          {row && row.rank > 10 && (
            <div className="mt-1 flex items-center gap-3 rounded-2xl bg-sky-400/25 px-3 py-2 ring-1 ring-sky-300/70">
              <RankBadge rank={row.rank} className="h-8 w-8 text-sm" /><span className="flex-1 truncate font-bold">{row.name}</span><span className="font-black tabular-nums">{row.score}</span>
            </div>
          )}
        </div>
      </Backdrop>
    );
  }

  // ---------------- question / reveal ----------------
  const q = st.question!;
  const reveal = st.phase === 'reveal';
  const chosen = mine ? mine.choice : pending;
  const correctIdx = reveal ? (st.correctIndex ?? mine?.correctIndex ?? null) : null;
  const isRight = mine && correctIdx !== null ? mine.choice === correctIdx : null; // null = not revealed yet
  const rem = remainingMs(st);
  const secs = Math.ceil(rem / 1000);
  const frac = st.phase === 'question' ? rem / (st.durationMs || 1) : 0;
  const hot = st.phase === 'question' && rem <= 3000;
  const worth = pointsAt(1 - questionProgress(st)); // what a correct answer is worth right now
  const delta = reveal && prevRank !== null && row ? prevRank - row.rank : 0;

  const cls = (i: number) => {
    if (correctIdx !== null) {
      if (i === correctIdx) return 'bg-gradient-to-br from-emerald-400 to-green-600 ring-4 ring-emerald-200/80 shadow-[0_0_34px_rgba(16,185,129,.75)] anim-success';
      if (i === chosen) return 'bg-gradient-to-br from-rose-500 to-red-700 ring-4 ring-rose-300/80 shadow-[0_0_30px_rgba(244,63,94,.6)] anim-shake';
      return 'bg-white/10 opacity-35 scale-[.97]';
    }
    if (chosen !== null) return i === chosen ? `bg-gradient-to-br ${OPT_GRAD[i]} ring-4 ring-white scale-[1.03] animate-pulse` : 'bg-white/10 opacity-35 scale-[.97]';
    return `bg-gradient-to-br ${OPT_GRAD[i]} active:scale-[.95] active:brightness-125`;
  };

  return (
    <Backdrop className="relative flex h-full flex-col">
      {Offline}{Top}
      <div className="px-3">
        <div className="mb-1 flex items-center justify-between text-xs font-bold text-white/70">
          <span>Question {q.index + 1} <span className="text-white/40">/ {st.total}</span></span>
          <span className={`flex items-center gap-1 text-base font-black tabular-nums ${hot ? 'anim-pulse-red' : 'text-white'}`}>
            {!reveal && !mine && <span className="mr-2 flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-sm text-amber-200"><Icon name="bolt" fill className="h-3.5 w-3.5" />Worth {worth}</span>}
            <Icon name="clock" className="h-4 w-4" />{reveal ? 'Next up…' : <span key={secs} className="anim-tick">{secs}s</span>}
          </span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full transition-[width] duration-100 ease-linear" style={{ width: `${frac * 100}%`, background: hot ? 'linear-gradient(90deg,#f43f5e,#fb7185)' : 'linear-gradient(90deg,#22d3ee,#8b5cf6)', boxShadow: `0 0 12px ${hot ? '#f43f5e' : '#22d3ee'}` }} />
        </div>
      </div>

      <div key={q.index} className="anim-fade stage-3d flex min-h-0 flex-1 items-center justify-center px-3 py-2">
        {q.imageUrl && !imgBad ? (
          <div className="relative" style={{ height: 'clamp(120px, 30dvh, 300px)', maxWidth: '94%', aspectRatio: '1 / 0.82' }}>
            <div className="logo-halo" style={{ filter: 'blur(14px)' }} />
            <div className="logo-card h-full w-full p-2" style={{ borderRadius: 22 }}>
              <LogoCanvas key={q.imageUrl} src={q.imageUrl}
                progress={() => questionProgress(st)} revealed={reveal} onError={() => setImgBad(true)} />
            </div>
          </div>
        ) : (
          <div className="glass flex items-center gap-3 rounded-2xl border-amber-400/60 p-4 text-amber-200"><Icon name="alert" className="h-8 w-8 shrink-0" /><span>The picture isn't loading. Look at the big screen.</span></div>
        )}
      </div>

      <div className="px-3">
        <div className="flex h-14 items-center justify-center">
          {mine && isRight === null ? (
            <div className="anim-fade flex w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-3 py-2 text-white/85">
              <Icon name="lock" className="h-5 w-5 text-sky-300" />
              <span className="display text-xl">Locked in: {LETTERS[mine.choice]}</span>
              <span className="text-sm text-white/60">{lockedWorth != null ? `+${lockedWorth} if right` : 'answer at the reveal'}</span>
            </div>
          ) : mine ? (
            <div key={`r${isRight}`} className={`flex w-full items-center justify-center gap-2 rounded-2xl px-3 py-2 ${isRight ? 'anim-success bg-emerald-500/20 text-emerald-300' : 'anim-shake bg-rose-500/20 text-rose-300'}`}>
              <Icon name={isRight ? 'check' : 'x'} className="h-6 w-6" />
              <span className="display text-xl">{isRight ? 'Correct!' : 'Wrong'}</span>
              {isRight && mine?.points != null && <span className="flex items-center gap-1 rounded-full bg-amber-400/25 px-2 py-0.5 text-sm font-extrabold text-amber-200"><Icon name="bolt" fill className="h-3.5 w-3.5" />+{mine.points}</span>}
              {!isRight && <span className="rounded-full bg-white/15 px-2 py-0.5 text-sm font-extrabold text-white">+0</span>}
              {reveal && delta !== 0 && <span className={`flex items-center text-sm font-extrabold ${delta > 0 ? 'text-emerald-300' : 'text-rose-300'}`}><Icon name={delta > 0 ? 'up' : 'down'} className="h-4 w-4" />{Math.abs(delta)}</span>}
            </div>
          ) : reveal ? (
            <div className="anim-fade flex items-center gap-2 text-white/80"><Icon name="clock" className="h-5 w-5" /><span className="display text-xl">Time's up</span><span className="text-sm">+0 points</span></div>
          ) : pending !== null ? (
            <div className="text-white/80">Locking in your answer…</div>
          ) : (
            <div className="text-center text-sm font-semibold text-white/60">Clearer every second, but worth less. Answer early!</div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 pb-[max(env(safe-area-inset-bottom),12px)]" style={{ height: 'clamp(150px, 27dvh, 240px)' }}>
          {q.options.map((o, i) => (
            <button key={`${q.index}-${i}`} onClick={() => answer(i)} disabled={chosen !== null || reveal || st.paused}
              className={`anim-pop relative flex min-w-0 flex-col items-start justify-center gap-0.5 overflow-hidden rounded-2xl px-3 text-left transition-all duration-300 ${cls(i)}`} style={{ animationDelay: `${i * 0.05}s` }}>
              <span className="grid h-6 w-6 place-items-center rounded-lg bg-black/25 text-xs font-black">{LETTERS[i]}</span>
              <span className="display w-full truncate text-[1.45rem] leading-tight">{o}</span>
              {correctIdx !== null && i === correctIdx && <Icon name="check" className="absolute right-2 top-2 h-6 w-6" />}
              {correctIdx !== null && i === chosen && i !== correctIdx && <Icon name="x" className="absolute right-2 top-2 h-6 w-6" />}
            </button>
          ))}
        </div>
      </div>

      {st.paused && (
        <div className="anim-fade absolute inset-0 z-40 grid place-items-center bg-[#050816]/85 backdrop-blur-sm">
          <div className="text-center"><Icon name="pause" fill className="mx-auto h-16 w-16 text-sky-300" /><div className="display neon-text text-5xl">Paused</div></div>
        </div>
      )}
    </Backdrop>
  );
}
