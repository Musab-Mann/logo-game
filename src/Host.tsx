import { useEffect, useRef, useState } from 'react';
import { useHostSession, useTick, remainingMs, questionProgress, fireConfetti, LETTERS, withKey } from './lib';
import LogoCanvas, { EFFECT_NAMES } from './LogoCanvas';
import { pointsAt } from './scoring';
import { Icon, Backdrop, AnimatedBoard, RankBadge, Count } from './ui';
import type { GameState, HostInfo, LogoSlot, PlayerRow } from './types';

type Act = (a: string) => void;

/** "Click again to confirm" without the browser's confirm() pop-up, which some browsers, kiosk/projector setups and
 *  embedded previews block silently (the button then seemed to do nothing). The first click arms a button for 4 s. */
function useArmed() {
  const [armed, setArmed] = useState<string | null>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  /** Returns true when `id` was already armed (= confirmed); otherwise arms it and returns false. */
  const confirmTwice = (id: string) => {
    if (t.current) clearTimeout(t.current);
    if (armed === id) { setArmed(null); return true; }
    setArmed(id); t.current = setTimeout(() => setArmed(null), 4000);
    return false;
  };
  return { armed, confirmTwice };
}

const OPT = ['#38bdf8', '#a78bfa', '#2dd4bf', '#f472b6'];

