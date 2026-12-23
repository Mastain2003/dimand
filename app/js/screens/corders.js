import { put, h, seg, formModal, modal, confirmBox, toast, loading, fail } from '../ui.js';
import { api } from '../api.js';
import { money, istToday, dshort, statusTag, sessTag, sessCls, nosText } from '../lib.js';
import { linesSheet, dispatchDialog } from './shared.js';

// Orders entered by staff for customers without login (institution, DCS, direct retailer, FOC)
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const F = { status: 'open', q: '', focus: false };
const SQ = { open: 'open,part_dispatched', done: 'dispatched,cancelled' };

function pickCustomer(cb) {
  api('/customers').then((all) => {
    const cs = all.filter((c) => c.active), list = h('div'), q = h('input', { type: 'search', placeholder: 'Search customer, city or type' });
    let m;
    const draw = () => { const t = q.value.toLowerCase(), v = cs.filter((c) => !t || `${c.name} ${c.type_label} ${c.city_name || ''}`.toLowerCase().includes(t)).slice(0, 80);
      list.replaceChildren(...(v.length ? v.map((c) => h('div', { class: 'card row', onclick: () => { m.close(); cb(c); } }, h('div', {}, h('b', {}, c.name), h('div', { class: 'mu' }, `${c.type_label} · ${c.city_name || c.route_name || 'no city'}`)))) : [h('p', { class: 'mu' }, 'No customer found.')])); };
    q.oninput = draw; draw();
    m = modal('Choose customer', h('div', {}, q, list), [{ label: 'Cancel', cls: 'ghost', run: (c) => c() }]);
  }).catch((e) => toast(e.message));
}

export async function customerOrders(root, ctx) {
  const gen = ctx.gen; loading(root);
  const q = new URLSearchParams({ status: SQ[F.status] }); if (F.q.trim()) q.set('q', F.q.trim());
  let os, perms; try { [os, perms] = await Promise.all([api('/c/customer-orders?' + q), api('/c/perms')]); } catch (e) { return fail(root, e); }
  if (ctx.gen !== gen) return;
  const reload = () => customerOrders(root, ctx);
  const create = () => pickCustomer((cu) => {
    const t = istToday();
    formModal(`Order for ${cu.name}`, [{ k: 'date', label: 'Date', type: 'select', options: [[addDays(t, -1), 'Yesterday'], [t, 'Today'], [addDays(t, 1), 'Tomorrow']].map(([v, l]) => ({ v, l: `${l} (${dshort(v)})` })) }, { k: 'session', label: 'Session', type: 'select', options: [{ v: '', l: 'Not needed' }, { v: 'AM', l: 'AM' }, { v: 'PM', l: 'PM' }] }], { date: t }, async (o) => {
      const prods = await api(`/c/customers/${cu.id}/products`);
      linesSheet({ title: `New order · ${cu.name}`, intro: `Price list: ${cu.price_list_name || 'none (free issue)'}. Rates can be changed for this order.`, lines: [], prods, noteLabel: 'Note (optional)', saveLabel: 'Create order',
        onSave: async (items, note) => { if (!items.length) throw new Error('Add at least one product'); await api('/c/customer-orders', { method: 'POST', body: { customer_id: cu.id, order_date: o.date, session: o.session || null, items, note } }); toast('Order created'); reload(); } });
    }, 'Next');
  });
  const edit = async (o) => { let prods; try { prods = await api(`/c/customers/${o.customer_id}/products`); } catch (e) { return toast(e.message); }
    linesSheet({ title: `Edit order #${o.id} · ${o.customer_name}`, lines: o.items, prods, noteLabel: 'Note (optional)', saveLabel: 'Save', onSave: async (items, note) => { await api('/c/customer-orders/' + o.id, { method: 'PUT', body: { items, note } }); toast('Order updated'); reload(); } }); };
  const cancel = (o) => confirmBox('Cancel order', `Cancel order #${o.id} for ${o.customer_name}?`, 'Cancel order', async () => { try { await api(`/c/customer-orders/${o.id}/cancel`, { method: 'POST' }); toast('Cancelled'); reload(); } catch (e) { toast(e.message); } }, true);
  const card = (o) => h('div', { class: 'card' + sessCls(o.session) }, h('div', { class: 'row' }, h('b', {}, o.customer_name), statusTag(o.status)),
    h('small', {}, `#${o.id} · ${o.type_label} · ${dshort(o.order_date)}`, o.session ? [' · ', sessTag(o.session)] : ''), h('div', {}, nosText(o.items)),
    h('div', { class: 'row' }, h('b', {}, money(o.total_paise)), h('small', {}, Object.keys(o.dispatched_base).length ? 'Sent: ' + o.items.map((l) => `${+(o.dispatched_base[l.product_id] || 0).toFixed(2)}/${l.qty_base}`).join(', ') : '')),
    h('div', { class: 'wrap' }, ['open', 'part_dispatched'].includes(o.status) && perms.dispatch && h('button', { class: 'btn sm', onclick: () => dispatchDialog({ title: `Dispatch · ${o.customer_name} #${o.id}`, lines: o.items, got: o.dispatched_base, url: `/c/customer-orders/${o.id}/dispatch`, done: reload, party: 'c:' + o.customer_id }) }, 'Dispatch'),
      o.status === 'open' && !o.dispatches.length && perms.approve_orders && h('button', { class: 'btn sm ghost', onclick: () => edit(o) }, 'Edit'), o.status === 'open' && !o.dispatches.length && perms.approve_orders && h('button', { class: 'btn sm ghost', onclick: () => cancel(o) }, 'Cancel')));
  let timer; const search = h('input', { type: 'search', placeholder: 'Search customer or order number', value: F.q, oninput: () => { F.q = search.value; F.focus = true; clearTimeout(timer); timer = setTimeout(reload, 350); } });
  put(root, h('div', { class: 'row' }, h('h2', {}, 'Customer orders'), perms.approve_orders && h('button', { class: 'btn', onclick: create }, '+ New')),
    h('small', {}, 'For institutions, DCS, direct retailers and FOC. They do not log in, so staff enter their orders here.'), seg([['open', 'To dispatch'], ['done', 'Done']], F.status, (k) => { F.status = k; F.focus = false; reload(); }), h('div', { style: 'height:6px' }), search, h('div', { style: 'height:8px' }),
    os.length ? os.map(card) : h('p', { class: 'mu' }, F.q ? 'No order matches your search.' : 'No orders here.'));
  if (F.focus) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
}
