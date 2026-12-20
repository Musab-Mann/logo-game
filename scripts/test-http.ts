// `npm test`: runs the REAL API route handlers (src/app/api/**, src/app/img/**) behind a tiny Node HTTP adapter,
// with the in-memory database and shortened timers, and plays a full 70-player game against them.
import http from 'node:http';
process.env.DB_DRIVER = 'memory';
process.env.HOST_KEY = 'test-host-key';
process.env.QUESTION_MS = process.env.QUESTION_MS ?? '2000';
process.env.REVEAL_MS = process.env.REVEAL_MS ?? '700';

const routes: [string, RegExp, () => Promise<any>][] = [
  ['GET', /^\/api\/state$/, () => import('../src/app/api/state/route')],
  ['GET', /^\/api\/session\/([^/]+)$/, () => import('../src/app/api/session/[code]/route')],
  ['POST', /^\/api\/player\/join$/, () => import('../src/app/api/player/join/route')],
  ['POST', /^\/api\/player\/answer$/, () => import('../src/app/api/player/answer/route')],
  ['POST', /^\/api\/host\/info$/, () => import('../src/app/api/host/info/route')],
  ['POST', /^\/api\/host\/action$/, () => import('../src/app/api/host/action/route')],
  ['GET', /^\/api\/host\/logos$/, () => import('../src/app/api/host/logos/route')],
  ['GET', /^\/img\/(\d+)$/, () => import('../src/app/img/[n]/route')],
];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost');
  for (const [method, re, load] of routes) {
    const m = re.exec(url.pathname);
    if (req.method !== method || !m) continue;
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (v) headers.set(k, String(v));
    const request = new Request(`http://localhost:${(server.address() as any).port}${req.url}`, { method, headers, body: method === 'POST' ? Buffer.concat(chunks) : undefined });
    const mod = await load();
    const ctx = { params: Promise.resolve({ code: m[1], n: m[1] }) };
    const out: Response = await mod[method](request, ctx);
    res.writeHead(out.status, Object.fromEntries(out.headers)); res.end(Buffer.from(await out.arrayBuffer())); return;
  }
  res.writeHead(404).end('no route');
});

server.listen(0, async () => {
  const port = (server.address() as any).port;
  const { run } = await import('./simulate');
  const results = await run(`http://localhost:${port}`, process.env.HOST_KEY!, Number(process.argv[2] ?? 70));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED');
  process.exit(failed ? 1 : 0);
});
