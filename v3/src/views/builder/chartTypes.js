import {
  BarChart3,
  BarChartHorizontal,
  ChartColumnStacked,
  TrendingUp,
  PieChart as PieIcon,
  Grid3x3,
  Table2,
} from 'lucide-react';

export const CHART_TYPES = [
  { id: 'bar', label: 'Barras', icon: BarChart3 },
  { id: 'barh', label: 'Barras horizontales', icon: BarChartHorizontal },
  { id: 'stacked', label: 'Apiladas', icon: ChartColumnStacked },
  { id: 'line', label: 'Líneas', icon: TrendingUp },
  { id: 'donut', label: 'Circular', icon: PieIcon },
  { id: 'heatmap', label: 'Mapa de calor', icon: Grid3x3 },
  { id: 'table', label: 'Tabla', icon: Table2 },
];
