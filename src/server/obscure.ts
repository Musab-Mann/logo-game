// Renders the hidden versions of a logo on the server, so a player's phone never receives the clean picture before
// the reveal. Pure pixel maths on RGB buffers (sharp only decodes the logo file and encodes the JPEG result).
// The look matches what the screens used to draw in the browser: pixelated, scrambled tiles, extreme close-up and
// a blurry rotated shadow, with colour held back until late in the question.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { FRAME_H as H, FRAME_W as W } from '../frames';
import type { Effect } from '../types';

/** How hard the logo is to read.
 *  curve:   how slowly the picture clears (higher = stays hidden longer). The last step is always the complete logo.
 *  grayFrom/grayTo: grey until `grayFrom` of the timer, full colour at `grayTo` (colour is a big clue).
 *  blocks:  pixel effect, blocks across at the start.        grid: tiles effect, grid x grid scrambled tiles.
 *  zoom:    close-up effect, starting magnification.          silFrom: shadow effect, when the real picture fades in.
 *  blur:    shadow effect, how out of focus it starts; it also starts turned and rotates upright as it sharpens. */
export const TUNING = { curve: 1.3, grayFrom: 0.45, grayTo: 0.8, blocks: 6, grid: 4, zoom: 4.5, silFrom: 0.45, blur: 22 } as const;

type Buf = Uint8ClampedArray; // RGB, W x H
interface Layers { base: Buf; gray: Buf; sil: Buf; fit: { x: number; y: number; w: number; h: number } }

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const isInk = (d: Buf, i: number) => d[i] + d[i + 1] + d[i + 2] < 690; // not (near) white background

/** Seeded random numbers (mulberry32): the same question always renders the same frames. */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ caches (per server instance)
const layerCache = new Map<string, Promise<Layers>>();
const frameCache = new Map<string, Promise<Buffer>>();
const FRAME_CACHE_MAX = 300;
function remember<T>(m: Map<string, Promise<T>>, key: string, make: () => Promise<T>, max = Infinity): Promise<T> {
  let p = m.get(key);
  if (!p) {
    p = make();
    p.catch(() => m.delete(key));
    m.set(key, p);
    if (m.size > max) m.delete(m.keys().next().value!); // drop the oldest
  }
  return p;
}

/** The logo placed on a white card of W x H, plus a grey copy and a flat dark silhouette. */
function layers(file: string): Promise<Layers> {
  return remember(layerCache, file, async () => {
    const src = await fs.readFile(path.join(process.cwd(), 'public', 'logos', file));
    const open = () => sharp(src, file.toLowerCase().endsWith('.svg') ? { density: 600 } : {}); // vector logos: render sharp
    const meta = await open().metadata();
    const pad = Math.round(Math.min(W, H) * 0.05);
    const s = Math.min((W - 2 * pad) / (meta.width || 1), (H - 2 * pad) / (meta.height || 1));
    const fw = Math.max(1, Math.round((meta.width || 1) * s)), fh = Math.max(1, Math.round((meta.height || 1) * s));
    const fx = Math.round((W - fw) / 2), fy = Math.round((H - fh) / 2);
    const raw = await open().resize(fw, fh, { fit: 'fill' }).flatten({ background: '#ffffff' })
      .extend({ top: fy, bottom: H - fh - fy, left: fx, right: W - fw - fx, background: '#ffffff' })
      .removeAlpha().raw().toBuffer();
    const base = new Uint8ClampedArray(raw.buffer, raw.byteOffset, W * H * 3).slice();
    const gray = new Uint8ClampedArray(W * H * 3), sil = new Uint8ClampedArray(W * H * 3);
    for (let i = 0; i < base.length; i += 3) {
      const l = 0.299 * base[i] + 0.587 * base[i + 1] + 0.114 * base[i + 2];
      gray[i] = gray[i + 1] = gray[i + 2] = l;
      const ink = isInk(base, i);
      sil[i] = ink ? 30 : 255; sil[i + 1] = ink ? 41 : 255; sil[i + 2] = ink ? 59 : 255;
    }
    return { base, gray, sil, fit: { x: fx, y: fy, w: fw, h: fh } };
  });
}

// ------------------------------------------------------------------ pixel helpers
function fill(out: Buf, r: number, g: number, b: number) { for (let i = 0; i < out.length; i += 3) { out[i] = r; out[i + 1] = g; out[i + 2] = b; } }