function Pips({ index, total }: { index: number; total: number }) {
  return (
    <div className="flex gap-[.5vh]">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-[1.3vh] w-[1.9vh] rounded-full transition-all duration-500 ${i < index ? 'bg-sky-400' : i === index ? 'bg-pink-400 shadow-[0_0_14px_#f472b6] scale-y-150' : 'bg-white/15'}`} />
      ))}
    </div>
  );
}

function Ring({ rem, total, label }: { rem: number; total: number; label: string }) {
  const R = 88, C = 2 * Math.PI * R;
  const frac = Math.max(0, Math.min(1, rem / total));
  const secs = Math.ceil(rem / 1000);
  const hot = rem <= 3000 && label === 'Time left';
  const col = hot ? '#fb7185' : '#22d3ee';
  return (
    <div className="relative mx-auto aspect-square w-[27vh]">
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
        <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={col} /><stop offset="1" stopColor={hot ? '#f43f5e' : '#8b5cf6'} /></linearGradient></defs>
        <circle cx="100" cy="100" r={R} stroke="rgba(255,255,255,.1)" strokeWidth="13" fill="none" />
        <circle cx="100" cy="100" r={R} fill="none" strokeWidth="13" strokeLinecap="round" stroke="url(#rg)"
          strokeDasharray={C} strokeDashoffset={C * (1 - frac)} style={{ filter: `drop-shadow(0 0 9px ${col})` }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <div className="text-center leading-none">
          <span key={secs} className={`display anim-tick text-[12.5vh] ${hot ? 'anim-pulse-red' : ''}`}>{secs}</span>
          <div className="mt-[.6vh] text-[2vh] font-semibold text-white/60">{label === 'Time left' ? 'seconds' : ''}</div>
        </div>
      </div>
    </div>
  );
}

function Title({ small = false }: { small?: boolean }) {
  return (
    <div className="text-center">
      <div className={`font-semibold tracking-wide text-sky-300 ${small ? 'text-[1.9vh]' : 'text-[2.4vh]'}`}>Microsoft Student Community</div>
      <h1 className={`display neon-text leading-[.95] ${small ? 'text-[4vh]' : 'text-[9.5vh]'}`}>Broken Tech<br />Logo Challenge</h1>
    </div>
  );
}

function Lobby({ st, info, act }: { st: GameState; info: HostInfo; act: Act }) {
  const { armed, confirmTwice } = useArmed();
  const start = () => {
    if (st.missing.length && !confirmTwice('start')) return; // images missing: second click starts anyway
    act('start');
  };
  const steps = [['phone', 'Scan or type the code'], ['users', 'Enter your name'], ['bolt', 'Race the clock']];
  const site = info.joinUrl.replace(/^https?:\/\//, '').replace(/\/?\?.*$/, ''); // e.g. "my-game.vercel.app" 
  return (
    <Backdrop className="grid h-full w-full grid-cols-[5fr_6fr] gap-[3vw] p-[3vw]">
      <div className="flex flex-col items-center justify-center gap-[2.2vh]">
        <Title />
        <div className="relative">
          <div className="logo-halo" style={{ inset: '-4%' }} />
          <div className="glass anim-pop rounded-[3vh] p-[1.6vh] text-center">
            <img src={info.qr} alt="Join QR code" className="h-[31vh] w-[31vh] rounded-[2vh] bg-white" />
          </div>
        </div>
        <div className="flex gap-[2vw]">
          {steps.map(([ic, t], i) => (
            <div key={t} className="anim-slide flex items-center gap-[.8vw] text-[2.1vh] font-semibold text-white/85" style={{ animationDelay: `${0.15 * i + 0.2}s` }}>
              <span className="grid h-[4.4vh] w-[4.4vh] place-items-center rounded-full bg-white/10"><Icon name={ic} className="h-[2.4vh] w-[2.4vh] text-sky-300" /></span>{t}
            </div>
          ))}
        </div>
        {/* for phones that cannot scan: open the site and type the code */}
        <div className="glass anim-slide flex items-center gap-[1.4vw] rounded-[2.4vh] px-[1.6vw] py-[1.2vh]" style={{ animationDelay: '.6s' }}>
          <div className="text-left text-[1.9vh] leading-tight text-white/70">Can't scan? Go to<br /><b className="text-[2.3vh] text-white">{site}</b><br />and type the code</div>
          <div className="display neon-text text-[6.4vh] leading-none tracking-[.18em] tabular-nums">{info.session}</div>
        </div>
      </div>
      <div className="flex min-h-0 flex-col gap-[2vh]">
        <div className="flex items-end justify-between">
          <h2 className="display flex items-center gap-3 text-[5vh]"><Icon name="users" className="h-[5vh] w-[5vh] text-sky-300" />Players joined</h2>
          <div key={st.playerCount} className="display neon-text anim-tick text-[13vh] leading-none tabular-nums">{st.playerCount}</div>
        </div>
        <div className="glass flex min-h-0 flex-1 flex-wrap content-start gap-[1.2vh] overflow-hidden rounded-[3vh] p-[2.2vh]">
          {[...st.board].reverse().map((p) => (
            <span key={p.id} className={`anim-pop rounded-full border border-white/20 bg-gradient-to-r from-sky-500/20 to-violet-500/20 px-[1.6vh] py-[.7vh] text-[2.8vh] font-bold ${p.connected ? '' : 'opacity-40'}`}>{p.name}</span>
          ))}
          {st.playerCount === 0 && <div className="m-auto flex items-center gap-3 text-[3vh] text-white/50"><Icon name="wifi" className="h-[3.4vh] w-[3.4vh] anim-float" />Waiting for the first player…</div>}
        </div>
        {st.missing.length > 0 && (
          <div className="flex items-center gap-3 rounded-2xl border border-amber-400/60 bg-amber-500/15 px-5 py-3 text-[2.1vh] text-amber-200">
            <Icon name="alert" className="h-[3vh] w-[3vh] shrink-0" />{st.missing.length} logo image{st.missing.length > 1 ? 's' : ''} missing in public/logos: {st.missing.slice(0, 3).join(', ')}{st.missing.length > 3 ? '…' : ''}
          </div>
        )}
        <button disabled={st.playerCount === 0} onClick={start} className="btn-neon display rounded-[2.4vh] py-[2.4vh] text-[4.6vh]">
          <span className="flex items-center justify-center gap-3"><Icon name="play" className="h-[4vh] w-[4vh]" fill />{armed === 'start' ? 'Images missing: click again to start' : 'Start game'}</span>
        </button>
      </div>
    </Backdrop>
  );
}

function QuestionView({ st }: { st: GameState }) {
  const q = st.question!;
  const rem = remainingMs(st);
  const reveal = st.phase === 'reveal';
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [q.imageUrl]);
  useEffect(() => { if (st.nextImageUrl) new Image().src = withKey(`${st.nextImageUrl}&f=0`); }, [st.nextImageUrl]); // first hidden step of the next question
  return (
    <Backdrop className="flex h-full w-full flex-col gap-[2vh] p-[2.2vw]">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-[1.4vw]">
          <span className="display neon-text text-[4.4vh]">Question {q.index + 1}<span className="text-white/40">/{st.total}</span></span>
          <Pips index={q.index} total={st.total} />
        </div>
        <div className="glass flex items-center gap-3 rounded-full px-[1.6vw] py-[.8vh] text-[2.6vh] font-bold">
          <Icon name="users" className="h-[3vh] w-[3vh] text-sky-300" />
          <span className="tabular-nums">{st.answeredCount}<span className="text-white/50"> / {st.connectedCount} answered</span></span>
        </div>
      </div>

      <div key={q.index} className="anim-fade grid min-h-0 flex-1 grid-cols-[1.75fr_1fr] gap-[2.2vw]">
        <div className="flex min-h-0 flex-col gap-[2vh]">
          <div className="stage-3d relative flex min-h-0 flex-1 items-center justify-center">
            {q.imageUrl && !bad ? (
              <div className="relative" style={{ height: '50vh', maxWidth: '100%', aspectRatio: '1 / 0.82' }}>
                <div className="logo-halo" />
                <div className="logo-card h-full w-full p-[1.6vh]">
                  <LogoCanvas key={q.imageUrl} src={withKey(q.imageUrl)}
                    progress={() => questionProgress(st)} revealed={reveal} onError={() => setBad(true)} />
                </div>
                {!reveal && <div className="absolute -top-[4.6vh] left-0 rounded-full bg-white/10 px-[1.2vw] py-[.5vh] text-[2vh] font-bold text-white/75">{EFFECT_NAMES[q.effect]}</div>}
                <div className="logo-shadow" />
              </div>
            ) : (
              <div className="glass flex items-center gap-4 rounded-3xl border-amber-400/70 p-8 text-[3vh] text-amber-200">
                <Icon name="alert" className="h-[6vh] w-[6vh] shrink-0" />
                <div>Image missing or unreadable<br /><b>{q.imageFile ?? 'This question\'s picture could not be read'}</b><div className="text-[2vh] opacity-80">Add it to public/logos. It appears here automatically.</div></div>
              </div>
            )}
          </div>
          <div className="grid grid-cols-4 gap-[1.2vw]">
            {q.options.map((o, i) => {
              const ok = reveal && i === st.correctIndex, dim = reveal && !ok;
              return (
                <div key={i} className={`flex items-center gap-[.8vw] rounded-[2.2vh] border px-[1vw] py-[2vh] text-[3.5vh] font-extrabold transition-all duration-500 ${
                  ok ? 'anim-success border-emerald-300 bg-emerald-500/45 shadow-[0_0_46px_rgba(52,211,153,.65)]' : dim ? 'border-white/10 bg-white/5 opacity-30 scale-95' : 'glass'}`}>
                  <span className="grid h-[5.6vh] w-[5.6vh] shrink-0 place-items-center rounded-[1.4vh] text-[3.2vh] font-black text-[#050816]" style={{ background: OPT[i] }}>{LETTERS[i]}</span>
                  <span className="min-w-0 flex-1 truncate">{o}</span>
                  {ok && <Icon name="check" className="h-[4vh] w-[4vh] shrink-0 text-emerald-200" />}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-[2vh]">
          <div className="glass rounded-[3vh] px-4 py-[2vh] text-center">
            <div className="mb-[.6vh] flex items-center justify-center gap-2 text-[2.4vh] font-bold text-white/70">
              <Icon name="clock" className="h-[2.6vh] w-[2.6vh]" />{reveal ? 'Next question in' : 'Time left'}
            </div>
            <Ring rem={rem} total={st.durationMs || 1} label={reveal ? 'Next' : 'Time left'} />
            {!reveal && (
              <div className="mt-[1vh] flex items-center justify-center gap-2 text-[2.6vh] font-extrabold text-amber-200">
                <Icon name="bolt" fill className="h-[2.8vh] w-[2.8vh]" />Right answer now worth <span className="tabular-nums">{pointsAt(1 - questionProgress(st))}</span>
              </div>
            )}
          </div>
          <div className="glass flex min-h-0 flex-1 flex-col overflow-hidden rounded-[3vh] p-[2vh]">
            <div className="display mb-[1vh] flex items-center gap-3 text-[3.2vh]"><Icon name="trophy" className="h-[3.4vh] w-[3.4vh] text-amber-300" /><span className="neon-text">{reveal ? 'Standings' : 'Leaderboard'}</span></div>
            <div className="min-h-0 flex-1 overflow-hidden"><AnimatedBoard rows={st.board} limit={7} rowH="7.4vh" text="text-[2.5vh]" /></div>
            {st.board.length === 0 && <div className="text-white/50">No players yet</div>}
          </div>
        </div>
      </div>
    </Backdrop>
  );
}

function Finished({ st }: { st: GameState }) {
  const b = st.board;
  const podium: [PlayerRow | undefined, number, string, number][] = [
    [b[1], 26, 'from-slate-200 via-slate-400 to-slate-600', 0.6], [b[0], 38, 'from-yellow-200 via-amber-400 to-amber-600', 1.2], [b[2], 19, 'from-orange-300 via-amber-600 to-amber-800', 0.2],
  ];
  return (
    <Backdrop className="flex h-full w-full flex-col gap-[1.6vh] p-[2.2vw]">
      <div className="pointer-events-none absolute left-1/2 top-[20%] h-0 w-0"><div className="rays" style={{ width: '110vmax', height: '110vmax', left: '-55vmax', top: '-55vmax' }} /></div>
      <div className="relative text-center">
        <div className="display flex items-center justify-center gap-3 text-[3vh] text-sky-300"><Icon name="trophy" className="h-[3.4vh] w-[3.4vh]" />Final results</div>
        {b[0] ? (
          <>
            <Icon name="crown" fill className="anim-drop mx-auto h-[9vh] w-[9vh] text-amber-300 drop-shadow-[0_0_24px_rgba(251,191,36,.8)]" />
            <div className="display gold-text shimmer anim-pop text-[10vh] leading-none">{b[0].name}</div>
            <div className="mt-[.6vh] text-[3.2vh] font-bold text-white/85">{b[0].score} points · {b[0].correct} correct</div>
          </>
        ) : <div className="display text-[8vh]">No winner</div>}
      </div>
      <div className="relative flex items-end justify-center gap-[1.6vw]">
        {podium.map(([p, h, grad, delay], i) => p && (
          <div key={p.id} className="flex w-[24vw] flex-col items-center">
            <div className="anim-pop text-center" style={{ animationDelay: `${delay + 0.9}s` }}>
              <div className="max-w-[24vw] truncate text-[3.8vh] font-extrabold">{p.name}</div>
              <div className="text-[2.4vh] text-white/70">{p.score} pts · {p.correct} ✓</div>
            </div>
            <div className={`anim-bar mt-[1vh] grid w-full place-items-start justify-center rounded-t-[3vh] bg-gradient-to-b ${grad} pt-[1.2vh] shadow-[0_0_50px_rgba(251,191,36,.25)]`}
              style={{ height: `${h}vh`, animationDelay: `${delay}s` }}>
              <span className="display text-[8vh] leading-none text-black/55">{p.rank}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="glass relative min-h-0 flex-1 overflow-hidden rounded-[3vh] p-[1.6vh]">
        <div className="grid grid-cols-2 gap-x-[2vw] gap-y-[.8vh] text-[2.2vh]">
          {b.slice(3, 19).map((r) => (
            <div key={r.id} className="anim-slide flex items-center gap-3 rounded-xl bg-white/[.06] px-3 py-[.6vh]">
              <RankBadge rank={r.rank} className="h-[3.6vh] w-[3.6vh] text-[1.9vh]" />
              <span className="min-w-0 flex-1 truncate font-semibold">{r.name}</span>
              <span className="text-emerald-300">{r.correct} ✓</span>
              <span className="w-[5ch] text-right font-black tabular-nums">{r.score}</span>
            </div>
          ))}
        </div>
        {b.length > 19 && <div className="mt-1 text-center text-[1.9vh] text-white/50">+ {b.length - 19} more players</div>}
      </div>
    </Backdrop>
  );
}

function Controls({ st, act }: { st: GameState; act: Act }) {
  const { armed, confirmTwice } = useArmed();
  const btn = 'btn-ghost flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold';
  const warn = 'flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-bold text-white';
  const live = st.phase === 'question' || st.phase === 'reveal';
  return (
    <div className={`fixed bottom-3 left-1/2 z-50 flex w-max max-w-[96vw] -translate-x-1/2 flex-wrap justify-center gap-2 rounded-2xl bg-[#050816]/70 p-2 backdrop-blur transition-opacity duration-300 hover:opacity-100 ${armed ? 'opacity-100' : 'opacity-20'}`}>
      {live && (st.paused
        ? <button className={btn} onClick={() => act('resume')}><Icon name="play" className="h-4 w-4" fill />Resume</button>
        : <button className={btn} onClick={() => act('pause')}><Icon name="pause" className="h-4 w-4" fill />Pause</button>)}
      {st.phase !== 'lobby' && st.phase !== 'finished' &&
        <button className={armed === 'end' ? warn : btn} onClick={() => confirmTwice('end') && act('end')}><Icon name="stop" className="h-4 w-4" fill />{armed === 'end' ? 'Click again to end the game' : 'End game'}</button>}
      <button className={armed === 'restart' ? warn : btn} onClick={() => (st.phase === 'lobby' || confirmTwice('restart')) && act('restart')}><Icon name="redo" className="h-4 w-4" />{armed === 'restart' ? 'Click again: scores reset, players stay' : 'Restart (keep players)'}</button>
      <button className={armed === 'new' ? warn : btn} onClick={() => confirmTwice('new') && act('newSession')}>{armed === 'new' ? 'Click again: new QR, all players removed' : 'New session / QR'}</button>
      <button className={btn} onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}><Icon name="expand" className="h-4 w-4" />Fullscreen</button>
      <a className={btn} href="/admin" target="_blank" rel="noreferrer"><Icon name="image" className="h-4 w-4" />Images</a>
    </div>
  );
}

