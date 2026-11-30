import { lowerName as lower1, niceName } from './text';
/**
 * v3 · Ideas de análisis: propuestas automáticas según las columnas seleccionadas,
 * para llevarle opciones al doctor (y no depender de que diga "quiero ver todo").
 */
const RX = {
  age: /\bedad\b|\bage\b|años/i,
  loc: /provincia|ciudad|cant[oó]n|parroquia|regi[oó]n|zona|sector|localidad|comunidad|procedencia|residencia|pa[ií]s|lugar|instituci|centro|unidad/i,
  diag: /diagn|enfermedad|patolog|antecedente|nivel|riesgo|resultado|clasif|estado|condici|tipo|categor/i,
  sex: /sexo|g[eé]nero/i,
};



function ideasForSheet(sheet, cols) {
  const cats = cols.filter((c) => c.inferred_type === 'categorical');
  const nums = cols.filter((c) => c.inferred_type === 'numeric');
  const dates = cols.filter((c) => c.inferred_type === 'date');
  const age = nums.find((c) => RX.age.test(c.name));
  const sex = cats.find((c) => RX.sex.test(c.name));
  const locs = cats.filter((c) => RX.loc.test(c.name)).sort((a, b) => (b.unique_count || 0) - (a.unique_count || 0));
  const loc = locs[0];
  const diag = cats.find((c) => RX.diag.test(c.name) && c !== sex && !locs.includes(c)) || cats.find((c) => c !== sex && !locs.includes(c));
  const measure = nums.find((c) => c !== age);
  const n = (c) => lower1(c.name);
  const out = [];
  const add = (tag, title, desc, cfg) => {
    const key = JSON.stringify(cfg);
    if (out.some((o) => o.key === key)) return;
    out.push({ tag, title, desc, key, sheet, config: { sheet_name: sheet, ...cfg } });
  };

  if (age && loc && (age.max ?? 0) >= 60) {
    const male = sex && (sex.values || []).find((v) => /^(mascul|hombre|var[oó]n)/i.test(v));
    const filters = [{ col: age.name, op: 'gte', value: '60' }];
    if (male) filters.push({ col: sex.name, op: 'in', values: [male] });
    add('Top 10', `Top 10 por ${n(loc)}: ${male ? 'hombres' : 'personas'} de 60 años o más`,
      '¿Dónde se concentran los adultos mayores? Ejemplo de filtros por edad y sexo.',
      { chart: 'barh', x: loc.name, y: 'count', filters, top: 10, order: 'desc' });
  }
  if (loc && diag) add('Cruce', `${niceName(diag.name)} en cada ${n(loc)} (Top 10)`, 'Compara cómo se reparte cada categoría en cada lugar.',
    { chart: 'stacked', x: loc.name, series: diag.name, top: 10, order: 'desc' });
  if (age && sex) add('Población', `Grupos de ${n(age)} por ${n(sex)}`, 'Perfil de la población: cuántas personas hay en cada rango y sexo.',
    { chart: 'bar', x: age.name, series: sex.name });
  if (measure && (diag || sex)) add('Comparación', `Promedio de ${n(measure)} por ${n(diag || sex)}`, 'Compara un valor clínico entre grupos.',
    { chart: 'bar', x: (diag || sex).name, y: measure.name, agg: 'mean', order: 'desc' });
  if (dates[0]) {
    const ser = sex && (sex.values || []).length <= 4 ? sex : null;
    add('Tendencia', `Registros por mes${ser ? ` según ${n(ser)}` : ''}`, 'Evolución en el tiempo: ¿cuándo hubo más atenciones?',
      { chart: 'line', x: dates[0].name, ...(ser ? { series: ser.name } : {}) });
  }
  if (diag) {
    const other = age || cats.find((c) => c !== diag && c !== loc) || cats.find((c) => c !== diag);
    if (other) add('Relación', `Relación entre ${n(diag)} y ${n(other)}`, 'Mapa de calor: los tonos más oscuros muestran dónde hay más casos.',
      { chart: 'heatmap', x: diag.name, series: other.name });
  }
  const pie = [diag, sex, ...cats].find((c) => c && (c.values || []).length >= 2 && (c.values || []).length <= 8);
  if (pie) add('Composición', `Composición de ${n(pie)}`, 'Qué parte del total representa cada grupo.', { chart: 'donut', x: pie.name });
  if (loc && age) add('Comparación', `Edad promedio por ${n(loc)} (Top 10)`, '¿En qué lugares la población atendida es mayor?',
    { chart: 'barh', x: loc.name, y: age.name, agg: 'mean', top: 10, order: 'desc' });
  if (loc && measure) add('Comparación', `Promedio de ${n(measure)} por ${n(loc)} (Top 10)`, 'Lugares con valores más altos.',
    { chart: 'barh', x: loc.name, y: measure.name, agg: 'mean', top: 10, order: 'desc' });
  for (let i = 0; i < cats.length && out.length < 9; i += 1) {
    for (let j = 0; j < cats.length && out.length < 9; j += 1) {
      if (i !== j && (cats[j].values || []).length <= 6) {
        add('Cruce', `${niceName(cats[i].name)} según ${n(cats[j])}`, 'Barras apiladas para comparar dos columnas.',
          { chart: 'stacked', x: cats[i].name, series: cats[j].name, top: 10 });
      }
    }
  }
  nums.forEach((c) => {
    if (out.length < 9) add('Distribución', `Distribución de ${n(c)}`, 'Cuántos registros caen en cada rango.', { chart: 'bar', x: c.name });
  });
  return out;
}

export function buildIdeas(groups) {
  return [...groups]
    .sort((a, b) => b.columns.length - a.columns.length)
    .flatMap((g) => ideasForSheet(g.sheet, g.columns))
    .slice(0, 12);
}
