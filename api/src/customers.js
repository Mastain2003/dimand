// Part 2: customers without login (Institution, DCS, Direct Retailer, FOC) and the customer-type rules.
import { all } from './util.js';

const lc = (v) => String(v ?? '').trim().toLowerCase();
export function mountCustomers(app, { auth }) {
  const STAFF = auth('admin', 'assistant'), ADMIN = auth('admin');
  app.get('/api/customer-types', STAFF, async (c) => c.json(await all(c.env.DB.prepare('SELECT * FROM customer_types ORDER BY sort'))));
  app.put('/api/customer-types/:code', ADMIN, async (c) => {   // switch "keeps balance and payments" / "counts in sales" per type
    const b = await c.req.json(), code = c.req.param('code');
    if (code === 'distributor') throw new Error('Distributor rules are fixed');
    await c.env.DB.prepare('UPDATE customer_types SET has_ledger=COALESCE(?,has_ledger), in_sales=COALESCE(?,in_sales) WHERE code=?').bind(b.has_ledger === undefined ? null : b.has_ledger ? 1 : 0, b.in_sales === undefined ? null : b.in_sales ? 1 : 0, code).run();
    return c.json({ ok: true });
  });
  app.get('/api/customers', STAFF, async (c) => {
    const q = c.req.query(), w = ['1=1'], a = [];
    if (q.type) { w.push('c.type=?'); a.push(q.type); }
    return c.json(await all(c.env.DB.prepare(`SELECT c.*, ct.label type_label, ct.has_ledger, ct.in_sales, ci.name city_name, r.name route_name, r.open_route, pl.name price_list_name, COALESCE(b.balance_paise,0) balance_paise
      FROM customers c JOIN customer_types ct ON ct.code=c.type LEFT JOIN cities ci ON ci.id=c.city_id LEFT JOIN routes r ON r.id=c.route_id LEFT JOIN price_lists pl ON pl.id=c.price_list_id
      LEFT JOIN account_balances b ON b.account_type='customer' AND b.account_id=c.id WHERE ${w.join(' AND ')} ORDER BY c.name LIMIT 1000`).bind(...a)));
  });
  async function place(db, b, cur) {   // a customer with a city follows the city's route; without a city it needs an open route
    let city = b.city_id !== undefined ? b.city_id || null : cur?.city_id ?? null, route = b.route_id !== undefined ? b.route_id || null : cur?.route_id ?? null;
    if (city) { const ci = await db.prepare('SELECT route_id FROM cities WHERE id=?').bind(city).first(); if (!ci) throw new Error('City not found'); route = ci.route_id; }
    else if (route) { const r = await db.prepare('SELECT id FROM routes WHERE id=?').bind(route).first(); if (!r) throw new Error('Route not found'); await db.prepare('UPDATE routes SET open_route=1 WHERE id=?').bind(route).run(); }
    return { city, route };
  }
  app.post('/api/customers', ADMIN, async (c) => {
    const b = await c.req.json(), db = c.env.DB, name = String(b.name || '').trim().replace(/\s+/g, ' ');
    if (!name) throw new Error('Name is required');
    const ty = await db.prepare('SELECT code,has_login FROM customer_types WHERE code=?').bind(b.type).first(); if (!ty || ty.has_login) throw new Error('Choose Institution, DCS, Direct Retailer or FOC');
    const p = await place(db, b, null);
    const r = await db.prepare('INSERT INTO customers(name,name_key,type,city_id,route_id,price_list_id,mobile,gstin,address,active) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(name, lc(name), ty.code, p.city, p.route, b.price_list_id || null, b.mobile || null, b.gstin || null, b.address || null, b.active === 0 || b.active === false ? 0 : 1).run();
    return c.json({ id: r.meta.last_row_id });
  });
  app.put('/api/customers/:id', ADMIN, async (c) => {
    const b = await c.req.json(), db = c.env.DB, cur = await db.prepare('SELECT * FROM customers WHERE id=?').bind(c.req.param('id')).first(); if (!cur) throw new Error('Customer not found');
    const p = await place(db, b, cur), name = b.name === undefined ? cur.name : String(b.name).trim().replace(/\s+/g, ' ');
    await db.prepare('UPDATE customers SET name=?,name_key=?,city_id=?,route_id=?,price_list_id=?,mobile=?,gstin=?,address=?,active=? WHERE id=?').bind(name, lc(name), p.city, p.route, b.price_list_id === undefined ? cur.price_list_id : b.price_list_id || null, b.mobile === undefined ? cur.mobile : b.mobile || null,
      b.gstin === undefined ? cur.gstin : b.gstin || null, b.address === undefined ? cur.address : b.address || null, b.active === undefined ? cur.active : b.active ? 1 : 0, cur.id).run();
    return c.json({ ok: true });
  });
}
