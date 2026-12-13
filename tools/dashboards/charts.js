// Gráficas en SVG/HTML sin librerías: líneas con cruz y tooltip, columnas,
// barras horizontales y tabla de datos. Todo texto que viene de Shopify se
// inserta con textContent (nunca innerHTML).
//
// Pautas: líneas de 2 px, barras de 24 px como máximo con esquina redondeada
// de 4 px en el extremo, rejilla de 1 px recesiva, leyenda con 2+ series,
// tooltip en todas, tabla de datos siempre disponible.

const SVG = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent = null) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.append(n);
  return n;
}

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// Escala "bonita": 0 … max en 3-5 marcas redondas.
function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

// ---------- Tooltip compartido
let tip = null;
function tooltip() {
  if (!tip) {
    tip = h('div', 'viz-tip');
    tip.setAttribute('role', 'status');
    document.body.append(tip);
  }
  return tip;
}
// rows: [{ color, value, name }] · title: texto superior
function showTip(x, y, title, rows) {
  const t = tooltip();
  t.replaceChildren();
  if (title) t.append(h('div', 'viz-tip-titulo', title));
  for (const r of rows) {
    const row = h('div', 'viz-tip-fila');
    if (r.color) {
      const k = h('span', 'viz-tip-clave');
      k.style.background = r.color;
      row.append(k);
    }
    row.append(h('strong', '', r.value));
    if (r.name) row.append(h('span', 'viz-tip-nombre', r.name));
    t.append(row);
  }
  t.hidden = false;
  const pad = 12;
  const w = t.offsetWidth;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, x + pad));
  t.style.left = `${left}px`;
  t.style.top = `${Math.max(8, y - t.offsetHeight - pad)}px`;
}
export function hideTip() {
  if (tip) tip.hidden = true;
}
window.addEventListener('scroll', hideTip, { passive: true });

// ---------- Leyenda
function legend(series, kind) {
  const l = h('div', 'viz-leyenda');
  for (const s of series) {
    const item = h('span', 'viz-leyenda-item');
    const key = h('span', kind === 'line' ? 'viz-clave-linea' : 'viz-clave-caja');
    key.style.background = s.color;
    item.append(key, document.createTextNode(s.name));
    l.append(item);
  }
  return l;
}

// ---------- Tabla de datos (siempre disponible)
export function dataTable(headers, rows) {
  const d = h('details', 'viz-datos');
  d.append(h('summary', '', 'Ver datos'));
  const wrap = h('div', 'viz-tabla-wrap');
  const t = h('table', 'viz-tabla');
  const tr = h('tr');
  headers.forEach((x, i) => tr.append(h('th', i ? 'num' : '', x)));
  t.append(h('thead'));
  t.tHead.append(tr);
  const tb = h('tbody');
  for (const r of rows) {
    const row = h('tr');
    r.forEach((x, i) => row.append(h('td', i ? 'num' : '', x)));
    tb.append(row);
  }
  t.append(tb);
  wrap.append(t);
  d.append(wrap);
  return d;
}

