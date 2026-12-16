// Reports: dashboard numbers, the flexible report builder (pivot), slow-mover alerts, report sets and saved reports.
// Everything reads sales_fact (daily) or sales_fact_m (monthly): old history and live dispatches together.
import { all, nowIST, perm } from './util.js';

const pad = (n) => String(n).padStart(2, '0');
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const shiftYear = (d, n) => { const [y, m, day] = d.split('-').map(Number); let t = new Date(Date.UTC(y + n, m - 1, day)); if (t.getUTCMonth() !== m - 1) t = new Date(Date.UTC(y + n, m - 1, 28)); return t.toISOString().slice(0, 10); };
const shiftMonth = (d, n) => { const [y, m, day] = d.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(Math.min(day, last))}`; };
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const diffDays = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5);
const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '');
const monthStart = (d) => d.slice(0, 8) + '01', monthEnd = (d) => `${d.slice(0, 8)}${pad(daysIn(+d.slice(0, 4), +d.slice(5, 7)))}`;
const LITRE = "('litre','litres','ltr','ltrs','liter','liters','l')", KG = "('kg','kgs','kilo','kilos','kilogram','kilograms')";

// Named sets (customer sets, city sets, product sets) become plain id lists
async function expandSets(db, f) {
  const out = { ...f }, items = async (ids) => (ids?.length ? (await all(db.prepare('SELECT item_key FROM report_set_items WHERE set_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)))).map((r) => r.item_key) : null);
  const ps = await items(f.party_sets), cs = await items(f.city_sets), pr = await items(f.product_sets);
  if (ps) { out.parties = [...(out.parties || []), ...ps]; if (!out.parties.length) out.none = true; }
  if (cs) { out.city_ids = [...(out.city_ids || []), ...cs.map(Number)]; if (!out.city_ids.length) out.none = true; }
  if (pr) { out.product_ids = [...(out.product_ids || []), ...pr.map(Number)]; if (!out.product_ids.length) out.none = true; }
  return out;
}
// One grouped query. o: {level, from, to, groupBy, measure, f, includeFoc, monthly}
async function aggregate(db, o) {
  const m = !!o.monthly, tbl = m ? 'sales_fact_m' : 'sales_fact', dcol = m ? 'f.month' : 'f.sale_date', from = m ? o.from.slice(0, 7) : o.from, to = m ? o.to.slice(0, 7) : o.to, f = o.f || {};
  const key = { none: "'all'", day: 'f.sale_date', month: m ? 'f.month' : 'substr(f.sale_date,1,7)', year: m ? 'substr(f.month,1,4)' : 'substr(f.sale_date,1,4)', party: "f.party_type||':'||f.party_id", type: 'f.type_code', city: 'COALESCE(f.city_id,0)', route: 'COALESCE(f.route_id,0)', product: 'COALESCE(p.count_as,p.id)', group: 'COALESCE(f.group_id,0)', session: 'f.session' }[o.groupBy || 'none'];
  let join = '', val = 'f.amount_paise';
  if (o.measure === 'qty') val = 'f.qty_base';
  else if (o.measure === 'litre' || o.measure === 'kg') { join = `JOIN (SELECT product_id, MAX(factor) factor FROM product_units WHERE lower(unit_name) IN ${o.measure === 'litre' ? LITRE : KG} GROUP BY product_id) mu ON mu.product_id=f.product_id`; val = 'f.qty_base/mu.factor'; }
  const w = ['f.level=?', `${dcol} BETWEEN ? AND ?`], a = [o.level, from, to], inJ = (col, arr) => { w.push(`${col} IN (SELECT value FROM json_each(?))`); a.push(JSON.stringify(arr)); };
  if (!o.includeFoc) w.push('f.type_code NOT IN (SELECT code FROM customer_types WHERE in_sales=0)');
  if (f.none) w.push('0');
  if (f.session) { w.push('f.session=?'); a.push(f.session); }
  if (f.types?.length) inJ('f.type_code', f.types);
  if (f.city_ids?.length) inJ('f.city_id', f.city_ids.map(Number));
  if (f.route_ids?.length) inJ('f.route_id', f.route_ids.map(Number));
  if (f.group_ids?.length) inJ('f.group_id', f.group_ids.map(Number));
  if (f.product_ids?.length) inJ('COALESCE(p.count_as,p.id)', f.product_ids.map(Number));   // choosing a product also includes the ones that count as it
  if (f.parties?.length) {
    const d = f.parties.filter((k) => k.startsWith('d:')).map((k) => +k.slice(2)), c = f.parties.filter((k) => k.startsWith('c:')).map((k) => +k.slice(2)), parts = [];
    if (d.length) { parts.push("(f.party_type='distributor' AND f.party_id IN (SELECT value FROM json_each(?)))"); a.push(JSON.stringify(d)); }
    if (c.length) { parts.push("(f.party_type='customer' AND f.party_id IN (SELECT value FROM json_each(?)))"); a.push(JSON.stringify(c)); }
    w.push(parts.length ? '(' + parts.join(' OR ') + ')' : '0');
  }
  return all(db.prepare(`SELECT ${key} k, SUM(${val}) v, SUM(f.amount_paise) amount, SUM(f.qty_base) qty FROM ${tbl} f JOIN products p ON p.id=f.product_id ${join} WHERE ${w.join(' AND ')} GROUP BY k ORDER BY ${['day', 'month', 'year'].includes(o.groupBy) ? 'k' : 'v DESC'} LIMIT 500`).bind(...a));
}
async function labelsFor(db, groupBy) {
  const L = new Map(), put = (rows, f) => rows.forEach((r) => L.set(f(r), r.name ?? r.label));
  if (groupBy === 'party') { put(await all(db.prepare('SELECT id,name FROM distributors')), (r) => 'distributor:' + r.id); put(await all(db.prepare('SELECT id,name FROM customers')), (r) => 'customer:' + r.id); }
  else if (groupBy === 'type') put(await all(db.prepare('SELECT code id,label FROM customer_types')), (r) => r.id);
  else if (groupBy === 'city') { put(await all(db.prepare('SELECT id,name FROM cities')), (r) => r.id); L.set(0, 'No city'); }
  else if (groupBy === 'route') { put(await all(db.prepare('SELECT id,name FROM routes')), (r) => r.id); L.set(0, 'No route'); }
  else if (groupBy === 'product') put(await all(db.prepare('SELECT id,name FROM products')), (r) => r.id);
  else if (groupBy === 'group') { put(await all(db.prepare('SELECT id,name FROM product_groups')), (r) => r.id); L.set(0, 'No group'); }
  else if (groupBy === 'session') { L.set('AM', 'AM'); L.set('PM', 'PM'); L.set('', 'Old data (no AM/PM)'); }
  return L;
}
const labelOf = (L, groupBy, k) => L.get(k) ?? (['day', 'month', 'year', 'none'].includes(groupBy) ? String(k) : `#${k}`);
const legacyF = (q) => { const f = {}; if (q.session) f.session = q.session; if (q.type) f.types = [q.type]; if (q.route_id) f.route_ids = [+q.route_id]; if (q.city_id) f.city_ids = [+q.city_id]; if (q.group_id) f.group_ids = [+q.group_id]; if (q.product_id) f.product_ids = [+q.product_id]; if (q.distributor_id) f.parties = ['d:' + q.distributor_id]; return f; };

