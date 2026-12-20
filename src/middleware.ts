import { NextResponse, type NextRequest } from 'next/server';

// Direct access to /logos/* (the raw files in public/logos) is host-only, so players cannot peek at future pictures
// or read answers from file names. Players receive pictures through /img/[n], which follows the game timeline.
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export function middleware(req: NextRequest) {
  const expected = process.env.HOST_KEY ?? '';
  const key = req.nextUrl.searchParams.get('k') ?? req.headers.get('x-host-key') ?? '';
  const ok = expected ? same(key, expected) : process.env.NODE_ENV !== 'production';
  return ok ? NextResponse.next() : new NextResponse('Host only', { status: 403 });
}
export const config = { matcher: ['/logos/:path*'] };
