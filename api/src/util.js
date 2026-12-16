// Helpers shared by retail.js (Phase 3) and company.js (Phase 4).
export const all = async (stmt) => (await stmt.all()).results;
export const nowIST = () => { const t = Date.now() + 5.5 * 3600e3, d = new Date(t).toISOString(); return { date: d.slice(0, 10), hm: d.slice(11, 16), tomorrow: new Date(t + 864e5).toISOString().slice(0, 10), yesterday: new Date(t - 864e5).toISOString().slice(0, 10) }; };
export const amt = (l) => Math.round(l.qty_base * l.rate_paise);
export const sum = (lines) => lines.reduce((s, l) => s + amt(l), 0);
export const inList = (a) => a.map(() => '?').join(',');
export const bump = (db, type, id, delta) => db.prepare('INSERT INTO account_balances(account_type,account_id,balance_paise) VALUES(?,?,?) ON CONFLICT(account_type,account_id) DO UPDATE SET balance_paise=balance_paise+excluded.balance_paise').bind(type, id, delta);
export const audit = (db, uid, action, entity, id, o, n, note) => db.prepare('INSERT INTO audit_log(user_id,action,entity,entity_id,old_json,new_json,note) VALUES(?,?,?,?,?,?,?)').bind(uid, action, entity, id, o == null ? null : JSON.stringify(o), n == null ? null : JSON.stringify(n), note ?? null);
export const notifyStaff = (db, msg, type, id) => db.prepare("INSERT INTO notifications(user_id,message,ref_type,ref_id) SELECT id,?,?,? FROM users WHERE role IN ('admin','assistant') AND active=1").bind(msg, type, id);
export const notifyDist = (db, distId, msg, type, id) => db.prepare("INSERT INTO notifications(user_id,message,ref_type,ref_id) SELECT id,?,?,? FROM users WHERE role='distributor' AND party_id=? AND active=1").bind(msg, type, id, distId);

// Turns [{product_id, unit, qty, rate_paise?}] into locked lines using two queries (free plan allows few queries per request).
export async function buildLines(db, items, rateFor) {
  const ids = [...new Set((items || []).filter((i) => +i.qty > 0).map((i) => +i.product_id))];
  if (!ids.length) throw new Error('Add at least one item with a quantity');
  const ps = await all(db.prepare(`SELECT id,name,base_unit FROM products WHERE id IN (${inList(ids)})`).bind(...ids));
  const us = await all(db.prepare(`SELECT product_id,unit_name,factor FROM product_units WHERE product_id IN (${inList(ids)})`).bind(...ids));
  return items.filter((i) => +i.qty > 0).map((i) => {
    const p = ps.find((x) => x.id === +i.product_id); if (!p) throw new Error('Unknown product');
    const unit = i.unit || p.base_unit, u = us.find((x) => x.product_id === p.id && x.unit_name === unit);
    if (!u) throw new Error(`"${unit}" is not a unit of ${p.name}`);
    const rate = rateFor(p, i); if (rate == null || !(rate >= 0)) throw new Error(`No rate for ${p.name}`);
    return { product_id: p.id, name: p.name, base_unit: p.base_unit, unit, qty: +i.qty, qty_base: +(+i.qty * u.factor).toFixed(4), rate_paise: +rate };
  });
}
export async function unitsFor(db, ids) {
  ids = [...new Set(ids)]; if (!ids.length) return {};
  const us = await all(db.prepare(`SELECT product_id,unit_name,factor FROM product_units WHERE product_id IN (${inList(ids)})`).bind(...ids)), m = {};
  us.forEach((u) => (m[u.product_id] = m[u.product_id] || []).push({ unit_name: u.unit_name, factor: u.factor })); return m;
}
// Latest rate on or before `date` for the given products in one price list: Map(product_id -> rate_paise)
export async function ratesOf(db, listId, ids, date) {
  const m = new Map(); if (!listId) return m;
  for (let k = 0; k < ids.length; k += 60) {   // D1 allows ~100 bound values per query
    const part = ids.slice(k, k + 60);
    (await all(db.prepare(`SELECT i.product_id,i.rate_paise FROM price_list_items i WHERE i.price_list_id=? AND i.product_id IN (${inList(part)}) AND i.effective_from=(SELECT MAX(x.effective_from) FROM price_list_items x WHERE x.price_list_id=i.price_list_id AND x.product_id=i.product_id AND x.effective_from<=?)`).bind(listId, ...part, date))).forEach((r) => m.set(r.product_id, r.rate_paise));
  }
  return m;
}

