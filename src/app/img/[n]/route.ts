import fs from 'node:fs/promises';
import path from 'node:path';
import { imageAccessible, imageFile, makeCtx } from '../../../server/service';
import { hostAccess, safe } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/** Serves a logo picture to players only while the game allows it (current question, past questions, or next-one preload).
 *  Hosts (with HOST_KEY) can always load any picture. The original files are returned byte-for-byte. */
export function GET(req: Request, ctx: { params: Promise<{ n: string }> }) {
  return safe(async () => {
    const n = Number((await ctx.params).n);
    const file = Number.isInteger(n) ? imageFile(n) : null;
    if (!file) return new Response('Not found', { status: 404 });
    const url = new URL(req.url);
    const allowed = hostAccess(req) === 'ok' && (url.searchParams.has('k') || !!req.headers.get('x-host-key'))
      || (await imageAccessible(await makeCtx(), url.searchParams.get('c'), n));
    if (!allowed) return new Response('Not found', { status: 404 });
    let bytes: Uint8Array;
    try {
      bytes = await fs.readFile(path.join(process.cwd(), 'public', 'logos', file));
    } catch { // fallback: fetch the static asset through the gated /logos path with the internal key
      const r = await fetch(new URL(`/logos/${encodeURIComponent(file)}`, req.url), { headers: { 'x-host-key': process.env.HOST_KEY ?? '' } });
      if (!r.ok) return new Response('Not found', { status: 404 });
      bytes = new Uint8Array(await r.arrayBuffer());
    }
    const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    return new Response(bytes as unknown as BodyInit, { headers: { 'content-type': type, 'cache-control': 'private, max-age=600' } });
  });
}
