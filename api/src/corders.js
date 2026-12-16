// Orders entered by company staff for customers without login (institution, DCS, direct retailer, FOC), their dispatches, ledger and payments.
import { all, nowIST, sum, inList, bump, audit, buildLines, salesStatements, perm, productsForList, visSql } from './util.js';

export function mountCustomerOrders(app, { auth }) {
  const STAFF = auth('admin', 'assistant'), ADMIN = auth('admin'), AO = perm(auth, 'approve_orders'), DI = perm(auth, 'dispatch'), VL = perm(auth, 'view_ledgers');
  const cust = async (db, id) => { const r = await db.prepare('SELECT c.*, ct.has_ledger, ct.label type_label FROM customers c JOIN customer_types ct ON ct.code=c.type WHERE c.id=?').bind(id).first(); if (!r) throw new Error('Customer not found'); return r; };
  async function productsFor(db, cu) {
    if (cu.type === 'foc' && !cu.price_list_id) {   // free issue: nothing is charged
      const vis = visSql('foc'), rows = await all(db.prepare(`SELECT p.id product_id,p.name,p.base_unit,p.group_id,g.name group_name,(SELECT updated_at FROM product_photos WHERE product_id=p.id) photo_v,0 rate_paise,NULL mrp_paise FROM products p LEFT JOIN product_groups g ON g.id=p.group_id WHERE p.active=1 AND ${vis.sql} ORDER BY p.name`).bind(...vis.args)), us = await all(db.prepare('SELECT product_id,unit_name,factor FROM product_units'));
      return rows.map((r) => ({ ...r, units: us.filter((u) => u.product_id === r.product_id) }));
    }
    return productsForList(db, cu.price_list_id, cu.type, nowIST().date, true);
  }
  async function decorate(db, rows) {
    const ids = rows.map((r) => r.id).slice(0, 90), dd = ids.length ? await all(db.prepare(`SELECT order_id,dispatch_date,items_json FROM customer_dispatches WHERE order_id IN (${inList(ids)}) ORDER BY id`).bind(...ids)) : [];
    return rows.map(({ items_json, ...r }) => { const items = JSON.parse(items_json), ds = dd.filter((x) => x.order_id === r.id).map((x) => ({ date: x.dispatch_date, items: JSON.parse(x.items_json) })), got = {}; ds.forEach((d) => d.items.forEach((i) => { if (!i.free) got[i.product_id] = (got[i.product_id] || 0) + i.qty_base; })); return { ...r, items, dispatches: ds, dispatched_base: got, total_paise: sum(items) }; });
  }
  app.get('/api/c/customers/:id/products', STAFF, async (c) => c.json(await productsFor(c.env.DB, await cust(c.env.DB, c.req.param('id')))));
  app.post('/api/c/customer-orders', ...AO, async (c) => {   // {customer_id, order_date?, session?, items:[{product_id,unit,qty,rate_paise?}], note}
    const b = await c.req.json(), db = c.env.DB, now = nowIST(), cu = await cust(db, b.customer_id), date = b.order_date || now.date;
    if (!cu.active) throw new Error('This customer is inactive'); if (![now.yesterday, now.date, now.tomorrow].includes(date)) throw new Error('The date must be yesterday, today or tomorrow');
    if (b.session && !['AM', 'PM'].includes(b.session)) throw new Error('Choose AM or PM, or leave it empty');
    const pm = new Map((await productsFor(db, cu)).map((p) => [p.product_id, p])), lines = await buildLines(db, b.items, (p, i) => (i.rate_paise !== undefined && i.rate_paise !== '' && i.rate_paise !== null ? +i.rate_paise : pm.get(p.id)?.rate_paise));
    const r = await db.prepare('INSERT INTO customer_orders(customer_id,order_date,session,items_json,note,created_by) VALUES(?,?,?,?,?,?)').bind(cu.id, date, b.session || null, JSON.stringify(lines), b.note ?? null, c.get('u').uid).run();
    return c.json({ id: r.meta.last_row_id, total_paise: sum(lines) });
  });
  app.get('/api/c/customer-orders', STAFF, async (c) => {
    const q = c.req.query(), w = ['1=1'], a = [];
    if (q.status) { const st = q.status.split(','); w.push(`o.status IN (${inList(st)})`); a.push(...st); } if (q.customer_id) { w.push('o.customer_id=?'); a.push(q.customer_id); } if (q.date) { w.push('o.order_date=?'); a.push(q.date); }
    if (q.q && q.q.trim()) { const t = q.q.trim().replace(/^#/, ''); w.push('(c.name LIKE ? OR o.id=?)'); a.push(`%${t}%`, /^\d+$/.test(t) ? +t : -1); }
    return c.json(await decorate(c.env.DB, await all(c.env.DB.prepare(`SELECT o.*, c.name customer_name, c.type customer_type, ct.label type_label, ct.has_ledger FROM customer_orders o JOIN customers c ON c.id=o.customer_id JOIN customer_types ct ON ct.code=c.type WHERE ${w.join(' AND ')} ORDER BY o.id DESC LIMIT 150`).bind(...a))));
  });
  const myOrder = async (db, id) => { const o = await db.prepare('SELECT * FROM customer_orders WHERE id=?').bind(id).first(); if (!o) throw new Error('Order not found'); return o; };
  const hasDispatch = (db, id) => db.prepare('SELECT 1 x FROM customer_dispatches WHERE order_id=? LIMIT 1').bind(id).first();
  app.put('/api/c/customer-orders/:id', ...AO, async (c) => {
    const b = await c.req.json(), db = c.env.DB, o = await myOrder(db, c.req.param('id')), cu = await cust(db, o.customer_id);
    if (o.status !== 'open' || (await hasDispatch(db, o.id))) throw new Error('Only an order with nothing dispatched yet can be edited');
    const was = new Map(JSON.parse(o.items_json).map((l) => [l.product_id, l.rate_paise])), pm = new Map((await productsFor(db, cu)).map((p) => [p.product_id, p]));
    const lines = await buildLines(db, b.items, (p, i) => (i.rate_paise !== undefined && i.rate_paise !== '' && i.rate_paise !== null ? +i.rate_paise : was.get(p.id) ?? pm.get(p.id)?.rate_paise));
    await db.batch([db.prepare('UPDATE customer_orders SET items_json=?, note=COALESCE(?,note) WHERE id=?').bind(JSON.stringify(lines), b.note ?? null, o.id), audit(db, c.get('u').uid, 'customer_order_edit', 'customer_order', o.id, JSON.parse(o.items_json), lines, b.note)]);
    return c.json({ ok: true, total_paise: sum(lines) });
  });
  app.post('/api/c/customer-orders/:id/cancel', ...AO, async (c) => {
    const db = c.env.DB, o = await myOrder(db, c.req.param('id'));
    if (o.status !== 'open' || (await hasDispatch(db, o.id))) throw new Error('Only an order with nothing dispatched yet can be cancelled');
    await db.batch([db.prepare("UPDATE customer_orders SET status='cancelled' WHERE id=?").bind(o.id), audit(db, c.get('u').uid, 'customer_order_cancel', 'customer_order', o.id, { status: o.status }, { status: 'cancelled' })]);
    return c.json({ ok: true });
  });
  app.post('/api/c/customer-orders/:id/dispatch', ...DI, async (c) => {   // {items:[{product_id,qty_base}], dispatch_date?, close_short?}
    const b = await c.req.json(), db = c.env.DB, o = await myOrder(db, c.req.param('id')), cu = await cust(db, o.customer_id);
    if (!['open', 'part_dispatched'].includes(o.status)) throw new Error('This order cannot be dispatched');
    const ap = JSON.parse(o.items_json), prev = await all(db.prepare('SELECT items_json FROM customer_dispatches WHERE order_id=?').bind(o.id)), got = {};
    prev.forEach((p) => JSON.parse(p.items_json).forEach((i) => { if (!i.free) got[i.product_id] = (got[i.product_id] || 0) + i.qty_base; }));
    const lines = [];
    for (const it of b.items || []) {
      const q = +it.qty_base; if (!(q > 0)) continue; const a = ap.find((x) => x.product_id === +it.product_id); if (!a) throw new Error('Item is not in this order');
      const left = a.qty_base - (got[a.product_id] || 0); if (q > left + 1e-6) throw new Error(`Too much of ${a.name}: only ${+left.toFixed(3)} ${a.base_unit} left`);
      lines.push({ product_id: a.product_id, name: a.name, base_unit: a.base_unit, qty_base: q, rate_paise: a.rate_paise, amount_paise: Math.round(q * a.rate_paise) }); got[a.product_id] = (got[a.product_id] || 0) + q;
    }
    if (!lines.length && !b.close_short) throw new Error('Enter a quantity to dispatch');
    const done = b.close_short || ap.every((a) => a.qty_base - (got[a.product_id] || 0) < 1e-6), status = done ? 'dispatched' : 'part_dispatched', date = b.dispatch_date || nowIST().date, st = [], total = lines.reduce((t, l) => t + l.amount_paise, 0);
    if (lines.length) {
      st.push(db.prepare('INSERT INTO customer_dispatches(order_id,dispatch_date,items_json) VALUES(?,?,?)').bind(o.id, date, JSON.stringify(lines)));
      if (cu.has_ledger) st.push(db.prepare("INSERT INTO ledger_entries(account_type,account_id,entry_date,session,dr_paise,source_type,source_id) VALUES('customer',?,?,?,?,'customer_dispatch',last_insert_rowid())").bind(cu.id, date, o.session, total), bump(db, 'customer', cu.id, total));
      st.push(...(await salesStatements(db, 'company', date, o.session || '', { type: 'customer', id: cu.id, typeCode: cu.type }, lines)));
    }
    st.push(db.prepare('UPDATE customer_orders SET status=? WHERE id=?').bind(status, o.id));
    await db.batch(st);
    return c.json({ ok: true, status, total_paise: total, benefits: [] });
  });

  // ---- ledger and payments of customers that keep a balance (institutions) ----
  const needLedger = async (db, id) => { const cu = await cust(db, id); if (!cu.has_ledger) throw new Error(`${cu.type_label} customers have no balance or payments`); return cu; };
  app.get('/api/c/customers/:id/ledger', ...VL, async (c) => {
    const cu = await cust(c.env.DB, c.req.param('id'));
    const rows = await all(c.env.DB.prepare(`SELECT l.id,l.entry_date,l.session,l.dr_paise,l.cr_paise,l.source_type,l.source_id,l.note lnote,cd.order_id,p.id pay_id,p.mode,p.note,p.reversed_of,EXISTS(SELECT 1 FROM payments q WHERE q.reversed_of=p.id) reversed
      FROM ledger_entries l LEFT JOIN customer_dispatches cd ON l.source_type='customer_dispatch' AND cd.id=l.source_id LEFT JOIN payments p ON l.source_type IN ('payment','reversal') AND p.id=l.source_id
      WHERE l.account_type='customer' AND l.account_id=? ORDER BY l.entry_date,l.id`).bind(cu.id));
    let bal = 0; return c.json({ customer: { id: cu.id, name: cu.name, type_label: cu.type_label, has_ledger: !!cu.has_ledger }, entries: rows.map((r) => ({ ...r, balance_paise: (bal += r.dr_paise - r.cr_paise) })) });
  });
  app.post('/api/c/customer-payments', ADMIN, async (c) => {
    const b = await c.req.json(), db = c.env.DB, cu = await needLedger(db, b.customer_id), amount = Math.round(+b.amount_paise), date = b.pay_date || nowIST().date;
    if (!(amount > 0)) throw new Error('Enter an amount');
    await db.batch([db.prepare("INSERT INTO payments(from_type,from_id,to_type,to_id,amount_paise,mode,pay_date,note,created_by) VALUES('customer',?,'company',NULL,?,?,?,?,?)").bind(cu.id, amount, b.mode ?? null, date, b.note ?? null, c.get('u').uid),
      db.prepare("INSERT INTO ledger_entries(account_type,account_id,entry_date,cr_paise,source_type,source_id) VALUES('customer',?,?,?,'payment',last_insert_rowid())").bind(cu.id, date, amount), bump(db, 'customer', cu.id, -amount)]);
    return c.json({ ok: true });
  });
  app.post('/api/c/customer-payments/:id/reverse', ADMIN, async (c) => {
    const db = c.env.DB, p = await db.prepare("SELECT * FROM payments WHERE id=? AND from_type='customer'").bind(c.req.param('id')).first();
    if (!p || p.reversed_of) throw new Error('Payment not found'); if (await db.prepare('SELECT 1 x FROM payments WHERE reversed_of=?').bind(p.id).first()) throw new Error('Already reversed');
    const b = await c.req.json().catch(() => ({})), date = nowIST().date;
    await db.batch([db.prepare("INSERT INTO payments(from_type,from_id,to_type,to_id,amount_paise,mode,pay_date,note,reversed_of,created_by) VALUES('customer',?,'company',NULL,?,?,?,?,?,?)").bind(p.from_id, p.amount_paise, p.mode, date, b.reason ?? 'Reversal', p.id, c.get('u').uid),
      db.prepare("INSERT INTO ledger_entries(account_type,account_id,entry_date,dr_paise,source_type,source_id) VALUES('customer',?,?,?,'reversal',last_insert_rowid())").bind(p.from_id, date, p.amount_paise), bump(db, 'customer', p.from_id, p.amount_paise),
      audit(db, c.get('u').uid, 'payment_reverse', 'payment', p.id, { amount_paise: p.amount_paise }, null, b.reason)]);
    return c.json({ ok: true });
  });
}
