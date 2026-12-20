import { answer, makeCtx } from '../../../../server/service';
import { json, readJson, safe } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function POST(req: Request) { return safe(async () => json(await answer(await makeCtx(), await readJson(req)))); }
