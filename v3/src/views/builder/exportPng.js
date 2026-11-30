/** v3 · Exporta a PNG el gráfico (SVG de Recharts) que esté dentro de `wrapper`, con título. */
export function exportChartPng(wrapper, title, subtitle = '') {
  const svgEl = wrapper?.querySelector('svg.recharts-surface');
  if (!svgEl) return false;
  const rect = svgEl.getBoundingClientRect();
  const W = Math.max(600, Math.round(rect.width));
  const H = Math.max(260, Math.round(rect.height));
  const head = 70;
  const pad = 24;
  const clone = svgEl.cloneNode(true);
  clone.setAttribute('x', pad);
  clone.setAttribute('y', head);
  clone.setAttribute('width', W);
  clone.setAttribute('height', H);
  const ns = 'http://www.w3.org/2000/svg';
  const out = document.createElementNS(ns, 'svg');
  out.setAttribute('xmlns', ns);
  out.setAttribute('width', W + pad * 2);
  out.setAttribute('height', H + head + pad);
  out.setAttribute('font-family', 'Inter, Segoe UI, Arial, sans-serif');
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', '#ffffff');
  out.appendChild(bg);
  [[title, 34, 20, 700, '#10263c'], [subtitle, 56, 13, 400, '#56748d']].forEach(([txt, y, size, weight, fill]) => {
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', pad); t.setAttribute('y', y); t.setAttribute('font-size', size);
    t.setAttribute('font-weight', weight); t.setAttribute('fill', fill);
    t.textContent = txt || '';
    out.appendChild(t);
  });
  out.appendChild(clone);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)], { type: 'image/svg+xml;charset=utf-8' }));
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = (W + pad * 2) * 2;
    canvas.height = (H + head + pad) * 2;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    const a = document.createElement('a');
    const slug = (title || 'grafico').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60);
    a.href = canvas.toDataURL('image/png');
    a.download = `grafico-${slug}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  img.src = url;
  return true;
}
