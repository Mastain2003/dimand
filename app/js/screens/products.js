import { put, h, rs, paise, modal, toast, loading, fail } from '../ui.js';
import { photoEl } from '../lib.js';
import { api } from '../api.js';

export async function products(root, ctx) {
  loading(root);
  let ps, groups, lists, types;
  try { [ps, groups, lists, types] = await Promise.all([api('/products'), api('/groups'), api('/price-lists'), api('/customer-types')]); } catch (e) { return fail(root, e); }
  const reload = () => products(root, ctx);
  let q = '';
  const list = h('div');
  const gname = (id) => groups.find((g) => g.id === id)?.name || 'No group';
  const card = (p) => h('div', { class: 'card pcard' }, photoEl(p, true), h('div', {},
    h('div', { class: 'row' }, h('b', {}, p.name), h('span', { class: 'tag ' + (p.active ? '' : 'off') }, p.active ? 'Active' : 'Hidden')),
    h('div', { class: 'mu' }, `${gname(p.group_id)} · base unit: ${p.base_unit}`),
    h('small', {}, p.units.filter((u) => u.factor !== 1).map((u) => `1 ${u.unit_name} = ${u.factor} ${p.base_unit}`).join(' · ') || 'No other units'),
    p.visible_types ? h('div', {}, h('small', {}, 'Only for: ' + p.visible_types.map((c) => types.find((t) => t.code === c)?.label || c).join(', '))) : null, p.count_as ? h('div', {}, h('small', {}, 'Counts as ' + (ps.find((x) => x.id === p.count_as)?.name || '?') + ' in reports')) : null,
    !ctx.ro && h('div', { class: 'wrap' }, h('button', { class: 'btn sm ghost', onclick: () => form(p) }, 'Edit / rates / photo'))));
  const draw = () => list.replaceChildren(...ps.filter((p) => p.name.toLowerCase().includes(q)).map(card), ...(ps.length ? [] : [h('p', { class: 'mu' }, 'No products yet.')]));

  const link = async () => { try { const r = await api('/admin/link-plain-map', { method: 'POST' }); modal('Plain → Map', h('div', {}, h('p', {}, `${r.linked.length} product(s) linked.`), r.linked.map((x) => h('div', {}, `${x.from} → ${x.to}`)), r.unmatched.length ? h('div', {}, h('h3', {}, 'No Map version found'), r.unmatched.map((n) => h('div', { class: 'mu' }, n))) : null), [{ label: 'Done', run: (c) => { c(); reload(); } }]); } catch (e) { toast(e.message); } };
  async function form(p) {
    let rates;
    try { rates = p ? await api(`/products/${p.id}/rates`) : lists.filter((l) => l.active).map((l) => ({ price_list_id: l.id, name: l.name, type: l.type, rate_paise: null })); } catch (e) { return toast(e.message); }
    const f = { name: h('input', { value: p?.name || '' }), base: h('input', { value: p?.base_unit || '', placeholder: 'nos' }),
      group: h('select', {}, h('option', { value: '' }, '— none —'), groups.map((g) => h('option', { value: g.id }, g.name))), active: h('input', { type: 'checkbox' }) };
    f.group.value = p?.group_id ?? ''; f.active.checked = p ? !!p.active : false;
    const alts = [0, 1, 2].map((i) => { const u = p?.units.filter((x) => x.factor !== 1)[i]; return { n: h('input', { value: u?.unit_name || '', placeholder: 'crate, box, jar' }), f: h('input', { type: 'number', step: 'any', value: u?.factor || '', placeholder: 'base units' }) }; });
    const rin = rates.map((r) => ({ r, el: h('input', { type: 'number', step: 'any', inputmode: 'decimal', value: rs(r.rate_paise), placeholder: 'missing' }) }));
    const err = h('div', { class: 'err' });
    let pending = null;   // photo chosen for a product that is not saved yet
    const cur = p || {}, photoBox = h('div', { class: 'pcard', style: 'margin-bottom:8px' });
    const file = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: async (e) => {
      const f0 = e.target.files[0]; e.target.value = ''; if (!f0) return;
      try { const url = await shrinkImage(f0); if (p) { await api(`/products/${p.id}/photo`, { method: 'PUT', body: { data_url: url } }); cur.photo_v = String(Date.now()); toast('Photo saved'); } else pending = url; showPhoto(); } catch (x) { toast(x.message); }
    } });
    const showPhoto = () => photoBox.replaceChildren(pending ? h('img', { class: 'pimg big', src: pending }) : photoEl(cur.photo_v ? cur : { photo_v: null }, true), h('div', {}, h('div', { class: 'wrap', style: 'margin-top:0' },
      h('button', { type: 'button', class: 'btn sm ghost', onclick: () => file.click() }, cur.photo_v || pending ? 'Change photo' : 'Add photo'),
      (cur.photo_v || pending) && h('button', { type: 'button', class: 'btn sm ghost', onclick: async () => { try { if (p && cur.photo_v) { await api(`/products/${p.id}/photo`, { method: 'DELETE' }); cur.photo_v = null; } pending = null; showPhoto(); } catch (x) { toast(x.message); } } }, 'Remove')),
      h('small', {}, 'Take or choose a picture. It is made small automatically.')), file);
    if (p) cur.id = p.id; showPhoto();
    const vis = types.map((t) => { const c = h('input', { type: 'checkbox' }); c.checked = !p || !p.visible_types || p.visible_types.includes(t.code); return { t, c }; });
    const countSel = h('select', {}, h('option', { value: '' }, '— none —'), ps.filter((x) => !p || x.id !== p.id).map((x) => h('option', { value: x.id }, x.name))); countSel.value = p?.count_as ?? '';
    const body = h('div', {}, photoBox,
      h('label', {}, h('span', {}, 'Product name'), f.name), h('label', {}, h('span', {}, 'Group'), f.group),
      h('label', {}, h('span', {}, 'Base unit (rates are per base unit). Use nos for packed goods'), f.base, p && h('small', {}, 'Do not change the base unit once orders exist.')),
      h('h3', {}, 'Other units (1 unit = how many base units)'), ...alts.map((a) => h('div', { class: 'alt', style: 'margin-bottom:6px' }, a.n, a.f)),
      h('h3', {}, 'Rates per base unit (₹)'), rin.length ? h('div', { class: 'rates' }, rin.map(({ r, el }) => [h('span', {}, `${r.name} `, h('small', {}, r.type)), el])) : h('p', { class: 'mu' }, 'Create price lists first (Price lists tab).'),
      h('label', { class: 'chk' }, f.active, h('span', {}, 'Active (visible for ordering). Fill every rate first.')),
      h('h3', {}, 'Who can see and order it'), h('div', {}, vis.map(({ t, c }) => h('label', { class: 'chk' }, c, h('span', {}, t.label)))), h('small', {}, 'Untick a type to hide this product from it. All ticked = everybody.'),
      h('h3', {}, 'Count as (reports only)'), h('label', {}, countSel), h('small', {}, 'Choose another product to be added to it in comparisons, for example Plain Peda counts as Map Peda. Ordering is not affected.'), err);
    modal(p ? 'Edit product' : 'Add product', body, [{ label: 'Cancel', cls: 'ghost', run: (c) => c() }, { label: 'Save', run: async (close) => {
      try {
        const base = f.base.value.trim();
        if (!f.name.value.trim() || !base) throw new Error('Name and base unit are required');
        const units = alts.filter((a) => a.n.value.trim() && +a.f.value > 0).map((a) => ({ unit_name: a.n.value.trim(), factor: +a.f.value }));
        const changed = rin.filter(({ r, el }) => paise(el.value) !== null && paise(el.value) !== r.rate_paise).map(({ r, el }) => ({ price_list_id: r.price_list_id, rate_paise: paise(el.value) }));
        const b = { name: f.name.value.trim(), group_id: f.group.value ? +f.group.value : null, base_unit: base, gst_rate: p?.gst_rate || 0, active: f.active.checked, units, rates: changed, visible_types: vis.filter((x) => x.c.checked).map((x) => x.t.code), count_as: countSel.value ? +countSel.value : null };
        const saved = await api(p ? '/products/' + p.id : '/products', { method: p ? 'PUT' : 'POST', body: b });
        if (!p && pending) await api(`/products/${saved.id}/photo`, { method: 'PUT', body: { data_url: pending } });
        toast('Saved'); close(); reload();
      } catch (e) { err.textContent = e.message; }
    } }]);
  }
  draw();
  put(root, h('div', { class: 'row' }, h('h2', {}, `Products (${ps.length})`), !ctx.ro && h('button', { class: 'btn', onclick: () => form(null) }, '+ Add')),
    !ctx.ro && h('div', { class: 'wrap', style: 'margin:0 0 8px' }, h('button', { class: 'btn sm ghost', onclick: link }, 'Link Plain → Map'), h('small', {}, 'Plain items count as their Map version in reports')),
    h('input', { placeholder: 'Search products', oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } }), h('div', { style: 'height:10px' }), list);
}

// Resize a picked photo to at most 320 px and compress it (JPEG), small enough to store cheaply (about 20-60 KB).
function shrinkImage(file, maxSide = 320) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      let q = 0.8, out = c.toDataURL('image/jpeg', q); while (out.length > 120000 && q > 0.35) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      res(out);
    };
    img.onerror = () => rej(new Error('Could not read that picture')); img.src = url;
  });
}
