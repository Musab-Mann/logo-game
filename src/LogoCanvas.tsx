// Shows a question's logo the way the server hands it out: FRAME_STEPS hidden pictures that get clearer over the
// timer (each fetched when its moment comes, the server refuses earlier ones), then the clean logo at the reveal.
// Each new picture fades in over the last one, so the logo seems to clear up smoothly. The pictures are drawn on a
// canvas so they cannot be long-pressed and saved, though they never contain the clean logo before the reveal anyway.
import { useEffect, useRef } from 'react';
import { FRAME_STEPS } from './frames';

export { EFFECT_NAMES } from './frames';

const FADE_MS = 700;
const RETRY_MS = 250; // a step asked for a moment too early (clock skew) is simply asked for again

export interface LogoCanvasProps {
  /** The question's picture URL (from the game state; on the host screen with the host key added). */
  src: string;
  /** Read continuously: 0..1 while the question runs. */
  progress: () => number;
  /** true during the reveal: fades to the clean logo. */
  revealed: boolean;
  onError?: () => void;
}

const urlFor = (src: string, want: number | 'clean') => (want === 'clean' ? src : `${src}${src.includes('?') ? '&' : '?'}f=${want}`);

export default function LogoCanvas(props: LogoCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(props); live.current = props;

  useEffect(() => {
    const cv = ref.current!;
    let dead = false, raf = 0, retry: ReturnType<typeof setTimeout> | null = null;
    let cur: HTMLImageElement | null = null, prev: HTMLImageElement | null = null, fadeAt = 0;
    let shown: number | 'clean' | null = null, loading: number | 'clean' | null = null, failures = 0, dirty = true;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; dirty = true; }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(cv); resize();

    const wanted = (): number | 'clean' => {
      const o = live.current;
      return o.revealed ? 'clean' : Math.min(FRAME_STEPS - 1, Math.max(0, Math.floor(o.progress() * FRAME_STEPS)));
    };
    const load = (want: number | 'clean') => {
      loading = want;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (dead) return;
        failures = 0; loading = null;
        prev = cur; cur = img; shown = want; fadeAt = performance.now(); dirty = true;
      };
      img.onerror = () => {
        if (dead) return;
        loading = null;
        if (++failures === 12) live.current.onError?.(); // ~3 s of refusals: the picture is really missing
        retry = setTimeout(() => { retry = null; }, RETRY_MS);
      };
      img.src = urlFor(live.current.src, want);
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const want = wanted();
      // fetch the step that is due (never go backwards; the clean logo replaces everything)
      if (loading == null && !retry && want !== shown && (want === 'clean' || shown === null || (shown !== 'clean' && want > shown))) load(want);
      const t = cur ? Math.min(1, (performance.now() - fadeAt) / FADE_MS) : 1;
      if (!dirty && t >= 1) return;
      const out = cv.getContext('2d')!;
      out.imageSmoothingQuality = 'high';
      out.globalAlpha = 1;
      out.fillStyle = '#fff'; out.fillRect(0, 0, cv.width, cv.height);
      if (prev && t < 1) out.drawImage(prev, 0, 0, cv.width, cv.height);
      if (cur) { out.globalAlpha = prev ? 1 - (1 - t) ** 3 : 1; out.drawImage(cur, 0, 0, cv.width, cv.height); out.globalAlpha = 1; }
      dirty = t < 1;
    };
    raf = requestAnimationFrame(frame);
    return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); if (retry) clearTimeout(retry); };
  }, []);

  return (
    <canvas ref={ref} role="img" aria-label="Broken tech logo" onContextMenu={(e) => e.preventDefault()}
      style={{ display: 'block', width: '100%', height: '100%', borderRadius: 'inherit', WebkitTouchCallout: 'none', userSelect: 'none' }} />
  );
}
