import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BadgePercent,
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  LineChart,
  PackageSearch,
  Scale,
  Star,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../lib/format';
import ResumenTab from './monitor/ResumenTab';
import PreciosTab from './monitor/PreciosTab';
import HistoricoTab from './monitor/HistoricoTab';
import InventarioTab from './monitor/InventarioTab';
import AlertasPrecioTab from './monitor/AlertasPrecioTab';
import VentasTab from './monitor/VentasTab';
import VentasDiariasTab from './monitor/VentasDiariasTab';
import ScorecardTab from './monitor/ScorecardTab';
import DescuentosTab from './monitor/DescuentosTab';

type MonitorTab =
  | 'resumen'
  | 'precios'
  | 'historico'
  | 'inventario'
  | 'alertas-precio'
  | 'ventas'
  | 'ventas-diarias'
  | 'scorecard'
  | 'descuentos';

const TABS: Array<{ id: MonitorTab; label: string; icon: LucideIcon }> = [
  { id: 'resumen', label: 'Resumen', icon: LayoutDashboard },
  { id: 'precios', label: 'Comparador de precios', icon: Scale },
  { id: 'historico', label: 'Histórico', icon: LineChart },
  { id: 'inventario', label: 'Inventario y cobertura', icon: PackageSearch },
  { id: 'alertas-precio', label: 'Alertas de precio', icon: AlertTriangle },
  { id: 'ventas', label: 'Monitor de ventas', icon: BarChart3 },
  { id: 'ventas-diarias', label: 'Ventas diarias', icon: CalendarDays },
  { id: 'scorecard', label: 'Scorecard de canales', icon: Star },
  { id: 'descuentos', label: 'Descuentos', icon: BadgePercent },
];

export default function MonitorProductosPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') ?? '';
  const tab: MonitorTab = TABS.some((item) => item.id === tabParam) ? (tabParam as MonitorTab) : 'resumen';

  const setTab = (next: MonitorTab) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === 'resumen') params.delete('tab');
        else params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  };

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Inteligencia comercial · Analítica de productos y canales</div>
          <h1 className="flex items-center gap-2 text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">
            <PackageSearch className="h-6 w-6 text-signal" /> Monitor de productos
          </h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mist-500">
            Precios por canal, histórico, alertas de inventario y precio, ventas mensuales y diarias, cobertura,
            scorecard de canales y descuentos sobre el catálogo de la organización, con contexto del mercado.
          </p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Secciones del monitor de productos"
        className="flex flex-wrap gap-1 rounded-xl border border-line bg-abyss-925/70 p-1"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setTab(item.id);
                }
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
                active
                  ? 'bg-abyss-700 text-mist-50 shadow-[var(--shadow-control)]'
                  : 'text-mist-400 hover:bg-abyss-800 hover:text-mist-100',
              )}
            >
              <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-500')} strokeWidth={1.8} />
              {item.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel">
        {tab === 'resumen' && <ResumenTab />}
        {tab === 'precios' && <PreciosTab />}
        {tab === 'historico' && <HistoricoTab />}
        {tab === 'inventario' && <InventarioTab />}
        {tab === 'alertas-precio' && <AlertasPrecioTab />}
        {tab === 'ventas' && <VentasTab />}
        {tab === 'ventas-diarias' && <VentasDiariasTab />}
        {tab === 'scorecard' && <ScorecardTab />}
        {tab === 'descuentos' && <DescuentosTab />}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-abyss-850/40 px-3 py-2 text-[10.5px] text-mist-500">
        <Activity className="h-3.5 w-3.5 text-signal" />
        <span>
          Fuente de ventas, inventario y precios: snapshot ERP de la organización (se actualiza desde Administración →
          Integraciones ERP). Contexto de mercado: envíos observados en la fuente SICM de Updata.
        </span>
      </div>
    </div>
  );
}