// ---- permission helper for assistants (admin always passes) ----
export const perm = (auth, name) => [auth('admin', 'assistant'), async (c, next) => {
  if (c.get('u').role === 'assistant') {
    const p = JSON.parse((await c.env.DB.prepare("SELECT value FROM settings WHERE key='assistant_perms'").first('value')) || '{}');
    if (!p[name]) return c.json({ error: 'You do not have permission for this. Ask the admin.' }, 403);
  }
  await next();
}];

// ---- sales facts, updated incrementally at every dispatch so dashboards never scan raw orders ----
// level 'company' = company -> buyer (distributor or customer);  level 'distributor' = distributor -> its retailers.
// party = {type:'distributor'|'customer', id, typeCode}; lines: [{product_id, qty_base, amount_paise}]
const UPS_F = 'INSERT INTO sales_fact(sale_date,level,party_type,party_id,type_code,city_id,route_id,product_id,group_id,session,src,qty_base,amount_paise) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(sale_date,level,party_type,party_id,product_id,session) DO UPDATE SET qty_base=qty_base+excluded.qty_base, amount_paise=amount_paise+excluded.amount_paise';
const UPS_M = 'INSERT INTO sales_fact_m(month,level,party_type,party_id,type_code,city_id,route_id,product_id,group_id,session,qty_base,amount_paise) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(month,level,party_type,party_id,product_id,session) DO UPDATE SET qty_base=qty_base+excluded.qty_base, amount_paise=amount_paise+excluded.amount_paise';
export async function partyPlace(db, type, id) {   // city and route of a distributor or a customer
  const r = type === 'customer' ? await db.prepare('SELECT type,city_id,route_id FROM customers WHERE id=?').bind(id).first() : await db.prepare('SELECT d.city_id, c.route_id FROM distributors d JOIN cities c ON c.id=d.city_id WHERE d.id=?').bind(id).first();
  return { city: r?.city_id ?? null, route: r?.route_id ?? null, customerType: r?.type };
}
export async function salesStatements(db, level, date, session, party, lines, src = 'live') {
  if (!lines.length) return [];
  const g = await partyPlace(db, party.type, party.id), ids = [...new Set(lines.map((l) => l.product_id))];
  const gm = new Map((await all(db.prepare(`SELECT id,group_id FROM products WHERE id IN (${inList(ids)})`).bind(...ids))).map((p) => [p.id, p.group_id])), tc = party.typeCode || g.customerType || 'distributor';
  return lines.flatMap((l) => [db.prepare(UPS_F).bind(date, level, party.type, party.id, tc, g.city, g.route, l.product_id, gm.get(l.product_id) ?? null, session || '', src, l.qty_base, l.amount_paise),
    db.prepare(UPS_M).bind(date.slice(0, 7), level, party.type, party.id, tc, g.city, g.route, l.product_id, gm.get(l.product_id) ?? null, session || '', l.qty_base, l.amount_paise)]);
}
// Which customer types may see a product: no rows in product_visibility = everybody. Returns an SQL condition for alias p and its bind values.
export const visSql = (code) => ({ sql: "(NOT EXISTS (SELECT 1 FROM product_visibility v WHERE v.product_id=p.id) OR EXISTS (SELECT 1 FROM product_visibility v WHERE v.product_id=p.id AND v.type_code=?))", args: [code] });

// Active products a customer type may see, with the rate from one price list (and the MRP), units and photo version.
export async function productsForList(db, listId, typeCode, date, withMrp = true) {
  if (!listId) throw new Error('No price list is assigned yet');
  const mrp = withMrp ? await db.prepare("SELECT id FROM price_lists WHERE type='mrp' AND active=1 ORDER BY id LIMIT 1").first('id') : null, vis = visSql(typeCode);
  const R = '(SELECT rate_paise FROM price_list_items WHERE price_list_id=? AND product_id=p.id AND effective_from<=? ORDER BY effective_from DESC LIMIT 1)';
  const rows = await all(db.prepare(`SELECT p.id product_id,p.name,p.base_unit,p.group_id,g.name group_name,(SELECT updated_at FROM product_photos WHERE product_id=p.id) photo_v,${R} rate_paise,${mrp ? R : 'NULL'} mrp_paise FROM products p LEFT JOIN product_groups g ON g.id=p.group_id WHERE p.active=1 AND ${vis.sql} ORDER BY p.name`).bind(listId, date, ...(mrp ? [mrp, date] : []), ...vis.args));
  const us = await all(db.prepare('SELECT product_id,unit_name,factor FROM product_units'));
  return rows.filter((r) => r.rate_paise != null).map((r) => ({ ...r, units: us.filter((u) => u.product_id === r.product_id) }));
}