// ---------- Líneas en el tiempo
// opts: { labels: [texto corto], fullLabels: [texto largo], series: [{ name, color, values }], format, axisFormat }
export function lineChart(container, opts) {
  container.replaceChildren();
  const { labels, series, format, axisFormat = format } = opts;
  const fullLabels = opts.fullLabels ?? labels;
  const W = Math.max(280, container.clientWidth);
  const H = 210;
  const m = { t: 12, r: 12, b: 26, l: 48 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const n = labels.length;
  const x = (i) => m.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v) => m.t + ih - (v / top) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'viz-svg', role: 'img' });
  svg.setAttribute('aria-label', opts.ariaLabel ?? 'Gráfica');
  for (const t of ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t === 0 ? 'viz-base' : 'viz-rejilla' }, svg);
    const tx = el('text', { x: m.l - 6, y: y(t) + 4, class: 'viz-eje', 'text-anchor': 'end' }, svg);
    tx.textContent = axisFormat(t);
  }
  // Etiquetas del eje X: primera, última y alguna intermedia que quepa.
  const maxLabels = Math.max(2, Math.floor(iw / 64));
  const every = Math.max(1, Math.ceil(n / maxLabels));
  labels.forEach((lab, i) => {
    if (i % every && i !== n - 1) return;
    if (i !== n - 1 && n - 1 - i < every * 0.6) return; // evita pisar la última
    const tx = el('text', { x: x(i), y: H - 6, class: 'viz-eje', 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, svg);
    tx.textContent = lab;
  });

  for (const s of series) {
    const pts = s.values.map((v, i) => `${x(i)},${y(v)}`);
    if (series.length === 1 && n > 1) {
      el('path', { d: `M${x(0)},${y(0)} L${pts.join(' L')} L${x(n - 1)},${y(0)} Z`, fill: s.color, 'fill-opacity': 0.1 }, svg);
    }
    if (n === 1) el('circle', { cx: x(0), cy: y(s.values[0]), r: 4, fill: s.color }, svg);
    else el('path', { d: `M${pts.join(' L')}`, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
  }

  // Cruz + tooltip
  const cross = el('line', { y1: m.t, y2: m.t + ih, class: 'viz-cruz', visibility: 'hidden' }, svg);
  const dots = series.map((s) => el('circle', { r: 4, fill: s.color, stroke: '#fff', 'stroke-width': 2, visibility: 'hidden' }, svg));
  const hit = el('rect', { x: m.l, y: 0, width: iw, height: H, fill: 'transparent', tabindex: 0 }, svg);
  let current = n - 1;
  const at = (i, clientX, clientY) => {
    current = i;
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    series.forEach((s, k) => {
      dots[k].setAttribute('cx', x(i));
      dots[k].setAttribute('cy', y(s.values[i]));
      dots[k].setAttribute('visibility', 'visible');
    });
    showTip(clientX, clientY, fullLabels[i], series.map((s) => ({ color: s.color, value: format(s.values[i]), name: series.length > 1 ? s.name : '' })));
  };
  const leave = () => {
    cross.setAttribute('visibility', 'hidden');
    dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
    hideTip();
  };
  hit.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = n <= 1 ? 0 : Math.round(((px - m.l) / iw) * (n - 1));
    at(Math.max(0, Math.min(n - 1, i)), e.clientX, e.clientY);
  });
  hit.addEventListener('pointerleave', leave);
  hit.addEventListener('blur', leave);
  hit.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = Math.max(0, Math.min(n - 1, current + (e.key === 'ArrowRight' ? 1 : -1)));
    const r = svg.getBoundingClientRect();
    at(i, r.left + (x(i) / W) * r.width, r.top + 20);
  });

  container.append(svg);
  if (series.length > 1) container.append(legend(series, 'line'));
}

// ---------- Columnas (una serie)
// opts: { labels, fullLabels, values, color, format, axisFormat }
export function columnChart(container, opts) {
  container.replaceChildren();
  const { labels, values, color, format, axisFormat = format } = opts;
  const fullLabels = opts.fullLabels ?? labels;
  const W = Math.max(280, container.clientWidth);
  const H = 190;
  const m = { t: 22, r: 8, b: 24, l: 44 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const n = values.length;
  const ticks = niceTicks(Math.max(0, ...values));
  const top = ticks[ticks.length - 1];
  const band = iw / n;
  const bw = Math.min(24, band * 0.7);
  const y = (v) => m.t + ih - (v / top) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'viz-svg', role: 'img' });
  svg.setAttribute('aria-label', opts.ariaLabel ?? 'Gráfica de columnas');
  for (const t of ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t === 0 ? 'viz-base' : 'viz-rejilla' }, svg);
    const tx = el('text', { x: m.l - 6, y: y(t) + 4, class: 'viz-eje', 'text-anchor': 'end' }, svg);
    tx.textContent = axisFormat(t);
  }
  const maxIdx = values.indexOf(Math.max(...values));
  const longest = Math.max(1, ...labels.map((l) => String(l).length));
  const labelEvery = Math.max(1, Math.ceil((longest * 7 + 6) / band));
  values.forEach((v, i) => {
    const cx = m.l + band * i + band / 2;
    const x0 = cx - bw / 2;
    const y0 = y(v);
    const hgt = m.t + ih - y0;
    if (hgt > 0) {
      const r = Math.min(4, hgt, bw / 2);
      el('path', {
        d: `M${x0},${m.t + ih} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${m.t + ih} Z`,
        fill: color,
        class: 'viz-barra',
      }, svg);
    }
    if (i % labelEvery === 0) {
      const lab = el('text', { x: cx, y: H - 6, class: 'viz-eje', 'text-anchor': 'middle' }, svg);
      lab.textContent = labels[i];
    }
    if (i === maxIdx && v > 0) {
      const val = el('text', { x: cx, y: y0 - 6, class: 'viz-valor', 'text-anchor': 'middle' }, svg);
      val.textContent = format(v);
    }
    const hit = el('rect', { x: m.l + band * i, y: m.t, width: band, height: ih, fill: 'transparent', tabindex: 0 }, svg);
    const show = (cx2, cy2) => showTip(cx2, cy2, fullLabels[i], [{ color, value: format(v) }]);
    hit.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
    hit.addEventListener('pointerleave', hideTip);
    hit.addEventListener('focus', () => { const r = hit.getBoundingClientRect(); show(r.left + r.width / 2, r.top); });
    hit.addEventListener('blur', hideTip);
  });
  container.append(svg);
}

