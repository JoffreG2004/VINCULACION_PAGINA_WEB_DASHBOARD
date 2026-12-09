import { toPng } from 'html-to-image';

/**
 * v3 · Exporta a PNG la tarjeta del gráfico TAL COMO SE VE en el dashboard
 * (leyenda, número central del pastel, etiquetas, tabla…).
 * Si se pasa `title` (y header no es false), se dibuja encima de la captura (título + subtítulo).
 * Los elementos con atributo `data-no-export` (botones, spinner) se omiten.
 * Devuelve una promesa con true si se descargó, false si falló.
 */
const HEAD_FONT = "Inter, 'Segoe UI', Arial, sans-serif";

function slugify(text) {
  return (text || 'grafico').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'grafico';
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function wrapLines(ctx, text, maxW) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  words.forEach((w) => {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  });
  if (line) lines.push(line);
  return lines;
}

async function capture(node) {
  const opts = {
    pixelRatio: 2,
    backgroundColor: '#ffffff',
    cacheBust: true,
    style: { margin: '0' },   // el margen de la tarjeta desplazaría y recortaría la captura
    filter: (el) => !(el.hasAttribute && el.hasAttribute('data-no-export')),
  };
  // Las zonas con desplazamiento (la tabla de «Ver tabla») se despliegan enteras
  // mientras dura la captura: sin barras de desplazamiento ni filas cortadas.
  const expanded = [...node.querySelectorAll('[data-export-expand]')].map((el) => {
    const previous = el.getAttribute('style');
    Object.assign(el.style, { maxHeight: 'none', overflow: 'visible' });
    return [el, previous];
  });
  try {
    try {
      return await toPng(node, opts);
    } catch {
      // Si la fuente web no se puede incrustar (sin internet), se usa la del sistema.
      return await toPng(node, { ...opts, skipFonts: true });
    }
  } finally {
    expanded.forEach(([el, previous]) => {
      if (previous === null) el.removeAttribute('style');
      else el.setAttribute('style', previous);
    });
  }
}

export async function exportChartPng(node, title = '', subtitle = '', { header = true } = {}) {
  if (!node) return false;
  try {
    const shot = await loadImage(await capture(node));
    const S = 2;                 // misma escala que pixelRatio
    const pad = 24 * S;
    const W = shot.width + pad * 2;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    let titleLines = [];
    let subLines = [];
    if (header && title) {
      ctx.font = `700 ${20 * S}px ${HEAD_FONT}`;
      titleLines = wrapLines(ctx, title, shot.width);
      ctx.font = `400 ${13 * S}px ${HEAD_FONT}`;
      subLines = subtitle ? wrapLines(ctx, subtitle, shot.width) : [];
    }
    const headH = header && title ? titleLines.length * 26 * S + subLines.length * 18 * S + 14 * S : 0;

    canvas.width = W;
    canvas.height = pad + headH + shot.height + pad;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let y = pad;
    ctx.textBaseline = 'top';
    if (header && title) {
      ctx.fillStyle = '#10263c';
      ctx.font = `700 ${20 * S}px ${HEAD_FONT}`;
      titleLines.forEach((l) => { ctx.fillText(l, pad, y); y += 26 * S; });
      ctx.fillStyle = '#56748d';
      ctx.font = `400 ${13 * S}px ${HEAD_FONT}`;
      subLines.forEach((l) => { ctx.fillText(l, pad, y); y += 18 * S; });
      y += 14 * S;
    }
    ctx.drawImage(shot, pad, y);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `grafico-${slugify(title)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch (err) {
    console.error('No se pudo exportar el gráfico', err);
    return false;
  }
}
