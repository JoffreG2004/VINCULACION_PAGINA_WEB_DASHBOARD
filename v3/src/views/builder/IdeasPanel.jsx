import { useEffect, useMemo, useState } from 'react';
import { CircleHelp, ArrowRight } from 'lucide-react';
import { fetchQuery } from '../../services/excelApi';
import { toPayload } from '../../controllers/useChartBuilder';
import { buildIdeas } from './ideas';
import { BuilderChart } from './BuilderChart';
import { CHART_TYPES } from './chartTypes';

/** v3 · Ideas de análisis: propuestas listas para mostrarle al doctor. */
export function IdeasPanel({ fileId, groups, onOpen, onHelp }) {
  const ideas = useMemo(() => buildIdeas(groups), [groups]);
  const [previews, setPreviews] = useState({});

  useEffect(() => {
    let alive = true;
    ideas.forEach((idea) => {
      fetchQuery(toPayload(fileId, { y: 'count', agg: 'mean', filters: [], top: 0, order: '', pct: false, ...idea.config }))
        .then((r) => alive && setPreviews((p) => ({ ...p, [idea.key]: r })))
        .catch(() => alive && setPreviews((p) => ({ ...p, [idea.key]: null })));
    });
    return () => { alive = false; };
  }, [ideas, fileId]);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Propuestas</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1">Ideas de análisis</h1>
          <p className="text-sm text-[#56748d] mt-1">
            Gráficos sugeridos a partir de tus columnas. Ábrelos, ajústalos y guárdalos en tu tablero.
          </p>
        </div>
        <button type="button" onClick={onHelp} className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
          <CircleHelp className="w-4 h-4" /> ¿Cómo funciona?
        </button>
      </div>

      {ideas.length === 0 ? (
        <p className="mt-6 text-sm text-[#56748d]">Selecciona más columnas en el paso 2 para recibir ideas.</p>
      ) : (
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {ideas.map((idea) => {
            const type = CHART_TYPES.find((t) => t.id === idea.config.chart) || CHART_TYPES[0];
            const Icon = type.icon;
            const prev = previews[idea.key];
            return (
              <button key={idea.key} type="button" onClick={() => onOpen(idea)}
                className="text-left bg-white rounded-2xl border border-[#c9dceb] p-5 shadow-sm hover:shadow-card hover:-translate-y-0.5 transition-all flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#1d5b90] truncate">
                    {idea.tag}{groups.length > 1 ? ` · ${idea.sheet}` : ''}
                  </span>
                  <span className="w-9 h-9 rounded-lg bg-[#e6f0fa] text-[#1d5b90] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" strokeWidth={1.8} />
                  </span>
                </div>
                <h3 className="text-[15px] font-bold text-[#10263c] leading-snug">{idea.title}</h3>
                <p className="text-xs text-[#56748d] leading-relaxed">{idea.desc}</p>
                <div className="pointer-events-none">
                  {prev === undefined ? (
                    <div className="h-[120px] rounded-lg bg-[#f5f9fd] animate-pulse" />
                  ) : prev ? (
                    <BuilderChart result={prev} chart={idea.config.chart} compact />
                  ) : (
                    <div className="h-[120px]" />
                  )}
                </div>
                <span className="mt-auto text-xs font-semibold text-[#1d5b90] inline-flex items-center gap-1">
                  Abrir en el constructor <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
