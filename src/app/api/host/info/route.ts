import { hostInfo, makeCtx } from '../../../../server/service';
import { baseUrlOf, json, requireHost, safe } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function POST(req: Request) {
  return safe(async () => (await requireHost(req)) ?? json(await hostInfo(await makeCtx(), baseUrlOf(req))));
}
