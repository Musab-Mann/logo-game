// Draws a logo hidden behind one of four effects that clears up as the question timer runs out, then shows the
// clean picture at the reveal. Everything that decides the look (effect, seed, progress from the server
// clock) is the same on every phone and on the projector, so all screens show the same thing at the same moment.
// A canvas (not an <img>) also stops players from long-pressing the picture to open the clean file.
import { useEffect, useRef } from 'react';
import type { Effect } from './types';

/** How hard the logo is to read.
 *  clear:   how clear the logo gets by the last second of the timer (1 = perfectly clear; it is only fully clear at the reveal).
 *  grayFrom/grayTo: the logo is grey until `grayFrom` of the timer and in full colour at `grayTo` (colour is a big clue).
 *  blocks:  pixel effect, number of blocks across at the start.
 *  grid:    tiles effect, the logo is cut into grid x grid scrambled tiles.
 *  zoom:    zoom effect, starting magnification.
 *  silFrom: silhouette effect, when the real picture starts to fade in over the flat shape.
 *  blur:    silhouette effect, how out of focus the shape starts (a bare silhouette of a famous logo is too easy);
 *           the shape also starts turned upside-down-ish and rotates upright as it sharpens. */
export const TUNING = { clear: 0.85, grayFrom: 0.45, grayTo: 0.8, blocks: 6, grid: 4, zoom: 4.5, silFrom: 0.45, blur: 22 } as const;
export const EFFECT_NAMES: Record<Effect, string> = { pixel: 'Pixelated', tiles: 'Scrambled tiles', zoom: 'Extreme close-up', silhouette: 'Blurry shadow' };

const REVEAL_FADE_MS = 650;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Small seeded random generator (mulberry32): the same seed gives the same numbers on every device. */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A pixel that belongs to the logo (not the white/transparent background). */
const isInk = (d: Uint8ClampedArray, i: number) => d[i + 3] > 40 && d[i] + d[i + 1] + d[i + 2] < 690;

interface Tiles { perm: number[]; flip: boolean[]; order: number[] }
interface Prepared { img: HTMLImageElement; focus: [number, number]; spin: number; tiles: Map<number, Tiles> }
interface Layers {
  w: number; h: number; fit: { x: number; y: number; w: number; h: number };
  base: HTMLCanvasElement; gray: HTMLCanvasElement; sil: HTMLCanvasElement; comp: HTMLCanvasElement; small: HTMLCanvasElement;
}

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: false })!;

function prepare(img: HTMLImageElement, seed: number): Prepared {
  // Pick the zoom starting point on the logo itself (never on empty background).
  const w = img.naturalWidth || 1, h = img.naturalHeight || 1;
  const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(img, 0, 0);
  let focus: [number, number] = [0.5, 0.5];
  try {
    const d = x.getImageData(0, 0, w, h).data, r = rng(seed);
    for (let i = 0; i < 800; i++) {
      const px = Math.floor(lerp(0.12, 0.88, r()) * w), py = Math.floor(lerp(0.12, 0.88, r()) * h);
      if (isInk(d, (py * w + px) * 4)) { focus = [px / w, py / h]; break; }
    }
  } catch { /* unreadable pixels: zoom into the centre */ }
  const r2 = rng(seed ^ 0x51ed27);
  const spin = (r2() < 0.5 ? -1 : 1) * lerp(110, 180, r2()) * (Math.PI / 180); // starting rotation of the shadow
  return { img, focus, spin, tiles: new Map() };
}

