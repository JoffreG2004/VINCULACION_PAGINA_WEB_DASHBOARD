import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchQuery } from '../services/excelApi';
import { lowerName as lower1, niceName } from '../views/builder/text';
import { missingColumns } from './hiddenColumns';
import { chartSubtitle, isUnion } from './columnMatching';
import { neededIndicators } from './indicators';
import { MAX_FILTERS, canAddFilter, orderedRange } from './filters';
import { limitsFor, settle, unitOf } from './chartRules';

/**
 * v3 · Controlador del constructor de gráficos tipo Power BI.
 * Eje X, valor Y (conteo u operación sobre columna numérica), "dividir por",
 * filtros, Top N y orden. El gráfico se recalcula solo al cambiar cualquier opción.
 */

export const AGG_LABELS = {
  mean: 'Promedio',
  sum: 'Suma',
  median: 'Mediana',
  min: 'Mínimo',
  max: 'Máximo',
};

export const OPS_BY_TYPE = {
  categorical: [
    ['in', 'es'],
    ['not_in', 'no es'],
  ],
  numeric: [
    ['gte', '≥ (desde)'],
    ['gt', '> (más de)'],
    ['lte', '≤ (hasta)'],
    ['lt', '< (menos de)'],
    ['eq', '= (igual)'],
    ['between', 'entre'],
  ],
  date: [
    ['gte', 'desde'],
    ['lte', 'hasta'],
    ['between', 'entre'],
  ],
};

const CHARTABLE = new Set(['numeric', 'categorical', 'date']);
let filterSeq = 1;



export function builderColumns(groupedSelected) {
  return groupedSelected
    .map(({ sheet, columns }) => ({
      sheet,
      columns: columns.filter((c) => CHARTABLE.has(c.inferred_type) && c.chartable !== false),
    }))
    .filter((g) => g.columns.length > 0);
}

function defaultConfig(groups) {
  const g = groups[0];
  if (!g) return null;
  const pref = g.columns.find(
    (c) => c.inferred_type === 'categorical' && /diagn|nivel|ciudad|provincia|estado/i.test(c.name)
  );
  const x = pref || g.columns.find((c) => c.inferred_type === 'categorical') || g.columns[0];
  return {
    sheet_name: g.sheet,
    chart: 'bar',
    x: x.name,
    y: 'count',
    agg: 'mean',
    series: '',
    filters: [],
    top: 0,
    order: '',
    pct: false,
    title: '',
    titleEdited: false,
    ideaTitle: false,
  };
}

export function newFilter(col) {
  const ops = OPS_BY_TYPE[col.inferred_type] || OPS_BY_TYPE.categorical;
  return { id: filterSeq++, col: col.name, op: ops[0][0], values: [], value: '', value2: '' };
}

export function describeFilters(filters, colsByName) {
  const OPS = { gte: '≥', gt: '>', lte: '≤', lt: '<', eq: '=' };
  return filters
    .map((f) => {
      const c = colsByName[f.col];
      if (!c) return '';
      if (c.inferred_type === 'categorical') {
        if (!f.values?.length) return '';
        const vs = f.values.length > 3 ? `${f.values.slice(0, 3).join(', ')}…` : f.values.join(', ');
        return `${c.name} ${f.op === 'not_in' ? 'no es' : 'es'} ${vs}`;
      }
      if (f.value === '' || f.value === undefined || f.value === null) return '';
      if (f.op === 'between') {
        // mismo rango ordenado que muestra la etiqueta del filtro (y que usa el servidor)
        const range = orderedRange(f, c);
        return range ? `${c.name} entre ${range[0]} y ${range[1]}` : `${c.name} entre ${f.value} y ${f.value2 || '…'}`;
      }
      if (c.inferred_type === 'date') return `${c.name} ${f.op === 'gte' ? 'desde' : 'hasta'} ${f.value}`;
      return `${c.name} ${OPS[f.op] || ''} ${f.value}`;
    })
    .filter(Boolean);
}

