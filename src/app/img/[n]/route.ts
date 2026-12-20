import { imageFor, makeCtx } from '../../../server/service';
import { cleanFrame, hiddenFrame } from '../../../server/obscure';
import { hostAccess, safe } from '../../../server/http';
import { FRAME_STEPS } from '../../../frames';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const notFound = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });

/** Pictures for players, rendered on the server.
 *  /img/N?c=CODE&v=..&f=K  hidden step K of question N, only once its moment has come.
 *  /img/N?c=CODE&v=..      the clean logo, only from that question's reveal on.
 *  So a player never receives a clean picture early, whatever they do with the URLs. Players get the same bytes for
 *  the same URL, and only after it is allowed, so the CDN may cache allowed answers and render each frame once.
 *  Hosts (with HOST_KEY) may load anything; the admin preview also passes e (effect) and s (seed). */
export function GET(req: Request, ctx: { params: Promise<{ n: string }> }) {
  return safe(async () => {
    const n = Number((await ctx.params).n);
    const url = new URL(req.url);
    const isHost = hostAccess(req) === 'ok' && (url.searchParams.has('k') || !!req.headers.get('x-host-key'));
    const f = url.searchParams.get('f');
    const step = f == null ? null : Number(f);
    if (step != null && !(Number.isInteger(step) && step >= 0 && step < FRAME_STEPS)) return notFound();
    const img = await imageFor(await makeCtx(), { code: url.searchParams.get('c'), n, step, isHost, effect: url.searchParams.get('e'), seed: url.searchParams.get('s') });
    if (!img) return notFound();
    let bytes: Buffer;
    try {
      bytes = img.clean ? await cleanFrame(img.file) : await hiddenFrame(img.file, img.cleanFile, img.effect, img.seed, img.step, FRAME_STEPS);
    } catch (e) {
      console.error('[img]', e);
      return notFound();
    }
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        'content-type': 'image/jpeg',
        'cache-control': isHost ? 'private, max-age=600' : 'public, max-age=600, s-maxage=86400',
      },
    });
  });
}
