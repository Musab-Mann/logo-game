import { hostAction, makeCtx } from '../../../../server/service';
import { json, readJson, requireHost, safe } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function POST(req: Request) {
  return safe(async () => {
    const denied = await requireHost(req);
    if (denied) return denied;
    const b = await readJson(req);
    return json(await hostAction(await makeCtx(), b.code, b.action));
  });
}