export function autoTitle(cfg, colsByName) {
  const x = colsByName[cfg.x];
  if (!x) return 'Gráfico';
  const s = colsByName[cfg.series];
  const y = colsByName[cfg.y];
  // v7 · dentro de cada grupo: «Sexo dentro de cada edad»
  if (s && cfg.chart !== 'donut' && cfg.chart !== 'heatmap' && cfg.share) {
    const [part, whole] = cfg.share === 'row' ? [s, x] : [x, s];
    return `${niceName(part.name)} dentro de cada ${lower1(whole.name)} (%)`;
  }
  const measure = cfg.pct
    ? 'Porcentaje de registros'
    : cfg.y === 'count'
      ? 'Cantidad de registros'
      : `${AGG_LABELS[cfg.agg]} de ${lower1(y ? y.name : '')}`;
  // v7 · la matriz de conteos se lee «Edad según presión diastólica»
  if (cfg.chart === 'heatmap' && s && cfg.y === 'count') return `${niceName(x.name)} según ${lower1(s.name)}`;
  let t = `${measure} por ${lower1(x.name)}`;
  if (s && cfg.chart !== 'donut') t += ` y ${lower1(s.name)}`;
  if (cfg.top) t = `Top ${cfg.top} · ${t}`;
  return t;
}

export function toPayload(fileId, cfg) {
  // v6 · varias hojas unidas: se envían las hojas y las columnas unidas en vez de una hoja
  const union = isUnion(cfg) && cfg.union
    ? { sheet_name: '', sheets: cfg.union.sheets || [], variables: cfg.union.variables || [] }
    : {};
  return {
    file_id: fileId,
    sheet_name: cfg.sheet_name,
    ...union,
    ...(cfg.indicators?.length ? { indicators: cfg.indicators } : {}), // v6 · indicadores que usa el gráfico
    ...(cfg.limits && Object.keys(cfg.limits).length ? { limits: cfg.limits } : {}), // v7 · valores posibles
    chart: cfg.chart,
    x: cfg.x,
    y: cfg.y || 'count',
    agg: cfg.y === 'count' ? 'count' : cfg.agg || 'mean',
    series: cfg.chart === 'donut' ? null : cfg.series || null,
    top: Number(cfg.top) || 0,
    order: cfg.order || null,
    pct: !!cfg.pct,
    filters: (cfg.filters || []).map((f) => ({
      col: f.col,
      op: f.op,
      values: (f.values || []).map(String),
      value: f.value === '' || f.value === undefined ? null : String(f.value),
      value2: f.value2 === '' || f.value2 === undefined ? null : String(f.value2),
    })),
  };
}

const NO_INDICATORS = [];
const NO_MAPPING = {};

/**
 * unionGroup / unionDefinition (v6, opcionales): la «hoja» que resulta de unir
 * varias y cómo está armada. Sin ellos todo funciona como siempre, por hoja.
 */
