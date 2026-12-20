import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PlayerRow } from './types';

const PATHS: Record<string, string> = {
  check: 'M20 6 9 17l-5-5',
  x: 'M18 6 6 18M6 6l12 12',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  trophy: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-1.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98 1.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  clock: 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  play: 'M6 4l14 8-14 8z',
  stop: 'M5 5h14v14H5z',
  expand: 'M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3',
  crown: 'm2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zM5 20h14',
  redo: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  alert: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01',
  star: 'm12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
  image: 'M3 5h18v14H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M21 15l-5-5L5 19',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  phone: 'M7 2h10v20H7zM11 18h2',
  wifi: 'M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01',
};

export function Icon({ name, className = 'h-5 w-5', fill = false }: { name: keyof typeof PATHS | string; className?: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={fill ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
  );
}

export function Backdrop({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`stage-bg ${className}`}>
      <div className="grid-lines" />
      {children}
    </div>
  );
}

/** Smoothly counts a number up/down (cheap rAF tween). */
export function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now(), a = from.current;
    if (a === target) return;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(a + (target - a) * e);
      setV(cur); from.current = cur;
      if (p < 1) raf = requestAnimationFrame(step); else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
export function Count({ n }: { n: number }) { return <>{useCountUp(n)}</>; }

const RANK_COLORS = ['from-yellow-300 to-amber-500 text-[#3b2a00]', 'from-slate-200 to-slate-400 text-[#1e2533]', 'from-orange-300 to-amber-700 text-[#2b1400]'];
export function RankBadge({ rank, className = '' }: { rank: number; className?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-black tabular-nums ${rank <= 3 ? `bg-gradient-to-b ${RANK_COLORS[rank - 1]} shadow-[0_0_16px_rgba(251,191,36,.45)]` : 'bg-white/10 text-white/80'} ${className}`}>
      {rank}
    </span>
  );
}

/** Leaderboard whose rows slide to their new position whenever ranks change. */
export function AnimatedBoard({ rows, limit, rowH, meId, text = 'text-base', showCorrect = true }: {
  rows: PlayerRow[]; limit: number; rowH: string; meId?: string; text?: string; showCorrect?: boolean;
}) {
  const list = rows.slice(0, limit);
  return (
    <div className="relative w-full" style={{ ['--rowh' as any]: rowH, height: `calc(var(--rowh) * ${Math.max(list.length, 1)})` }}>
      {list.map((r, i) => (
        <div key={r.id} className="row-move absolute left-0 right-0 top-0 anim-fade"
          style={{ height: 'var(--rowh)', transform: `translateY(calc(var(--rowh) * ${i}))` }}>
          <div className={`mx-0 flex h-[calc(100%-6px)] items-center gap-3 rounded-2xl px-3 ${text} ${r.id === meId ? 'bg-sky-400/25 ring-1 ring-sky-300/70' : i === 0 ? 'bg-amber-300/15 ring-1 ring-amber-300/40' : 'bg-white/[.06]'}`}>
            <RankBadge rank={r.rank} className="h-[70%] aspect-square text-[.9em]" />
            <span className="min-w-0 flex-1 truncate font-bold">{r.name}</span>
            {showCorrect && <span className="flex items-center gap-1 text-[.8em] font-semibold text-emerald-300"><Icon name="check" className="h-[1em] w-[1em]" />{r.correct}</span>}
            <span className="min-w-[3.2em] text-right font-black tabular-nums"><Count n={r.score} /></span>
          </div>
        </div>
      ))}
    </div>
  );
}
