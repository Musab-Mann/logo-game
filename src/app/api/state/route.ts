import { getState, makeCtx } from '../../../server/service';
import { json, safe } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET(req: Request) {
  return safe(async () => {
    const u = new URL(req.url);
    const r = await getState(await makeCtx(), u.searchParams.get('code') ?? '', {
      token: req.headers.get('x-player-token') ?? undefined, heartbeat: u.searchParams.get('hb') === '1',
    });
    return json(r);
  });
}
