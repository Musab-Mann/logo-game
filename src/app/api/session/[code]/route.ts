import { makeCtx, sessionCheck } from '../../../../server/service';
import { json, safe } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET(_req: Request, ctx: { params: Promise<{ code: string }> }) {
  return safe(async () => json(await sessionCheck(await makeCtx(), (await ctx.params).code)));
}