function tilesFor(p: Prepared, n: number, seed: number): Tiles {
  let t = p.tiles.get(n);
  if (t) return t;
  const N = n * n, r = rng(seed ^ 0x9e3779b9);
  const shuffled = (k: number) => { const a = Array.from({ length: k }, (_, i) => i); for (let i = k - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const perm = shuffled(N);
  for (let i = 0; i < N; i++) if (perm[i] === i) { const j = (i + 1) % N; [perm[i], perm[j]] = [perm[j], perm[i]]; } // no tile starts at home
  t = { perm, flip: Array.from({ length: N }, () => r() < 0.5), order: shuffled(N) };
  p.tiles.set(n, t);
  return t;
}

function buildLayers(img: HTMLImageElement, w: number, h: number): Layers {
  const base = canvas(w, h), b = ctx2d(base);
  b.fillStyle = '#fff'; b.fillRect(0, 0, w, h);
  const pad = Math.round(Math.min(w, h) * 0.05);
  const s = Math.min((w - 2 * pad) / (img.naturalWidth || 1), (h - 2 * pad) / (img.naturalHeight || 1));
  const fit = { w: img.naturalWidth * s, h: img.naturalHeight * s, x: 0, y: 0 };
  fit.x = (w - fit.w) / 2; fit.y = (h - fit.h) / 2;
  b.imageSmoothingQuality = 'high';
  b.drawImage(img, fit.x, fit.y, fit.w, fit.h);
  const gray = canvas(w, h), sil = canvas(w, h);
  try {
    const src = b.getImageData(0, 0, w, h), d = src.data;
    const g = new ImageData(w, h), sd = new ImageData(w, h);
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      g.data[i] = g.data[i + 1] = g.data[i + 2] = l; g.data[i + 3] = 255;
      const ink = isInk(d, i);
      sd.data[i] = ink ? 30 : 255; sd.data[i + 1] = ink ? 41 : 255; sd.data[i + 2] = ink ? 59 : 255; sd.data[i + 3] = 255;
    }
    ctx2d(gray).putImageData(g, 0, 0);
    ctx2d(sil).putImageData(sd, 0, 0);
  } catch { // pixels not readable: fall back to the plain picture
    ctx2d(gray).drawImage(base, 0, 0); ctx2d(sil).drawImage(base, 0, 0);
  }
  return { w, h, fit, base, gray, sil, comp: canvas(w, h), small: canvas(8, 8) };
}

/** Draws one obscured frame. p = 0 (question just started) .. 1 (time is up). */
function drawObscured(out: CanvasRenderingContext2D, L: Layers, P: Prepared, effect: Effect, seed: number, p: number) {
  const lv = TUNING;
  const { w: W, h: H } = L;
  const c = lv.clear * Math.pow(p, 1.15); // clarity: grows over time, never reaches 1 before the reveal
  const col = smooth(lv.grayFrom, lv.grayTo, p);

  // 1. source picture for this moment: grey -> colour (silhouette: flat shape -> picture)
  const cc = ctx2d(L.comp);
  cc.globalAlpha = 1;
  if (effect === 'silhouette') {
    const mix = smooth(lv.silFrom, Math.min(1, lv.silFrom + 0.4), p) * lv.clear;
    cc.drawImage(L.sil, 0, 0);
    if (mix > 0) { cc.globalAlpha = mix; cc.drawImage(L.gray, 0, 0); cc.globalAlpha = mix * col; cc.drawImage(L.base, 0, 0); }
  } else {
    cc.drawImage(L.gray, 0, 0);
    if (col > 0) { cc.globalAlpha = col; cc.drawImage(L.base, 0, 0); }
  }
  cc.globalAlpha = 1;

  // 2. the effect
  out.globalAlpha = 1;
  out.imageSmoothingEnabled = true;
  if (effect === 'pixel') {
    const blocks = lv.blocks * Math.pow(70 / lv.blocks, c);
    const sw = Math.max(1, Math.round(blocks)), sh = Math.max(1, Math.round((blocks * H) / W));
    if (L.small.width !== sw || L.small.height !== sh) { L.small.width = sw; L.small.height = sh; }
    const sc = ctx2d(L.small);
    sc.imageSmoothingEnabled = true; sc.imageSmoothingQuality = 'high';
    sc.drawImage(L.comp, 0, 0, sw, sh);
    out.imageSmoothingEnabled = false;
    out.drawImage(L.small, 0, 0, sw, sh, 0, 0, W, H);
    out.imageSmoothingEnabled = true;
  } else if (effect === 'zoom') {
    const z = Math.pow(lv.zoom, 1 - c);
    const t = easeOut(clamp01((lv.zoom - z) / (lv.zoom - 1)));
    const fx = L.fit.x + P.focus[0] * L.fit.w, fy = L.fit.y + P.focus[1] * L.fit.h;
    const vw = W / z, vh = H / z;
    const cx = Math.min(W - vw / 2, Math.max(vw / 2, lerp(fx, W / 2, t)));
    const cy = Math.min(H - vh / 2, Math.max(vh / 2, lerp(fy, H / 2, t)));
    out.drawImage(L.comp, cx - vw / 2, cy - vh / 2, vw, vh, 0, 0, W, H);
  } else if (effect === 'tiles') {
    const n = lv.grid, N = n * n, tw = W / n, th = H / n, gap = Math.max(1, Math.min(W, H) * 0.008);
    const T = tilesFor(P, n, seed);
    const settled = c * N;
    out.fillStyle = '#dde3f0'; out.fillRect(0, 0, W, H);
    const draws: { tile: number; s: number }[] = T.order.map((tile, j) => ({ tile, s: easeOut(clamp01(settled - j)) }));
    const pass = (keep: (s: number) => boolean) => draws.filter((d) => keep(d.s)).forEach(({ tile, s }) => {
      const hx = tile % n, hy = Math.floor(tile / n), from = T.perm[tile], fx = from % n, fy = Math.floor(from / n);
      const x = lerp(fx, hx, s) * tw + tw / 2, y = lerp(fy, hy, s) * th + th / 2;
      out.save();
      out.translate(x, y);
      if (T.flip[tile]) out.rotate(Math.PI * (1 - s));
      out.drawImage(L.comp, hx * tw, hy * th, tw, th, -tw / 2 + gap, -th / 2 + gap, tw - 2 * gap, th - 2 * gap);
      out.restore();
    });
    pass((s) => s === 0); pass((s) => s === 1); pass((s) => s > 0 && s < 1); // moving tiles on top
  } else { // silhouette: out of focus, sharpening over time (shrink + smooth enlarge = cheap blur that works on every phone)
    const k = Math.pow(lv.blur, 1 - c);
    let src: CanvasImageSource = L.comp, sw = W, sh = H;
    if (k > 1.05) {
      sw = Math.max(2, Math.round(W / k)); sh = Math.max(2, Math.round(H / k));
      if (L.small.width !== sw || L.small.height !== sh) { L.small.width = sw; L.small.height = sh; }
      const sc = ctx2d(L.small);
      sc.imageSmoothingEnabled = true; sc.imageSmoothingQuality = 'high';
      sc.drawImage(L.comp, 0, 0, sw, sh);
      src = L.small;
    }
    const turn = smooth(0, 1, c / lv.clear); // turns slowly at first, fully upright only at the end of the timer
    const scale = lerp(0.78, 1, turn);
    out.fillStyle = '#fff'; out.fillRect(0, 0, W, H);
    out.save();
    out.translate(W / 2, H / 2); out.rotate(P.spin * (1 - turn)); out.scale(scale, scale);
    out.imageSmoothingQuality = 'high';
    out.drawImage(src, 0, 0, sw, sh, -W / 2, -H / 2, W, H);
    out.restore();
  }
}

export interface LogoCanvasProps {
  src: string; effect: Effect; seed: number;
  /** Read every frame: 0..1 while the question runs. */
  progress: () => number;
  /** true during the reveal: fades to the clean, full-colour logo. */
  revealed: boolean;
  onError?: () => void;
}

export default function LogoCanvas(props: LogoCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(props); live.current = props;
  const prep = useRef<Prepared | null>(null);
  const layers = useRef<Layers | null>(null);

  // load the picture
  useEffect(() => {
    let dead = false;
    prep.current = null; layers.current = null;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { if (!dead) { prep.current = prepare(img, live.current.seed); layers.current = null; } };
    img.onerror = () => { if (!dead) live.current.onError?.(); };
    img.src = props.src;
    return () => { dead = true; };
  }, [props.src]);

  // draw loop (only redraws when something visible changed)
  useEffect(() => {
    const cv = ref.current!;
    let raf = 0, lastKey = '', lastP = 0, revealAt: number | null = null;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; layers.current = null; lastKey = ''; }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(cv); resize();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const P = prep.current, o = live.current;
      if (!P) return;
      if (!layers.current || layers.current.w !== cv.width || layers.current.h !== cv.height) { layers.current = buildLayers(P.img, cv.width, cv.height); lastKey = ''; }
      const L = layers.current;
      let rt = 0;
      if (o.revealed) { revealAt ??= performance.now(); rt = clamp01((performance.now() - revealAt) / REVEAL_FADE_MS); } else { revealAt = null; lastP = clamp01(o.progress()); }
      const key = `${lastP.toFixed(3)}|${rt.toFixed(3)}|${L.w}x${L.h}|${o.effect}`;
      if (key === lastKey) return;
      lastKey = key;
      const out = cv.getContext('2d')!;
      if (rt >= 1) { out.globalAlpha = 1; out.drawImage(L.base, 0, 0); return; }
      drawObscured(out, L, P, o.effect, o.seed, lastP);
      if (rt > 0) { out.globalAlpha = easeOut(rt); out.drawImage(L.base, 0, 0); out.globalAlpha = 1; }
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return (
    <canvas ref={ref} role="img" aria-label="Broken tech logo" onContextMenu={(e) => e.preventDefault()}
      style={{ display: 'block', width: '100%', height: '100%', borderRadius: 'inherit', WebkitTouchCallout: 'none', userSelect: 'none' }} />
  );
}