export function useChartBuilder({
  fileId, groupedSelected, unionGroup = null, unionDefinition = null,
  indicators = NO_INDICATORS, indicatorColumns = null, mapping = NO_MAPPING,
}) {
  // v6 · cada hoja (y la unión) ofrece además los indicadores que puede calcular
  const groups = useMemo(
    () => [...builderColumns(groupedSelected || []), ...(unionGroup ? [unionGroup] : [])].map((g) => {
      const extra = indicatorColumns?.[g.sheet] || [];
      const taken = new Set(g.columns.map((c) => c.name));
      const fresh = extra.filter((c) => !taken.has(c.name));
      return fresh.length ? { ...g, columns: [...g.columns, ...fresh] } : g;
    }),
    [groupedSelected, unionGroup, indicatorColumns]
  );
  const [rawConfig, setConfig] = useState(() => defaultConfig(groups));
  // El gráfico de hojas unidas lleva consigo cómo se unieron
  const config = useMemo(() => {
    if (!rawConfig) return rawConfig;
    const own = groups.find((g) => g.sheet === rawConfig.sheet_name)?.columns || [];
    const base = {
      ...rawConfig,
      ...(isUnion(rawConfig) && unionDefinition ? { union: unionDefinition } : {}),
      // v7 · con las columnas mapeadas se sabe qué valores son posibles y en qué unidad están
      limits: limitsFor(rawConfig.sheet_name, mapping, own),
      units: { x: unitOf(rawConfig.x, rawConfig.sheet_name, mapping), y: rawConfig.y === 'count' ? '' : unitOf(rawConfig.y, rawConfig.sheet_name, mapping) },
    };
    // el gráfico lleva consigo la definición de los indicadores que usa
    const needed = neededIndicators(indicators, missingColumns(base, []));
    return needed.length ? { ...base, indicators: needed } : (base.indicators ? { ...base, indicators: undefined } : base);
  }, [rawConfig, unionDefinition, indicators, groups, mapping]);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [board, setBoard] = useState([]);
  const [notice, setNotice] = useState('');
  const abortRef = useRef(null);

  const columns = useMemo(
    () => (groups.find((g) => g.sheet === config?.sheet_name) || groups[0] || { columns: [] }).columns,
    [groups, config?.sheet_name]
  );
  const colsByName = useMemo(() => Object.fromEntries(columns.map((c) => [c.name, c])), [columns]);
  const title = config ? (config.titleEdited ? config.title : autoTitle(config, colsByName)) : '';
  // Orden fijo de valores para que cada grupo conserve su color en todos los gráficos
  const seriesOrder = config ? colsByName[config.series]?.values : undefined;
  const labelOrder = config ? colsByName[config.x]?.values : undefined;
  const subtitle = config ? chartSubtitle(config, describeFilters(config.filters, colsByName)) : '';

  // v6 · si el gráfico usa una columna que ya no está entre las elegidas (por
  // ejemplo, se volvió a ocultar), se vuelve al gráfico inicial y se avisa.
  // Se ajusta al cambiar las columnas elegidas, durante el render.
  const [checkedGroups, setCheckedGroups] = useState(groups);
  if (groups !== checkedGroups) {
    setCheckedGroups(groups);
    const sheetGroup = config && groups.find((g) => g.sheet === config.sheet_name);
    // un indicador definido no cuenta como columna perdida (puede estar todavía calculándose)
    const defined = indicators.map((d) => d.name);
    const missing = missingColumns(config, [...(sheetGroup ? sheetGroup.columns.map((c) => c.name) : []), ...defined]);
    if (missing.length > 0) {
      setConfig(defaultConfig(groups));
      setNotice(
        `Este gráfico usaba ${missing.map((n) => `«${n}»`).join(', ')}, que ya no está entre las columnas elegidas. Se muestra un gráfico nuevo.`
      );
    }
  }

  // Cambiar cualquier opción: si el título venía de una idea, se vuelve a generar solo
  const update = useCallback((patch) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      if (prev.ideaTitle && !('title' in patch)) {
        next.ideaTitle = false;
        next.titleEdited = false;
      }
      // v7 · nunca queda una combinación sin sentido (ver chartRules.js)
      const own = groups.find((g) => g.sheet === next.sheet_name)?.columns;
      return own?.length ? { ...next, ...settle(next, next.chart, own, { sheet: next.sheet_name, mapping }).patch } : next;
    });
  }, [groups, mapping]);

  const setSheet = useCallback(
    (sheet) => {
      const g = groups.find((x) => x.sheet === sheet);
      if (!g) return;
      update({ sheet_name: sheet, x: g.columns[0].name, series: '', y: 'count', filters: [] });
    },
    [groups, update]
  );

  const addFilter = useCallback(() => {
    setConfig((prev) => {
      if (!canAddFilter(prev.filters)) return prev; // el servidor acepta 10 como máximo
      const used = new Set(prev.filters.map((f) => f.col));
      const col = columns.find((c) => !used.has(c.name) && c.name !== prev.x) || columns[0];
      return { ...prev, filters: [...prev.filters, newFilter(col)] };
    });
  }, [columns]);

  const updateFilter = useCallback(
    (id, patch) => {
      setConfig((prev) => ({
        ...prev,
        ideaTitle: false,
        titleEdited: prev.ideaTitle ? false : prev.titleEdited,
        filters: prev.filters.map((f) => {
          if (f.id !== id) return f;
          if (patch.col && patch.col !== f.col) return { ...newFilter(colsByName[patch.col]), id: f.id };
          if (patch.op && patch.op !== f.op) return { ...f, op: patch.op, value2: '' };
          return { ...f, ...patch };
        }),
      }));
    },
    [colsByName]
  );

  const removeFilter = useCallback((id) => {
    setConfig((prev) => ({ ...prev, filters: prev.filters.filter((f) => f.id !== id) }));
  }, []);

  // v7 · marcar o quitar un valor como filtro (tocar una barra de los rangos de salud)
  const toggleValue = useCallback((col, value) => {
    setConfig((prev) => {
      const own = prev.filters.find((f) => f.col === col && f.op === 'in');
      const rest = prev.filters.filter((f) => f !== own);
      if (own?.values.length === 1 && own.values[0] === value) return { ...prev, filters: rest };
      if (!canAddFilter(rest)) return prev;
      return { ...prev, filters: [...rest, { id: filterSeq++, col, op: 'in', values: [value], value: '', value2: '' }] };
    });
  }, []);

  // v7 · ver solo un grupo del gráfico: agrega los filtros que lo reproducen
  const addFilters = useCallback((list) => {
    setConfig((prev) => {
      if (prev.filters.length + list.length > MAX_FILTERS) return prev;
      return { ...prev, filters: [...prev.filters, ...list.map((f) => ({ ...f, id: filterSeq++ }))] };
    });
  }, []);

  // Quitar todos los filtros de una vez
  const clearFilters = useCallback(() => {
    setConfig((prev) => (prev.filters.length ? { ...prev, filters: [] } : prev));
  }, []);

  const loadConfig = useCallback(
    (cfg) => {
      const base = defaultConfig(groups);
      const next = {
        ...base,
        ...cfg,
        filters: (cfg.filters || []).map((f) => ({ values: [], value: '', value2: '', ...f, id: filterSeq++ })),
      };
      const own = groups.find((g) => g.sheet === next.sheet_name)?.columns;
      // un título que se generó solo se sigue generando al cambiar los campos; solo se respeta el que escribió el usuario
      if (next.titleEdited && own && next.title === autoTitle(next, Object.fromEntries(own.map((c) => [c.name, c])))) next.titleEdited = false;
      const complete = own?.some((c) => c.name === next.x) && (!next.series || own.some((c) => c.name === next.series));
      setConfig(complete ? { ...next, ...settle(next, next.chart, own, { sheet: next.sheet_name, mapping }).patch } : next);
    },
    [groups, mapping]
  );

  // Consulta con espera corta (debounce) y cancelación de la anterior
  const queryKey = config ? JSON.stringify(toPayload(fileId, config)) : '';
  useEffect(() => {
    if (!config || !fileId) return undefined;
    if (config.chart === 'heatmap' && !config.series) {
      setResult(null);
      setError('Falta un campo: pon uno en «Columnas» para cruzarlo con el de «Filas».');
      return undefined;
    }
    const t = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      try {
        const r = await fetchQuery(JSON.parse(queryKey), ctrl.signal);
        setResult(r);
        setError('');
      } catch (e) {
        if (e.name === 'AbortError') return;
        setResult(null);
        setError(e.message || 'No se pudo generar el gráfico.');
      } finally {
        if (abortRef.current === ctrl) setLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [queryKey, fileId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pin = useCallback(() => {
    if (!result || result.empty || result.all_suppressed) return false;
    setBoard((prev) => [...prev, { id: Date.now(), config: { ...config, title, titleEdited: true }, result, title, subtitle, seriesOrder, labelOrder }]);
    return true;
  }, [config, result, title, subtitle, seriesOrder, labelOrder]);

  const unpin = useCallback((id) => setBoard((prev) => prev.filter((b) => b.id !== id)), []);
  // v6 · gráficos recuperados de lo guardado (van primero) y vaciar el tablero
  const restoreBoard = useCallback((items) => {
    if (items.length > 0) setBoard((prev) => [...items, ...prev]);
  }, []);
  const clearBoard = useCallback(() => setBoard([]), []);

  return {
    groups, columns, colsByName, config, update, setSheet, addFilter, updateFilter, removeFilter, clearFilters, toggleValue, addFilters,
    loadConfig, result, loading, error, title, subtitle, board, pin, unpin, restoreBoard, clearBoard,
    seriesOrder, labelOrder, notice,
  };
}