export function mountReports(app, { auth }) {
  const V = perm(auth, 'view_reports');
  const lvl = (q) => (q === 'distributor' ? 'distributor' : 'company');

  // ---- dashboard: one day versus the same day last year, last year's daily average, last month's daily average ----
  app.get('/api/c/reports/compare', ...V, async (c) => {
    const q = c.req.query(), db = c.env.DB, date = isDate(q.date) ? q.date : addDays(nowIST().date, -1), level = lvl(q.level), f = legacyF(q), inc = q.include_foc === '1';
    const [y, m] = date.split('-').map(Number), pm = m === 1 ? [y - 1, 12] : [y, m - 1], ly = shiftYear(date, -1);
    const T = async (from, to, monthly) => { const r = (await aggregate(db, { level, from, to, groupBy: 'none', measure: 'amount', f, includeFoc: inc, monthly }))[0]; return { amount: r?.amount || 0, qty: r?.qty || 0 }; };
    const avg = (r, n) => ({ amount: Math.round(r.amount / n), qty: +(r.qty / n).toFixed(3) });
    const [today, lyDay, lyYear, lmMonth] = await Promise.all([T(date, date, false), T(ly, ly, false), T(`${y - 1}-01-01`, `${y - 1}-12-31`, true), T(`${pm[0]}-${pad(pm[1])}-01`, `${pm[0]}-${pad(pm[1])}-${pad(daysIn(pm[0], pm[1]))}`, true)]);
    return c.json({ date, ly_date: ly, value: today, ly_same_day: lyDay, ly_avg: avg(lyYear, leap(y - 1) ? 366 : 365), lm_avg: avg(lmMonth, daysIn(pm[0], pm[1])), notes: { ly_avg: `average per day in ${y - 1}`, lm_avg: `average per day in ${pm[0]}-${pad(pm[1])}` } });
  });
  app.get('/api/c/reports/trend', ...V, async (c) => {
    const q = c.req.query(), db = c.env.DB, now = nowIST().date, level = lvl(q.level), f = legacyF(q), inc = q.include_foc === '1';
    let to = isDate(q.to) ? q.to : now, from = isDate(q.from) ? q.from : addDays(to, -29); if (from > to) [from, to] = [to, from]; if (diffDays(from, to) > 800) from = addDays(to, -800);
    const daily = diffDays(from, to) <= 92, run = async (a, b) => (await aggregate(db, { level, from: a, to: b, groupBy: daily ? 'day' : 'month', measure: 'amount', f, includeFoc: inc, monthly: !daily })).map((r) => ({ d: r.k, amount: r.amount, qty: r.qty }));
    const [rows, prevRaw] = await Promise.all([run(from, to), run(shiftYear(from, -1), shiftYear(to, -1))]);
    return c.json({ from, to, bucket: daily ? 'day' : 'month', rows, prev: prevRaw.map((r) => ({ ...r, d: daily ? shiftYear(r.d, 1) : `${+r.d.slice(0, 4) + 1}${r.d.slice(4)}` })) });
  });
  app.get('/api/c/reports/breakdown', ...V, async (c) => {
    const q = c.req.query(), db = c.env.DB, now = nowIST().date, level = lvl(q.level), f = legacyF(q), inc = q.include_foc === '1', by = { distributor: 'party', party: 'party', city: 'city', route: 'route', product: 'product', group: 'group', session: 'session', type: 'type' }[q.by] || 'party';
    let to = isDate(q.to) ? q.to : now, from = isDate(q.from) ? q.from : addDays(to, -29); if (from > to) [from, to] = [to, from]; if (diffDays(from, to) > 800) from = addDays(to, -800);
    const daily = diffDays(from, to) <= 92, run = (a, b) => aggregate(db, { level, from: a, to: b, groupBy: by, measure: 'amount', f, includeFoc: inc, monthly: !daily });
    const [cur, prev, L] = await Promise.all([run(from, to), run(shiftYear(from, -1), shiftYear(to, -1)), labelsFor(db, by)]);
    const keys = new Set([...cur.map((r) => r.k), ...prev.map((r) => r.k)]), cm = new Map(cur.map((r) => [r.k, r])), pmap = new Map(prev.map((r) => [r.k, r]));
    const rows = [...keys].map((k) => ({ key: k, label: labelOf(L, by, k), amount: cm.get(k)?.amount || 0, qty: cm.get(k)?.qty || 0, prev_amount: pmap.get(k)?.amount || 0, prev_qty: pmap.get(k)?.qty || 0 })).sort((x, y) => y.amount - x.amount).slice(0, 60);
    return c.json({ from, to, by: q.by || 'distributor', bucket: daily ? 'day' : 'month', rows });
  });

  // ---- the report builder ----
  // spec: {level, measure: amount|qty|litre|kg, from, to, compare: {mode: none|ly|lm|prev|custom, from, to}, per_day, group_by, filters: {types, parties, party_sets, city_ids, city_sets, route_ids, group_ids, product_ids, product_sets, session}, include_foc}
  async function pivot(db, s) {
    const level = lvl(s.level), measure = ['amount', 'qty', 'litre', 'kg'].includes(s.measure) ? s.measure : 'amount', groupBy = ['none', 'day', 'month', 'year', 'party', 'type', 'city', 'route', 'product', 'group', 'session'].includes(s.group_by) ? s.group_by : 'none';
    if (!isDate(s.from) || !isDate(s.to)) throw new Error('Choose the period (from and to dates)'); if (s.from > s.to) throw new Error('The from date is after the to date');
    if (diffDays(s.from, s.to) > 1500) throw new Error('Choose a period of at most about 4 years');
    const f = await expandSets(db, s.filters || {}), cm = s.compare || { mode: 'none' };
    let B = null;
    if (cm.mode === 'ly') B = { from: shiftYear(s.from, -1), to: shiftYear(s.to, -1) };
    else if (cm.mode === 'lm') B = { from: shiftMonth(s.from, -1), to: shiftMonth(s.to, -1) };
    else if (cm.mode === 'prev') { const n = diffDays(s.from, s.to) + 1; B = { from: addDays(s.from, -n), to: addDays(s.from, -1) }; }
    else if (cm.mode === 'custom') { if (!isDate(cm.from) || !isDate(cm.to)) throw new Error('Choose the comparison dates'); B = { from: cm.from, to: cm.to }; }
    const aligned = (p) => p.from.slice(8) === '01' && p.to === monthEnd(p.to), monthly = (p) => groupBy !== 'day' && aligned(p);
    if (groupBy === 'day' && Math.max(diffDays(s.from, s.to), B ? diffDays(B.from, B.to) : 0) > 400) throw new Error('Day-by-day needs a period of 400 days or less');
    const run = (p) => aggregate(db, { level, from: p.from, to: p.to, groupBy, measure, f, includeFoc: !!s.include_foc, monthly: monthly(p) });
    const A = { from: s.from, to: s.to }, [ra, rb, L] = await Promise.all([run(A), B ? run(B) : [], labelsFor(db, groupBy)]);
    const nA = diffDays(A.from, A.to) + 1, nB = B ? diffDays(B.from, B.to) + 1 : 1, pd = !!s.per_day, di = (v, n) => (pd ? v / n : v);
    // time groupings: line up the comparison period with the main one by position (day 1 with day 1 ...)
    const timeKey = ['day', 'month', 'year'].includes(groupBy), keys = [...new Set([...ra.map((r) => r.k), ...(timeKey ? [] : rb.map((r) => r.k))])];
    const ma = new Map(ra.map((r) => [r.k, r])), mb = new Map(rb.map((r) => [r.k, r]));
    let rows;
    if (timeKey && B) { const bs = rb.map((r) => r.k); rows = [...ra].map((r, i) => ({ key: r.k, label: r.k, v: di(r.v, nA), a: r.amount, q: r.qty, v2: bs[i] !== undefined ? di(rb[i].v, nB) : 0, key2: bs[i] ?? null })); }
    else rows = keys.map((k) => ({ key: k, label: labelOf(L, groupBy, k), v: di(ma.get(k)?.v || 0, nA), a: ma.get(k)?.amount || 0, q: ma.get(k)?.qty || 0, v2: B ? di(mb.get(k)?.v || 0, nB) : null }));
    if (!timeKey) rows.sort((x, y) => y.v - x.v);
    rows.forEach((r) => { if (B) { r.delta = r.v - r.v2; r.pct = r.v2 > 0 ? (r.delta / r.v2) * 100 : null; } });
    return { level, measure, group_by: groupBy, per_day: pd, periods: { a: { ...A, days: nA }, b: B ? { ...B, days: nB } : null }, unit: { amount: '₹', qty: 'nos', litre: 'litre', kg: 'kg' }[measure], rows: rows.slice(0, 300), totals: { v: di(ra.reduce((t, r) => t + r.v, 0), nA), v2: B ? di(rb.reduce((t, r) => t + r.v, 0), nB) : null } };
  }
  app.post('/api/c/reports/pivot', ...V, async (c) => c.json(await pivot(c.env.DB, await c.req.json())));

  // Parties whose current-month average per day is below last month's average per day (calendar days; this month counts up to yesterday)
  app.post('/api/c/reports/slow', ...V, async (c) => {
    const s = await c.req.json(), db = c.env.DB, now = nowIST().date, yest = addDays(now, -1), cur0 = monthStart(yest);
    if (yest < monthStart(now)) return c.json({ rows: [], note: 'It is the first day of the month: no days have passed yet.' });   // yesterday belongs to the previous month
    const prevFrom = shiftMonth(cur0, -1), prevTo = addDays(cur0, -1), nCur = diffDays(cur0, yest) + 1, nPrev = diffDays(prevFrom, prevTo) + 1;
    const f = await expandSets(db, s.filters || {}), base = { level: lvl(s.level), measure: ['amount', 'qty', 'litre', 'kg'].includes(s.measure) ? s.measure : 'amount', groupBy: s.group_by === 'type' || s.group_by === 'city' || s.group_by === 'route' ? s.group_by : 'party', f, includeFoc: !!s.include_foc };
    const [cur, prev, L] = await Promise.all([aggregate(db, { ...base, from: cur0, to: yest, monthly: false }), aggregate(db, { ...base, from: prevFrom, to: prevTo, monthly: true }), labelsFor(db, base.groupBy)]);
    const cm = new Map(cur.map((r) => [r.k, r.v / nCur]));
    const rows = prev.map((r) => ({ key: r.k, label: labelOf(L, base.groupBy, r.k), prev_avg: r.v / nPrev, cur_avg: cm.get(r.k) || 0 })).filter((r) => r.cur_avg < r.prev_avg).map((r) => ({ ...r, pct: ((r.cur_avg - r.prev_avg) / r.prev_avg) * 100 })).sort((x, y) => x.pct - y.pct);
    return c.json({ measure: base.measure, unit: { amount: '₹', qty: 'nos', litre: 'litre', kg: 'kg' }[base.measure], current: { from: cur0, to: yest, days: nCur }, previous: { from: prevFrom, to: prevTo, days: nPrev }, rows });
  });

  // ---- named sets (customer sets, city sets, product sets) and saved reports ----
  app.get('/api/c/report-sets', ...V, async (c) => {
    const sets = await all(c.env.DB.prepare('SELECT * FROM report_sets ORDER BY kind,name')), items = await all(c.env.DB.prepare('SELECT set_id,item_key FROM report_set_items'));
    return c.json(sets.map((s) => ({ ...s, items: items.filter((i) => i.set_id === s.id).map((i) => i.item_key) })));
  });
  app.post('/api/c/report-sets', ...V, async (c) => {   // {id?, kind, name, items:[keys]}
    const b = await c.req.json(), db = c.env.DB, name = String(b.name || '').trim();
    if (!['customer', 'city', 'product'].includes(b.kind) || !name) throw new Error('Choose the kind of set and give it a name');
    let id = b.id; if (id) await db.prepare('UPDATE report_sets SET name=? WHERE id=?').bind(name, id).run(); else id = (await db.prepare('INSERT INTO report_sets(kind,name) VALUES(?,?)').bind(b.kind, name).run()).meta.last_row_id;
    const items = [...new Set((b.items || []).map(String))];
    await db.batch([db.prepare('DELETE FROM report_set_items WHERE set_id=?').bind(id), ...items.map((k) => db.prepare('INSERT INTO report_set_items(set_id,item_key) VALUES(?,?)').bind(id, k))]);
    return c.json({ id });
  });
  app.delete('/api/c/report-sets/:id', ...V, async (c) => { await c.env.DB.batch([c.env.DB.prepare('DELETE FROM report_set_items WHERE set_id=?').bind(c.req.param('id')), c.env.DB.prepare('DELETE FROM report_sets WHERE id=?').bind(c.req.param('id'))]); return c.json({ ok: true }); });
  app.get('/api/c/saved-reports', ...V, async (c) => c.json((await all(c.env.DB.prepare('SELECT id,name,spec_json FROM saved_reports ORDER BY name'))).map((r) => ({ id: r.id, name: r.name, spec: JSON.parse(r.spec_json) }))));
  app.post('/api/c/saved-reports', ...V, async (c) => { const b = await c.req.json(); if (!String(b.name || '').trim() || !b.spec) throw new Error('Give the report a name'); const r = await c.env.DB.prepare('INSERT INTO saved_reports(name,spec_json,created_by) VALUES(?,?,?)').bind(String(b.name).trim(), JSON.stringify(b.spec), c.get('u').uid).run(); return c.json({ id: r.meta.last_row_id }); });
  app.delete('/api/c/saved-reports/:id', ...V, async (c) => { await c.env.DB.prepare('DELETE FROM saved_reports WHERE id=?').bind(c.req.param('id')).run(); return c.json({ ok: true }); });

  // ---- maintenance: rebuild the live sales facts from the dispatch records (old history rows are kept) ----
  app.post('/api/admin/rebuild-sales', auth('admin'), async (c) => {
    const b = await c.req.json().catch(() => ({})), db = c.env.DB, from = (isDate(b.from) ? b.from : '2000-01-01').slice(0, 7) + '-01';
    const dgeo = new Map((await all(db.prepare('SELECT d.id,d.city_id,ci.route_id FROM distributors d JOIN cities ci ON ci.id=d.city_id'))).map((r) => [r.id, r])), cgeo = new Map((await all(db.prepare('SELECT id,type,city_id,route_id FROM customers'))).map((r) => [r.id, r]));
    const grp = new Map((await all(db.prepare('SELECT id,group_id FROM products'))).map((p) => [p.id, p.group_id]));
    const rows = [
      ...(await all(db.prepare("SELECT cd.dispatch_date d,o.session,'company' level,'distributor' pt,o.distributor_id pid,cd.items_json FROM company_dispatches cd JOIN company_orders o ON o.id=cd.order_id WHERE cd.dispatch_date>=?").bind(from))),
      ...(await all(db.prepare("SELECT dd.dispatch_date d,m.session,'distributor' level,'distributor' pt,m.distributor_id pid,dd.items_json FROM demand_dispatches dd JOIN demands m ON m.id=dd.demand_id WHERE dd.dispatch_date>=?").bind(from))),
      ...(await all(db.prepare("SELECT cd.dispatch_date d,COALESCE(o.session,'') session,'company' level,'customer' pt,o.customer_id pid,cd.items_json FROM customer_dispatches cd JOIN customer_orders o ON o.id=cd.order_id WHERE cd.dispatch_date>=?").bind(from)))];
    const agg = new Map();
    rows.forEach((r) => JSON.parse(r.items_json).forEach((l) => { const k = [r.d, r.level, r.pt, r.pid, l.product_id, r.session || ''].join('|'), x = agg.get(k) || { r, l, qty: 0, amt: 0 }; x.qty += l.qty_base; x.amt += l.amount_paise || 0; agg.set(k, x); }));
    const st = [db.prepare("DELETE FROM sales_fact WHERE src='live' AND sale_date>=?").bind(from)];
    for (const [k, x] of agg) {
      const [d, level, pt, pid, prod, sess] = k.split('|'), g = pt === 'customer' ? cgeo.get(+pid) : dgeo.get(+pid); if (!g) continue;
      const tc = pt === 'customer' ? g.type : level === 'company' ? 'distributor' : 'retailer';
      st.push(db.prepare("INSERT INTO sales_fact(sale_date,level,party_type,party_id,type_code,city_id,route_id,product_id,group_id,session,src,qty_base,amount_paise) VALUES(?,?,?,?,?,?,?,?,?,?,'live',?,?) ON CONFLICT(sale_date,level,party_type,party_id,product_id,session) DO UPDATE SET qty_base=qty_base+excluded.qty_base, amount_paise=amount_paise+excluded.amount_paise").bind(d, level, pt, +pid, tc, g.city_id ?? null, g.route_id ?? null, +prod, grp.get(+prod) ?? null, sess, x.qty, x.amt));
    }
    st.push(db.prepare('DELETE FROM sales_fact_m WHERE month>=?').bind(from.slice(0, 7)),
      db.prepare("INSERT INTO sales_fact_m(month,level,party_type,party_id,type_code,city_id,route_id,product_id,group_id,session,qty_base,amount_paise) SELECT substr(sale_date,1,7),level,party_type,party_id,MIN(type_code),MIN(city_id),MIN(route_id),product_id,MIN(group_id),session,SUM(qty_base),SUM(amount_paise) FROM sales_fact WHERE sale_date>=? GROUP BY substr(sale_date,1,7),level,party_type,party_id,product_id,session").bind(from));
    for (let i = 0; i < st.length; i += 100) await db.batch(st.slice(i, i + 100));
    return c.json({ ok: true, rows: agg.size });
  });
}
