import { adminLogos } from '../../../../server/service';
import { json, requireHost, safe } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET(req: Request) { return safe(async () => (await requireHost(req)) ?? json(adminLogos())); }