// ---------- Barras horizontales (ranking)
// items: [{ name, value, detail }] · format(value) · color
export function barList(container, { items, color, format }) {
  container.replaceChildren();
  const max = Math.max(0, ...items.map((i) => i.value));
  const list = h('ol', 'viz-barras');
  for (const it of items) {
    const li = h('li', 'viz-barras-fila');
    li.tabIndex = 0;
    const name = h('span', 'viz-barras-nombre', it.name);
    if (it.badge) name.append(' ', h('span', `viz-insignia ${it.badge.tipo ?? ''}`, it.badge.text));
    const track = h('span', 'viz-barras-pista');
    const bar = h('span', 'viz-barras-barra');
    bar.style.width = `${max > 0 ? Math.max(1.5, (it.value / max) * 100) : 0}%`;
    bar.style.background = color;
    const val = h('span', 'viz-barras-valor', format(it.value));
    track.append(bar, val);
    li.append(name, track);
    const show = (x, y) => showTip(x, y, it.name, [{ color, value: format(it.value) }, ...(it.detail ? [{ value: it.detail }] : [])]);
    li.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
    li.addEventListener('pointerleave', hideTip);
    li.addEventListener('focus', () => { const r = li.getBoundingClientRect(); show(r.left + 40, r.top); });
    li.addEventListener('blur', hideTip);
    list.append(li);
  }
  container.append(list);
}

// Tinta legible sobre un color de relleno (oscura o blanca).
function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? '#1A1814' : '#fff';
}

// ---------- Barra segmentada (reparto de un total)
// parts: [{ name, value, color }] · format
export function splitBar(container, { parts, format }) {
  container.replaceChildren();
  const total = parts.reduce((a, p) => a + p.value, 0);
  const bar = h('div', 'viz-reparto');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', parts.map((p) => `${p.name}: ${format(p.value)}`).join(', '));
  for (const p of parts) {
    if (!(p.value > 0)) continue;
    const share = total ? p.value / total : 0;
    const seg = h('div', 'viz-reparto-parte');
    seg.style.flexGrow = String(share);
    seg.style.background = p.color;
    seg.tabIndex = 0;
    if (share >= 0.14) {
      const lab = h('span', '', `${Math.round(share * 100)} %`);
      lab.style.color = inkOn(p.color);
      seg.append(lab);
    }
    const show = (x, y) => showTip(x, y, p.name, [{ color: p.color, value: `${format(p.value)} · ${(share * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %` }]);
    seg.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
    seg.addEventListener('pointerleave', hideTip);
    seg.addEventListener('focus', () => { const r = seg.getBoundingClientRect(); show(r.left + 10, r.top); });
    seg.addEventListener('blur', hideTip);
    bar.append(seg);
  }
  container.append(bar, legend(parts.filter((p) => p.value > 0), 'box'));
}
