import { put, h, formModal, seg, toast, loading, fail } from '../ui.js';
import { api } from '../api.js';
import { money, balText } from '../lib.js';

// Customers without login: Institution, DCS, Direct Retailer, FOC. Distributors have their own tab.
let typeF = '', search = '';
export async function customers(root, ctx) {
  loading(root);
  let cs, types, cities, routes, pls;
  try { [cs, types, cities, routes, pls] = await Promise.all([api('/customers'), api('/customer-types'), api('/cities'), api('/routes'), api('/price-lists')]); } catch (e) { return fail(root, e); }
  const reload = () => customers(root, ctx), list = h('div'), shown = types.filter((t) => !t.has_login);
  const counts = (code) => cs.filter((c) => !code || c.type === code).length;
  const draw = () => {
    const q = search.trim().toLowerCase(), v = cs.filter((c) => (!typeF || c.type === typeF) && (!q || `${c.name} ${c.city_name || ''} ${c.route_name || ''} ${c.mobile || ''}`.toLowerCase().includes(q)));
    list.replaceChildren(...(v.length ? v.slice(0, 200).map(card) : [h('p', { class: 'mu' }, cs.length ? 'No customer matches.' : 'No customers yet. Import the Customers sheet (Settings > Import from Excel) or add one with + Add.')]), ...(v.length > 200 ? [h('small', {}, `Showing the first 200 of ${v.length}. Use the search to narrow down.`)] : []));
  };
  const fields = (isNew) => [
    ...(isNew ? [{ k: 'name', label: 'Name' }, { k: 'type', label: 'Type', type: 'select', options: shown.map((t) => ({ v: t.code, l: t.label })) }] : [{ k: 'name', label: 'Name' }]),
    { k: 'city_id', label: 'City (decides the route)', type: 'select', options: [{ v: '', l: '— no city —' }, ...cities.map((c) => ({ v: c.id, l: `${c.name} · ${c.route_name}` }))] },
    { k: 'route_id', label: 'Route if there is no city', type: 'select', options: [{ v: '', l: '— none —' }, ...routes.filter((r) => r.open_route).map((r) => ({ v: r.id, l: r.name }))] },
    { k: 'price_list_id', label: 'Price list', type: 'select', options: [{ v: '', l: '— none —' }, ...pls.filter((p) => p.active).map((p) => ({ v: p.id, l: p.name }))] },
    { k: 'mobile', label: 'Mobile (optional)', type: 'tel' }, { k: 'gstin', label: 'GSTIN (optional)' }, { k: 'address', label: 'Address (optional)' }, ...(isNew ? [] : [{ k: 'active', label: 'Active', type: 'checkbox' }])];
  const body = (o) => ({ name: o.name, type: o.type, city_id: o.city_id ? +o.city_id : null, route_id: o.route_id ? +o.route_id : null, price_list_id: o.price_list_id ? +o.price_list_id : null, mobile: o.mobile || null, gstin: o.gstin || null, address: o.address || null, ...(o.active === undefined ? {} : { active: o.active }) });
  const add = () => formModal('Add customer', fields(true), { type: shown[0]?.code }, async (o) => { if (!o.name) throw new Error('Name is required'); await api('/customers', { method: 'POST', body: body(o) }); toast('Saved'); reload(); });
  const edit = (c) => formModal('Edit customer', fields(false), { ...c, city_id: c.city_id ?? '', route_id: c.city_id ? '' : c.route_id ?? '', price_list_id: c.price_list_id ?? '', active: !!c.active }, async (o) => { await api('/customers/' + c.id, { method: 'PUT', body: body(o) }); toast('Saved'); reload(); });
  const card = (c) => h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', {}, c.name), h('span', { class: 'tag' + (c.in_sales ? '' : ' off') }, c.type_label)),
    h('div', { class: 'mu' }, `${c.city_name || 'no city'} · ${c.route_name || 'no route'}${c.open_route ? ' (open route)' : ''}`), h('small', {}, `Price list: ${c.price_list_name || 'not set'}${c.mobile ? ' · ' + c.mobile : ''}${c.active ? '' : ' · inactive'}`),
    c.has_ledger ? h('div', { class: 'row', style: 'margin-top:4px' }, h('small', {}, 'Balance'), h('b', {}, balText(c.balance_paise))) : null, !ctx.ro && h('div', { class: 'wrap' }, h('button', { class: 'btn sm ghost', onclick: () => edit(c) }, 'Edit')));
  const rules = !ctx.ro && h('details', { class: 'card' }, h('summary', {}, h('b', {}, 'Rules for each type')), h('small', {}, 'Choose what each type keeps. FOC (free issue) is left out of sales reports unless you include it.'),
    shown.map((t) => { const bal = h('input', { type: 'checkbox' }), sal = h('input', { type: 'checkbox' }); bal.checked = !!t.has_ledger; sal.checked = !!t.in_sales;
      const save = async () => { try { await api('/customer-types/' + t.code, { method: 'PUT', body: { has_ledger: bal.checked, in_sales: sal.checked } }); toast('Saved'); } catch (e) { toast(e.message); } };
      bal.onchange = save; sal.onchange = save;
      return h('div', { style: 'padding:8px 0;border-top:1px solid var(--ln);margin-top:8px' }, h('b', {}, t.label), h('label', { class: 'chk' }, bal, h('span', {}, 'Keeps balance and payments')), h('label', { class: 'chk' }, sal, h('span', {}, 'Counts in sales reports'))); }));
  put(root, h('div', { class: 'row' }, h('h2', {}, `Customers (${cs.length})`), !ctx.ro && h('button', { class: 'btn', onclick: add }, '+ Add')),
    seg([['', `All ${counts('')}`], ...shown.map((t) => [t.code, `${t.label.replace(' (free issue)', '')} ${counts(t.code)}`])], typeF, (k) => { typeF = k; reload(); }),
    h('input', { type: 'search', placeholder: 'Search name, city, route or mobile', value: search, oninput: (e) => { search = e.target.value; draw(); } }), h('div', { style: 'height:8px' }), rules, list);
  draw();
}
