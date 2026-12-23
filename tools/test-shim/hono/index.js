export class Hono {
  constructor() { this.routes = []; this.mw = []; this.err = null; }
  use(path, fn) { this.mw.push({ re: rx(path), fn }); }
  onError(f) { this.err = f; }
  get(p, ...h) { this.routes.push({ m: 'GET', re: rx(p), h }); } post(p, ...h) { this.routes.push({ m: 'POST', re: rx(p), h }); }
  put(p, ...h) { this.routes.push({ m: 'PUT', re: rx(p), h }); } patch(p, ...h) { this.routes.push({ m: 'PATCH', re: rx(p), h }); } delete(p, ...h) { this.routes.push({ m: 'DELETE', re: rx(p), h }); }
  async fetch(req, env) {
    const url = new URL(req.url), store = {}; let params = {}, res;
    const c = { env, method: req.method, req: { json: () => req.json(), param: (k) => params[k], header: (k) => req.headers.get(k), query: () => Object.fromEntries(url.searchParams) },
      json: (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } }), set: (k, v) => { store[k] = v; }, get: (k) => store[k] };
    const route = this.routes.find((r) => r.m === req.method && r.re.re.test(url.pathname));
    const chain = [...this.mw.filter((m) => m.re.re.test(url.pathname)).map((m) => m.fn), ...(route ? route.h : [(c) => c.json({ error: 'Not found' }, 404)])];
    if (route) { const m = url.pathname.match(route.re.re); route.re.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); }
    const run = async (i) => { if (i >= chain.length) return res; const r = await chain[i](c, () => run(i + 1)); if (r !== undefined) res = r; return res; };
    try { return await run(0); } catch (e) { return this.err ? this.err(e, c) : new Response(e.message, { status: 500 }); }
  }
}
function rx(p) { const keys = []; const s = p.replace(/\*/g, '.*').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }); return { re: new RegExp('^' + s + '$'), keys }; }