/** Bilinear sample of `src` (sw x sh) at (x, y), written into out[o..o+2]. */
function sample(src: Buf, sw: number, sh: number, x: number, y: number, out: Buf, o: number) {
  x = Math.min(sw - 1, Math.max(0, x)); y = Math.min(sh - 1, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = (y0 * sw + x0) * 3, b = (y0 * sw + x1) * 3, c = (y1 * sw + x0) * 3, d = (y1 * sw + x1) * 3;
  for (let k = 0; k < 3; k++) {
    const top = src[a + k] + (src[b + k] - src[a + k]) * fx, bot = src[c + k] + (src[d + k] - src[c + k]) * fx;
    out[o + k] = top + (bot - top) * fy;
  }
}

/** Box-average `src` (W x H) down to sw x sh. */
function shrink(src: Buf, sw: number, sh: number): Buf {
  const out = new Uint8ClampedArray(sw * sh * 3);
  for (let by = 0; by < sh; by++) {
    const y0 = Math.floor((by * H) / sh), y1 = Math.max(y0 + 1, Math.floor(((by + 1) * H) / sh));
    for (let bx = 0; bx < sw; bx++) {
      const x0 = Math.floor((bx * W) / sw), x1 = Math.max(x0 + 1, Math.floor(((bx + 1) * W) / sw));
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 3; r += src[i]; g += src[i + 1]; b += src[i + 2]; n++; }
      const o = (by * sw + bx) * 3;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  return out;
}

/** Draws the rectangle (sx, sy, sw, sh) of `src` (srcW x srcH) into `out`, centred on (cx, cy), sized dw x dh,
 *  rotated by `angle` radians. */
function drawRect(out: Buf, src: Buf, srcW: number, srcH: number, sx: number, sy: number, sw: number, sh: number,
  cx: number, cy: number, dw: number, dh: number, angle: number) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const ex = (Math.abs(dw * cos) + Math.abs(dh * sin)) / 2, ey = (Math.abs(dw * sin) + Math.abs(dh * cos)) / 2;
  const xa = Math.max(0, Math.floor(cx - ex)), xb = Math.min(W - 1, Math.ceil(cx + ex));
  const ya = Math.max(0, Math.floor(cy - ey)), yb = Math.min(H - 1, Math.ceil(cy + ey));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const px = x + 0.5 - cx, py = y + 0.5 - cy;
      const u = px * cos + py * sin, v = -px * sin + py * cos; // undo the rotation
      if (u < -dw / 2 || u >= dw / 2 || v < -dh / 2 || v >= dh / 2) continue;
      sample(src, srcW, srcH, sx + ((u + dw / 2) / dw) * sw - 0.5, sy + ((v + dh / 2) / dh) * sh - 0.5, out, (y * W + x) * 3);
    }
  }
}

// ------------------------------------------------------------------ effects
function zoomFocus(L: Layers, seed: number): [number, number] {
  const r = rng(seed);
  for (let i = 0; i < 800; i++) {
    const x = Math.floor(L.fit.x + lerp(0.12, 0.88, r()) * L.fit.w), y = Math.floor(L.fit.y + lerp(0.12, 0.88, r()) * L.fit.h);
    if (isInk(L.base, (y * W + x) * 3)) return [x, y];
  }
  return [W / 2, H / 2];
}

