import type { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Target,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { cn, fmtInt } from '../../lib/format';
import type { MonitorInsight, MonitorSource } from '../../lib/productMonitor';
import { monitorDateShort } from '../../lib/productMonitor';
import { Panel } from '../ui';

export const TONE_STYLES: Record<
  MonitorInsight['tone'],
  { border: string; badge: string; icon: LucideIcon }
> = {
  positive: {
    border: 'border-emerald-400/30 bg-emerald-400/[0.06]',
    badge: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200',
    icon: TrendingUp,
  },
  negative: {
    border: 'border-rose-400/30 bg-rose-400/[0.06]',
    badge: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
    icon: TrendingDown,
  },
  warning: {
    border: 'border-amber-400/30 bg-amber-400/[0.06]',
    badge: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
    icon: AlertTriangle,
  },
  neutral: {
    border: 'border-line bg-abyss-900/45',
    badge: 'border-line-strong bg-abyss-800 text-mist-300',
    icon: Target,
  },
};

export function InsightCards({ insights, columns = 3 }: { insights: MonitorInsight[]; columns?: 2 | 3 }) {
  if (!insights.length) {
    return (
      <div className="rounded-lg border border-line bg-abyss-900/40 px-4 py-6 text-center text-[12px] text-mist-500">
        Sin lecturas automáticas disponibles para el período.
      </div>
    );
  }
  return (
    <div className={cn('grid gap-3', columns === 3 ? 'md:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2')}>
      {insights.map((insight) => {
        const tone = TONE_STYLES[insight.tone] ?? TONE_STYLES.neutral;
        const Icon = tone.icon;
        return (
          <article key={insight.id} className={cn('rounded-xl border p-3.5', tone.border)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide',
                  tone.badge,
                )}
              >
                <Icon className="h-2.5 w-2.5" /> {insight.category}
              </span>
              {insight.value && (
                <span className="nums font-mono text-[11px] font-semibold text-mist-100">{insight.value}</span>
              )}
            </div>
            <div className="mt-2 text-[12.5px] font-semibold leading-snug text-mist-50">{insight.title}</div>
            <p className="mt-1 text-[11px] leading-relaxed text-mist-400">{insight.detail}</p>
          </article>
        );
      })}
    </div>
  );
}

export function DemoNotice({ source, compact = false }: { source: MonitorSource | null | undefined; compact?: boolean }) {
  if (!source) return null;
  if (source.source === 'demo') {
    return (
      <div
        className={cn(
          'flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2 text-[11px] text-amber-200',
          compact && 'py-1.5 text-[10.5px]',
        )}
      >
        <Info className="h-3.5 w-3.5 shrink-0" />
        <span>
          Datos de demostración del snapshot ERP local ({source.version}). Conecta el ERP de la organización en
          Administración → Integraciones ERP para reemplazarlos por datos reales.
        </span>
      </div>
    );
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-mist-500', compact && 'text-[10px]')}>
      <span className="inline-flex items-center gap-1 text-emerald-300">
        <CheckCircle2 className="h-3 w-3" /> ERP conectado
      </span>
      <span>{source.originName}</span>
      {source.version && <span className="font-mono">v {source.version}</span>}
      {source.lastSyncAt && <span>Sincronizado {monitorDateShort(source.lastSyncAt)}</span>}
    </div>
  );
}

export function TabSection({
  title,
  eyebrow,
  icon,
  actions,
  children,
  noPadding,
}: {
  title?: ReactNode;
  eyebrow?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  noPadding?: boolean;
}) {
  return (
    <Panel title={title} eyebrow={eyebrow} icon={icon} actions={actions} noPadding={noPadding}>
      {children}
    </Panel>
  );
}

export function MetricValue({
  label,
  value,
  sub,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5', className)}>
      <div className="label !text-[10px]">{label}</div>
      <div className="nums mt-1 text-[18px] font-semibold leading-tight text-mist-50">{value}</div>
      {sub && <div className="mt-0.5 text-[10.5px] leading-snug text-mist-500">{sub}</div>}
    </div>
  );
}

export function SimpleStatGrid({
  items,
}: {
  items: Array<{ label: string; value: ReactNode; sub?: ReactNode }>;
}) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <MetricValue key={item.label} {...item} />
      ))}
    </div>
  );
}

export function NumberCell({
  value,
  align = 'right',
  className,
}: {
  value: ReactNode;
  align?: 'left' | 'right';
  className?: string;
}) {
  return (
    <td className={cn('nums font-mono text-[11.5px]', align === 'right' ? 'text-right' : 'text-left', className)}>
      {typeof value === 'number' ? fmtInt(value) : value}
    </td>
  );
}

export function TruncatedNotice({ show, text }: { show: boolean; text: string }) {
  if (!show) return null;
  return (
    <div className="border-t border-line px-4 py-2.5 text-[10.5px] text-amber-200">{text}</div>
  );
}
