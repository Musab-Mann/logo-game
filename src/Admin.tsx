import { useEffect, useState } from 'react';
import type { Effect, LogoSlot } from './types';
import { getHostKey, withKey } from './lib';
import { EFFECT_NAMES, FRAME_STEPS } from './frames';

const sel = 'rounded-lg border border-white/20 bg-black/40 px-3 py-1.5';

export default function Admin() {
  const [slots, setSlots] = useState<LogoSlot[] | null>(null);
  const [error, setError] = useState('');
  // preview of what players see: effect and how far into the timer
  const [effect, setEffect] = useState<Effect | 'none'>('none');
  const [at, setAt] = useState(0);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch('/api/host/logos', { cache: 'no-store', headers: { 'x-host-key': getHostKey() } })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('This page only opens on the host laptop, or after signing in on /host in public mode.'))))
        .then((d) => { if (live) { setSlots(d); setError(''); } })
        .catch((e) => live && setError(String(e.message ?? e)));
    load();
    const t = setInterval(load, 3000);
    return () => { live = false; clearInterval(t); };
  }, []);

  const ready = slots?.filter((s) => s.file).length ?? 0;
  return (
    <div className="bg-stage h-full overflow-y-auto p-8" style={{ userSelect: 'text' }}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="neon-text text-4xl font-black">Logo image preview</h1>
          <p className="text-white/70">Folder: <code>public/logos</code>. Refreshes every 3 seconds. Replace a file and it updates here and in the game.</p>
        </div>
        <div className={`rounded-xl px-4 py-2 text-xl font-bold ${ready === 20 ? 'bg-emerald-500/25 text-emerald-200' : 'bg-amber-500/25 text-amber-200'}`}>
          {ready} / 20 ready
        </div>
      </div>
      <div className="glass mb-6 flex flex-wrap items-center gap-4 rounded-2xl p-4">
        <b>Preview as players see it</b>
        <select className={sel} value={effect} onChange={(e) => setEffect(e.target.value as Effect | 'none')}>
          <option value="none">Original picture</option>
          {(Object.keys(EFFECT_NAMES) as Effect[]).map((k) => <option key={k} value={k}>{EFFECT_NAMES[k]}</option>)}
        </select>
        <label className="flex flex-1 items-center gap-3" style={{ minWidth: 260 }}>
          <span className="whitespace-nowrap text-white/70">Time into question</span>
          <input type="range" min={0} max={100} value={at} onChange={(e) => setAt(Number(e.target.value))} disabled={effect === 'none'} className="flex-1" />
          <span className="w-12 text-right tabular-nums">{at}%</span>
        </label>
        <span className="text-sm text-white/50">In a game every question gets a random effect; the logo order is shuffled too. At 100% you see the last step: the clean logo when there is one.</span>
      </div>
      {error && <div className="mb-4 rounded-xl bg-rose-600/30 p-4">{error}</div>}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {slots?.map((s) => (
          <div key={s.index} className={`glass rounded-2xl p-3 ${s.file ? '' : 'border-amber-400/70'}`}>
            <div className="mb-2 flex items-center justify-between text-sm">
              <b>Logo {s.index}</b>
              <span className="text-white/60">{s.file ?? s.expected}</span>
            </div>
            <div className="grid aspect-square place-items-center overflow-hidden rounded-xl bg-black/30">
              {s.url && effect !== 'none'
                ? <img src={`/img/${s.index}?f=${Math.min(FRAME_STEPS - 1, Math.floor((at / 100) * FRAME_STEPS))}&e=${effect}&s=${s.index * 7919}&k=${encodeURIComponent(getHostKey())}`} alt="" className="h-full w-full bg-white object-contain" />
                : s.url
                ? <img src={withKey(s.url)} alt={s.expected} className="max-h-full max-w-full object-contain" />
                : <div className="p-4 text-center text-amber-200">⚠ Missing<br /><span className="text-sm">Add <b>{s.expected}</b><br />(.png, .jpg or .webp)</span></div>}
            </div>
            <div className="mt-2 text-center text-sm text-white/70">Answer: <b className="text-white">{s.displayName}</b></div>
            <div className={`mt-1 text-center text-xs ${s.clean ? 'text-emerald-300' : 'text-amber-300'}`}>
              {s.clean ? `Clean logo: ${s.clean.replace(/^clean\//, '')}` : `No clean logo (add logos/clean/${s.expected.replace(/\.png$/, '')}.png or .svg)`}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
