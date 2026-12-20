import { useEffect, useState } from 'react';
import type { LogoSlot } from './types';
import { getHostKey, withKey } from './lib';

export default function Admin() {
  const [slots, setSlots] = useState<LogoSlot[] | null>(null);
  const [error, setError] = useState('');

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
      {error && <div className="mb-4 rounded-xl bg-rose-600/30 p-4">{error}</div>}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {slots?.map((s) => (
          <div key={s.index} className={`glass rounded-2xl p-3 ${s.file ? '' : 'border-amber-400/70'}`}>
            <div className="mb-2 flex items-center justify-between text-sm">
              <b>Question {s.index}</b>
              <span className="text-white/60">{s.file ?? s.expected}</span>
            </div>
            <div className="grid aspect-square place-items-center overflow-hidden rounded-xl bg-black/30">
              {s.url
                ? <img src={withKey(s.url)} alt={s.expected} className="max-h-full max-w-full object-contain" />
                : <div className="p-4 text-center text-amber-200">⚠ Missing<br /><span className="text-sm">Add <b>{s.expected}</b><br />(.png, .jpg or .webp)</span></div>}
            </div>
            <div className="mt-2 text-center text-sm text-white/70">Answer: <b className="text-white">{s.displayName}</b></div>
          </div>
        ))}
      </div>
    </div>
  );
}