function tilesFor(n: number, seed: number) {
  const N = n * n, r = rng(seed ^ 0x9e3779b9);
  const shuffled = () => { const a = Array.from({ length: N }, (_, i) => i); for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const perm = shuffled();
  for (let i = 0; i < N; i++) if (perm[i] === i) { const j = (i + 1) % N; [perm[i], perm[j]] = [perm[j], perm[i]]; } // no tile starts at home
  return { perm, flip: Array.from({ length: N }, () => r() < 0.5), order: shuffled() };
}

/** One hidden frame at progress p (0 = question start, 1 = time up). */
function renderHidden(L: Layers, effect: Effect, seed: number, p: number): Buf {
  const lv = TUNING;
  const c = Math.pow(p, lv.curve); // clarity: 0 at the start, 1 (complete) at the last step
  const col = smooth(lv.grayFrom, lv.grayTo, p);
  const mix = effect === 'silhouette' ? smooth(lv.silFrom, Math.min(1, lv.silFrom + 0.4), p) : 1;

  // the source picture at this moment: grey -> colour (shadow: flat shape -> picture)
  const comp = new Uint8ClampedArray(W * H * 3);
  for (let i = 0; i < comp.length; i++) {
    const pic = L.gray[i] + (L.base[i] - L.gray[i]) * col;
    comp[i] = mix >= 1 ? pic : L.sil[i] + (pic - L.sil[i]) * mix;
  }

  const out = new Uint8ClampedArray(W * H * 3);
  if (effect === 'pixel') {
    const blocks = lv.blocks * Math.pow(70 / lv.blocks, c);
    const sw = Math.max(1, Math.round(blocks)), sh = Math.max(1, Math.round((blocks * H) / W));
    const small = shrink(comp, sw, sh);
    for (let y = 0; y < H; y++) {
      const by = Math.min(sh - 1, Math.floor((y * sh) / H));
      for (let x = 0; x < W; x++) {
        const s = (by * sw + Math.min(sw - 1, Math.floor((x * sw) / W))) * 3, o = (y * W + x) * 3;
        out[o] = small[s]; out[o + 1] = small[s + 1]; out[o + 2] = small[s + 2];
      }
    }
  } else if (effect === 'zoom') {
    const z = Math.pow(lv.zoom, 1 - c);
    const t = easeOut(clamp01((lv.zoom - z) / (lv.zoom - 1)));
    const [fx, fy] = zoomFocus(L, seed);
    const vw = W / z, vh = H / z;
    const cx = Math.min(W - vw / 2, Math.max(vw / 2, lerp(fx, W / 2, t)));
    const cy = Math.min(H - vh / 2, Math.max(vh / 2, lerp(fy, H / 2, t)));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
      sample(comp, W, H, cx - vw / 2 + (x + 0.5) / z - 0.5, cy - vh / 2 + (y + 0.5) / z - 0.5, out, (y * W + x) * 3);
  } else if (effect === 'tiles') {
    const n = lv.grid, N = n * n, tw = W / n, th = H / n, gap = Math.max(1, Math.min(W, H) * 0.008);
    const T = tilesFor(n, seed);
    const settled = c * N;
    fill(out, 221, 227, 240);
    const draws = T.order.map((tile, j) => ({ tile, s: easeOut(clamp01(settled - j)) }));
    const pass = (keep: (s: number) => boolean) => draws.filter((d) => keep(d.s)).forEach(({ tile, s }) => {
      const hx = tile % n, hy = Math.floor(tile / n), from = T.perm[tile], fx = from % n, fy = Math.floor(from / n);
      drawRect(out, comp, W, H, hx * tw, hy * th, tw, th,
        lerp(fx, hx, s) * tw + tw / 2, lerp(fy, hy, s) * th + th / 2, tw - 2 * gap, th - 2 * gap, T.flip[tile] ? Math.PI * (1 - s) : 0);
    });
    pass((s) => s === 0); pass((s) => s === 1); pass((s) => s > 0 && s < 1); // moving tiles on top
  } else { // silhouette: out of focus and turned, sharpening and turning upright over time
    const k = Math.pow(lv.blur, 1 - c);
    let src: Buf = comp, sw = W, sh = H;
    if (k > 1.05) { sw = Math.max(2, Math.round(W / k)); sh = Math.max(2, Math.round(H / k)); src = shrink(comp, sw, sh); }
    const r = rng(seed ^ 0x51ed27);
    const spin = (r() < 0.5 ? -1 : 1) * lerp(110, 180, r()) * (Math.PI / 180);
    const turn = smooth(0, 1, c), scale = lerp(0.78, 1, turn);
    fill(out, 255, 255, 255);
    drawRect(out, src, sw, sh, 0, 0, sw, sh, W / 2, H / 2, W * scale, H * scale, spin * (1 - turn));
  }
  return out;
}

const jpeg = (b: Buf, quality: number) =>
  sharp(Buffer.from(b.buffer, b.byteOffset, b.byteLength), { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality, mozjpeg: true }).toBuffer();

/** JPEG of step `step` (0..steps-1) of a logo: 0 is the most hidden, and the last step is the complete, correct
 *  logo (the real unbroken logo when `cleanFile` exists, otherwise the full picture), so it visibly comes together. */
export function hiddenFrame(file: string, cleanFile: string | null, effect: Effect, seed: number, step: number, steps: number): Promise<Buffer> {
  if (step >= steps - 1) return cleanFrame(cleanFile ?? file);
  return remember(frameCache, `${file}|${effect}|${seed}|${step}/${steps}`, async () => jpeg(renderHidden(await layers(file), effect, seed, step / (steps - 1)), 72), FRAME_CACHE_MAX);
}

/** JPEG of a logo file on the same card, as it is (the reveal shows the clean logo when there is one). */
export function cleanFrame(file: string): Promise<Buffer> {
  return remember(frameCache, `${file}|clean`, async () => jpeg((await layers(file)).base, 86), FRAME_CACHE_MAX);
}
