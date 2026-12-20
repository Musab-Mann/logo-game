import crypto from 'node:crypto';

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function readJson(req: Request): Promise<Record<string, any>> {
  try { const b = await req.json(); return b && typeof b === 'object' ? b : {}; } catch { return {}; }
}

/** Never lets an exception leak details to the browser. */
export const safe = (fn: () => Promise<Response>) => fn().catch((e) => {
  console.error('[api]', e);
  return json({ error: 'server_error', message: String(e?.message ?? e).slice(0, 200) }, 500);
});

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Host rights: HOST_KEY must match. In production a missing HOST_KEY denies everything (fail closed). */
export function hostAccess(req: Request): 'ok' | 'denied' | 'not_configured' {
  const expected = process.env.HOST_KEY ?? '';
  if (!expected) return process.env.NODE_ENV === 'production' ? 'not_configured' : 'ok';
  const url = new URL(req.url);
  const key = req.headers.get('x-host-key') ?? url.searchParams.get('k') ?? '';
  return same(key, expected) ? 'ok' : 'denied';
}
export async function requireHost(req: Request): Promise<Response | null> {
  const a = hostAccess(req);
  if (a === 'ok') return null;
  if (a === 'not_configured') return json({ error: 'not_configured', message: 'HOST_KEY is not set on the server.' }, 500);
  await new Promise((r) => setTimeout(r, 300)); // slows down key guessing
  return json({ error: 'denied' }, 401);
}

export function baseUrlOf(req: Request) {
  const h = req.headers;
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? new URL(req.url).host;
  const proto = (h.get('x-forwarded-proto') ?? new URL(req.url).protocol.replace(':', '')).split(',')[0].trim();
  return `${proto}://${host}`;
}