function KeyGate({ wrong, message, onSubmit }: { wrong: boolean; message?: string; onSubmit: (k: string) => void }) {
  const [k, setK] = useState('');
  return (
    <Backdrop className="grid h-full place-items-center p-8">
      <div className="glass anim-pop w-full max-w-md rounded-3xl p-8 text-center">
        <Icon name="lock" className="mx-auto mb-3 h-10 w-10 text-sky-300" />
        <h1 className="display neon-text text-3xl">Host sign-in</h1>
        <p className="mb-4 mt-1 text-white/60">Enter the host key you set on the server (HOST_KEY).</p>
        <input type="password" autoFocus value={k} onChange={(e) => setK(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && k && onSubmit(k)}
          className="w-full rounded-xl border border-white/20 bg-black/30 px-4 py-3 text-lg outline-none focus:border-sky-400" placeholder="Host key" />
        {wrong && <p className="mt-2 text-rose-300">That key is not correct.</p>}
        {message && <p className="mt-2 text-amber-300">{message}</p>}
        <button disabled={!k} onClick={() => onSubmit(k)} className="btn-neon mt-4 w-full rounded-xl py-3 text-lg">Open host screen</button>
      </div>
    </Backdrop>
  );
}

export default function Host() {
  const { st, info, gate, submitKey, act, online } = useHostSession();
  const fired = useRef(false);
  useTick(100);

  useEffect(() => {
    if (st?.phase === 'finished' && !fired.current) { fired.current = true; fireConfetti(10000); }
    if (st && st.phase !== 'finished') fired.current = false;
  }, [st?.phase]);

  // preload every logo for the host screen so pictures appear instantly
  useEffect(() => {
    if (!info) return;
    fetch(withKey('/api/host/logos')).then((r) => r.json()).then((l: LogoSlot[]) =>
      l.forEach((x) => { if (x.url) new Image().src = withKey(x.url); })).catch(() => {});
  }, [info?.session]);

  if (gate) return <KeyGate wrong={gate.wrong} message={gate.message} onSubmit={submitKey} />;
  if (!st || !info) return <Backdrop className="grid h-full place-items-center text-3xl text-white/70"><span className="anim-float">Connecting…</span></Backdrop>;

  return (
    <div className="relative h-full w-full">
      {st.phase === 'lobby' && <Lobby st={st} info={info} act={act} />}
      {(st.phase === 'question' || st.phase === 'reveal') && st.question && <QuestionView st={st} />}
      {st.phase === 'finished' && <Finished st={st} />}
      {st.paused && (
        <div className="anim-fade absolute inset-0 z-40 grid place-items-center bg-[#050816]/80 backdrop-blur-sm">
          <div className="text-center"><Icon name="pause" fill className="mx-auto h-[12vh] w-[12vh] text-sky-300" /><div className="display neon-text text-[14vh]">Paused</div></div>
        </div>
      )}
      {!online && <div className="absolute left-4 top-4 z-50 rounded-lg bg-rose-600 px-3 py-1 font-bold">Reconnecting…</div>}
      <Controls st={st} act={act} />
    </div>
  );
}
