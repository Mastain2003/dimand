import { put, h, seg, formModal, pickMany, modal, toast, loading, fail, setDock } from '../ui.js';
import { api } from '../api.js';
import { istToday, fmtMeasure, pctText } from '../lib.js';
import { hbars, lineChart, pieChart } from '../charts.js';

const pad = (n) => String(n).padStart(2, '0');
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dlabel = (d) => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(2, 4)}`;
const PRESETS = [['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['mtd', 'This month'], ['lastmonth', 'Last month'], ['ytd', 'This year'], ['lastyear', 'Last year'], ['custom', 'Custom dates']];
const GROUPS = [['none', 'Total only'], ['product', 'Product'], ['group', 'Product group'], ['party', 'Customer / distributor'], ['type', 'Customer type'], ['city', 'City'], ['route', 'Route'], ['day', 'Day by day'], ['month', 'Month by month'], ['year', 'Year by year'], ['session', 'AM / PM']];
const COMPARE = [['none', 'No comparison'], ['ly', 'Same dates last year'], ['lm', 'Same days last month'], ['prev', 'The period just before'], ['custom', 'Other dates']];

export function periodOf(preset, from, to) {
  const t = istToday(), y = addDays(t, -1), [Y, M] = t.split('-').map(Number), ms = `${Y}-${pad(M)}-01`;
  if (preset === 'yesterday') return { from: y, to: y };
  if (preset === '7d') return { from: addDays(y, -6), to: y };
  if (preset === '30d') return { from: addDays(y, -29), to: y };
  if (preset === 'mtd') { if (t === ms) { const pm = M === 1 ? [Y - 1, 12] : [Y, M - 1]; return { from: `${pm[0]}-${pad(pm[1])}-01`, to: `${pm[0]}-${pad(pm[1])}-${pad(daysIn(pm[0], pm[1]))}` }; } return { from: ms, to: y }; }   // on the 1st, "this month" shows the month just finished
  if (preset === 'lastmonth') { const pm = M === 1 ? [Y - 1, 12] : [Y, M - 1]; return { from: `${pm[0]}-${pad(pm[1])}-01`, to: `${pm[0]}-${pad(pm[1])}-${pad(daysIn(pm[0], pm[1]))}` }; }
  if (preset === 'ytd') return { from: `${Y}-01-01`, to: t === `${Y}-01-01` ? t : y };
  if (preset === 'lastyear') return { from: `${Y - 1}-01-01`, to: `${Y - 1}-12-31` };
  return { from: from || y, to: to || y };
}
const DEF = () => ({ level: 'company', measure: 'amount', preset: 'mtd', from: '', to: '', compare: 'ly', cfrom: '', cto: '', per_day: false, group_by: 'product', session: '', filters: { types: [], parties: [], party_sets: [], city_ids: [], city_sets: [], route_ids: [], group_ids: [], product_ids: [], product_sets: [] }, include_foc: false, chart: 'bar' });
let S = DEF(), res = null, L = null;

export async function builder(root, ctx) {
  const gen = ctx.gen; loading(root);
  try {
    if (!L) { const [ds, cs, ci, ro, gr, pr, ty] = await Promise.all([api('/distributors'), api('/customers'), api('/cities'), api('/routes'), api('/groups'), api('/products'), api('/customer-types')]); L = { ds, cs, ci, ro, gr, pr, ty }; }
    L.sets = await api('/c/report-sets'); L.saved = await api('/c/saved-reports');
  } catch (e) { return fail(root, e); }
  if (ctx.gen !== gen) return;
  const redraw = () => builder(root, ctx);
  const opt = {
    parties: [...L.ds.map((d) => ({ v: 'd:' + d.id, l: `${d.name} (Distributor)` })), ...L.cs.map((c) => ({ v: 'c:' + c.id, l: `${c.name} (${c.type_label})` }))],
    types: L.ty.map((t) => ({ v: t.code, l: t.label })), city_ids: L.ci.map((c) => ({ v: c.id, l: c.name })), route_ids: L.ro.map((r) => ({ v: r.id, l: r.name })), group_ids: L.gr.map((g) => ({ v: g.id, l: g.name })),
    product_ids: L.pr.filter((p) => !p.count_as).map((p) => ({ v: p.id, l: p.name + (p.active ? '' : ' (inactive)') })),
  };
  const setOpt = (kind) => L.sets.filter((s) => s.kind === kind).map((s) => ({ v: s.id, l: `${s.name} (${s.items.length})` }));
  const frow = (label, key, setKey, kind) => {
    const n = S.filters[key].length, ns = setKey ? S.filters[setKey].length : 0;
    return h('div', { class: 'row', style: 'padding:6px 0;border-top:1px solid var(--ln)' }, h('span', {}, label), h('span', {},
      h('button', { class: 'btn sm ghost', onclick: () => pickMany(label, opt[key], S.filters[key], (v) => { S.filters[key] = v; redraw(); }) }, n ? `${n} chosen` : 'All'),
      setKey && h('button', { class: 'btn sm ghost', style: 'margin-left:6px', onclick: () => (setOpt(kind).length ? pickMany(label + ': saved sets', setOpt(kind), S.filters[setKey], (v) => { S.filters[setKey] = v.map(Number); redraw(); }) : toast('No saved sets yet. Choose items, then "Save as set".')) }, ns ? `${ns} set(s)` : 'Sets'),
      kind && n > 0 && h('button', { class: 'x', onclick: () => formModal('Save as set', [{ k: 'name', label: `Name for these ${n} ${label.toLowerCase()}` }], {}, async (o) => { if (!o.name) throw new Error('Give it a name'); await api('/c/report-sets', { method: 'POST', body: { kind, name: o.name, items: S.filters[key] } }); toast('Set saved'); redraw(); }) }, 'Save as set')));
  };
  const spec = () => { const p = periodOf(S.preset, S.from, S.to), f = {}; for (const [k, v] of Object.entries(S.filters)) if (v.length) f[k] = v; if (S.session) f.session = S.session; return { level: S.level, measure: S.measure, from: p.from, to: p.to, compare: { mode: S.compare, from: S.cfrom, to: S.cto }, per_day: S.per_day, group_by: S.group_by, filters: f, include_foc: S.include_foc }; };
  const run = async () => { try { res = await api('/c/reports/pivot', { method: 'POST', body: spec() }); redraw(); } catch (e) { toast(e.message); } };
  const sel = (label, items, cur, on) => h('label', {}, h('span', {}, label), (() => { const e = h('select', { onchange: () => on(e.value) }, items.map(([v, l]) => h('option', { value: v }, l))); e.value = cur; return e; })());
  const p = periodOf(S.preset, S.from, S.to);
  const form = h('div', { class: 'card' },
    seg([['amount', '₹ Amount'], ['qty', 'Nos'], ['litre', 'Litre'], ['kg', 'Kg']], S.measure, (k) => { S.measure = k; redraw(); }),
    seg([['company', 'Company sales'], ['distributor', 'Distributor sales']], S.level, (k) => { S.level = k; redraw(); }),
    sel('Period', PRESETS, S.preset, (v) => { S.preset = v; redraw(); }),
    S.preset === 'custom' ? h('div', { class: 'filters' }, h('label', {}, h('span', {}, 'From'), h('input', { type: 'date', value: S.from || p.from, onchange: (e) => { S.from = e.target.value; } })), h('label', {}, h('span', {}, 'To'), h('input', { type: 'date', value: S.to || p.to, onchange: (e) => { S.to = e.target.value; } }))) : h('small', {}, `${dlabel(p.from)} – ${dlabel(p.to)}`),
    sel('Compare with', COMPARE, S.compare, (v) => { S.compare = v; redraw(); }),
    S.compare === 'custom' ? h('div', { class: 'filters' }, h('label', {}, h('span', {}, 'From'), h('input', { type: 'date', value: S.cfrom, onchange: (e) => { S.cfrom = e.target.value; } })), h('label', {}, h('span', {}, 'To'), h('input', { type: 'date', value: S.cto, onchange: (e) => { S.cto = e.target.value; } }))) : null,
    h('label', { class: 'chk' }, (() => { const c = h('input', { type: 'checkbox' }); c.checked = S.per_day; c.onchange = () => { S.per_day = c.checked; }; return c; })(), h('span', {}, 'Show the average per calendar day')),
    sel('Group by', GROUPS, S.group_by, (v) => { S.group_by = v; if (v === 'day' || v === 'month' || v === 'year') S.chart = 'line'; redraw(); }),
    h('h3', {}, 'Filters'), frow('Customers', 'parties', 'party_sets', 'customer'), frow('Customer types', 'types'), frow('Cities', 'city_ids', 'city_sets', 'city'), frow('Routes', 'route_ids'), frow('Product groups', 'group_ids'), frow('Products', 'product_ids', 'product_sets', 'product'),
    h('div', { style: 'margin-top:8px' }, seg([['', 'AM + PM'], ['AM', 'AM'], ['PM', 'PM']], S.session, (k) => { S.session = k; redraw(); })),
    h('label', { class: 'chk' }, (() => { const c = h('input', { type: 'checkbox' }); c.checked = S.include_foc; c.onchange = () => { S.include_foc = c.checked; }; return c; })(), h('span', {}, 'Include FOC (free issue) in the numbers')),
    h('small', {}, 'Quantities come from sales in nos. Litre and Kg use the Litre/Kg units of each product, so products without them are left out of those two. Old data has no AM/PM.'));
  const tools = h('div', { class: 'wrap', style: 'margin:0 0 10px' }, h('button', { class: 'btn sm ghost', onclick: () => formModal('Save this report', [{ k: 'name', label: 'Name' }], {}, async (o) => { if (!o.name) throw new Error('Give it a name'); await api('/c/saved-reports', { method: 'POST', body: { name: o.name, spec: S } }); toast('Saved'); redraw(); }) }, 'Save report'),
    h('button', { class: 'btn sm ghost', onclick: () => (L.saved.length ? savedPicker() : toast('No saved reports yet')) }, `Saved reports (${L.saved.length})`), h('button', { class: 'btn sm ghost', onclick: () => { S = DEF(); res = null; redraw(); } }, 'Reset'));
  const savedPicker = () => { const m = modal('Saved reports', h('div', {}, L.saved.map((r) => h('div', { class: 'card row' }, h('b', {}, r.name), h('span', {}, h('button', { class: 'btn sm', onclick: () => { S = { ...DEF(), ...r.spec, filters: { ...DEF().filters, ...(r.spec.filters || {}) } }; res = null; m.close(); redraw(); } }, 'Open'), h('button', { class: 'x', onclick: async () => { await api('/c/saved-reports/' + r.id, { method: 'DELETE' }); m.close(); redraw(); } }, 'Delete'))))), [{ label: 'Close', cls: 'ghost', run: (c) => c() }]); };
  put(root, form, tools, res ? results(res, S, redraw) : h('p', { class: 'mu' }, 'Choose what you want to see and press Run report.'));
  setDock(h('div', { class: 'card bar row' }, h('small', {}, 'Report builder'), h('button', { class: 'btn', onclick: run }, 'Run report')));
}

function results(r, S, redraw) {
  const fm = (v) => fmtMeasure(r.measure, v), time = ['day', 'month', 'year'].includes(r.group_by), cmp = !!r.periods.b;
  const chart = time && S.chart === 'bar' ? 'line' : S.chart, rows = r.rows;
  const per = (p) => `${dlabel(p.from)} – ${dlabel(p.to)} (${p.days} days)`;
  const head = h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', {}, `${{ amount: 'Sales amount', qty: 'Sales in nos', litre: 'Litres', kg: 'Kg' }[r.measure]}${r.per_day ? ' per day' : ''}`), h('b', { style: 'font-size:20px' }, fm(r.totals.v))),
    h('small', {}, per(r.periods.a)), cmp ? h('div', { class: 'row', style: 'margin-top:4px' }, h('small', {}, `Compared with ${per(r.periods.b)}: ${fm(r.totals.v2)}`), h('b', { class: r.totals.v >= r.totals.v2 ? 'up' : 'dn' }, r.totals.v2 > 0 ? pctText(((r.totals.v - r.totals.v2) / r.totals.v2) * 100) : '')) : null);
  const kinds = [['bar', 'Bars'], ['pie', 'Pie'], ...(time ? [['line', 'Line']] : []), ['table', 'Table']];
  const body = !rows.length ? h('p', { class: 'mu' }, 'No sales match these choices.') : chart === 'pie' ? pieChart(rows.map((x) => ({ label: x.label, v: x.v })), fm) : chart === 'line' && time ? h('div', {}, lineChart(rows.map((x) => (r.group_by === 'day' ? dlabel(x.label) : x.label)), rows.map((x) => x.v), cmp ? rows.map((x) => x.v2 || 0) : null, (v, short) => (r.measure === 'amount' ? (short ? '₹' + Math.round(v / 100) : fm(v)) : `${Math.round(v)}`)), cmp ? h('div', { class: 'legend' }, h('span', {}, h('i'), 'This period'), h('span', {}, h('i', { class: 'p' }), 'Comparison')) : null)
    : chart === 'table' ? h('div', { style: 'overflow-x:auto' }, h('table', {}, h('tr', {}, h('th', { class: 'l' }, ''), h('th', {}, 'Value'), ...(cmp ? [h('th', {}, 'Compared'), h('th', {}, 'Change')] : [])), rows.map((x) => h('tr', {}, h('td', { class: 'l' }, x.label), h('td', {}, fm(x.v)), ...(cmp ? [h('td', {}, fm(x.v2)), h('td', { class: x.pct == null ? '' : x.pct >= 0 ? 'up' : 'dn' }, pctText(x.pct))] : [])))))
    : hbars(rows.slice(0, 20).map((x) => ({ label: x.label, v: Math.max(0, x.v), ghost: cmp ? x.v2 : null, note: cmp && x.pct != null ? ' ' + pctText(x.pct) : '' })), fm);
  return h('div', {}, head, h('div', { class: 'card' }, seg(kinds, chart, (k) => { S.chart = k; redraw(); }), body, cmp && chart === 'bar' ? h('div', { class: 'legend' }, h('span', {}, h('i'), 'This period'), h('span', {}, h('i', { style: 'background:var(--er);width:2px;height:10px' }), 'Comparison')) : null, rows.length >= 300 ? h('small', {}, 'Showing the first 300 rows.') : null));
}
