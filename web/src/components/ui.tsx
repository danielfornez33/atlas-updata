import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Inbox,
  Loader2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { cn, fmtDec, fmtInt, fmtPctSigned } from '../lib/format';
import { tierStyle, TIER_COLORS } from '../lib/constants';

/* ------------------------------- Panel ------------------------------ */

export function Panel({
  title,
  eyebrow,
  icon: Icon,
  actions,
  children,
  className,
  bodyClassName,
  noPadding,
}: {
  title?: ReactNode;
  eyebrow?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}) {
  return (
    <section className={cn('panel flex flex-col', className)}>
      {(title || actions || eyebrow) && (
        <header className="panel-header">
          <div className="flex min-w-0 items-center gap-3">
            {Icon && <Icon className="h-4 w-4 shrink-0 text-signal" strokeWidth={1.8} />}
            <div className="min-w-0">
              {eyebrow && <div className="label mb-1">{eyebrow}</div>}
              {title && <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-mist-50">{title}</h2>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(!noPadding && 'p-4', 'min-w-0', bodyClassName)}>{children}</div>
    </section>
  );
}

/* ----------------------------- Feedback ----------------------------- */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin text-signal', className)} strokeWidth={2} />;
}

export function LoadingBlock({ label = 'Cargando…', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-2.5 py-12 text-[12.5px] text-mist-500', className)}>
      <Spinner />
      <span className="font-mono text-[11px] uppercase tracking-[0.14em]">{label}</span>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-4 w-full', className)} />;
}

export function ErrorBlock({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 rounded-lg border border-rose-400/25 bg-rose-400/[0.05] px-4 py-8 text-center', className)}>
      <AlertTriangle className="h-5 w-5 text-rose-300" strokeWidth={1.8} />
      <div className="max-w-md text-[12.5px] leading-relaxed text-rose-200/90">{message}</div>
      {onRetry && (
        <button type="button" className="btn btn-sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" /> Reintentar
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 px-6 py-12 text-center', className)}>
      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-line-strong bg-abyss-800">
        <Icon className="h-5 w-5 text-mist-500" strokeWidth={1.7} />
      </div>
      <div className="text-[13.5px] font-semibold text-mist-100">{title}</div>
      {description && <div className="max-w-md text-[12.5px] leading-relaxed text-mist-500">{description}</div>}
      {action}
    </div>
  );
}

/* ----------------------------- Badges ------------------------------- */

export function Badge({
  children,
  className,
  title,
  dot,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  dot?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap',
        className ?? 'border-line-strong bg-abyss-700 text-mist-300',
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} />}
      {children}
    </span>
  );
}

export function TierBadge({ tier, className }: { tier: string | null | undefined; className?: string }) {
  if (!tier) return <span className="text-mist-600">—</span>;
  return <Badge className={tierStyle(tier)}>{tier}</Badge>;
}

export function RoleBadge({ role }: { role: 'ORIGEN' | 'DESTINO' }) {
  return (
    <Badge
      className={
        role === 'ORIGEN'
          ? 'border-signal/35 bg-signal/[0.08] text-signal-bright'
          : 'border-violet/35 bg-violet/[0.08] text-violet'
      }
    >
      {role === 'ORIGEN' ? 'Proveedor' : 'Comprador'}
    </Badge>
  );
}

/* ------------------------------ Charts ------------------------------ */

export function ScoreGauge({
  score,
  tier,
  label,
  size = 108,
}: {
  score: number | null | undefined;
  tier?: string | null;
  label?: string;
  size?: number;
}) {
  const value = Math.max(0, Math.min(100, Number(score) || 0));
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const stroke = TIER_COLORS[String(tier || '').toUpperCase()] || 'var(--chart-blue)';
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="-rotate-90" width={size} height={size}>
        <circle cx="50" cy="50" r={radius} fill="none" stroke="var(--stroke-subtle)" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.2,0.7,0.2,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="nums font-mono text-[22px] font-semibold leading-none text-mist-50">{score ?? '—'}</span>
        {label && <span className="label mt-1.5 text-[8.5px]">{label}</span>}
      </div>
    </div>
  );
}

export function MiniBar({
  value,
  max,
  color = 'var(--chart-blue)',
  className,
  height = 5,
}: {
  value: number;
  max: number;
  color?: string;
  className?: string;
  height?: number;
}) {
  const pct = max > 0 ? Math.max(2, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={cn('w-full overflow-hidden rounded-full bg-abyss-700/80', className)} style={{ height }}>
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{ width: `${pct}%`, background: color }}
      />
    </div>
  );
}

export function Delta({ value, digits = 1, className }: { value: number | null | undefined; digits?: number; className?: string }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className={cn('font-mono text-[11px] text-mist-600', className)}>—</span>;
  }
  const up = value > 0;
  const flat = value === 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        'nums inline-flex items-center gap-1 font-mono text-[11px] font-medium',
        flat ? 'text-mist-400' : up ? 'text-pos' : 'text-neg',
        className,
      )}
    >
      {!flat && <Icon className="h-3 w-3" strokeWidth={2.2} />}
      {fmtPctSigned(value, digits)}
    </span>
  );
}

export function Sparkline({
  values,
  color = 'var(--chart-blue)',
  width = 96,
  height = 30,
  fill = true,
  strokeWidth = 1.6,
}: {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
  fill?: boolean;
  strokeWidth?: number;
}) {
  const clean = values.filter((v) => Number.isFinite(v));
  if (!clean.length) return <div className="font-mono text-[11px] text-mist-600">—</div>;
  if (clean.length === 1) clean.push(clean[0]);
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const pad = 3;
  const points = clean.map((v, i) => {
    const x = pad + (i / (clean.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${pad},${height} ${line} ${(width - pad).toFixed(1)},${height}`;
  const gid = `spark-${color.replace(/[^a-z0-9]/gi, '')}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.3" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <polygon points={area} fill={`url(#${gid})`} />}
      <polyline points={line} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={points[points.length - 1][0]} cy={points[points.length - 1][1]} r="2.3" fill={color} />
    </svg>
  );
}

/* ----------------------------- Controls ----------------------------- */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
  size = 'md',
}: {
  options: Array<{ value: T; label: ReactNode; title?: string }>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={cn('inline-flex items-center gap-0.5 rounded-lg border border-line bg-abyss-925/80 p-0.5', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title}
          onClick={() => onChange(option.value)}
          className={cn(
            'rounded-[7px] font-medium transition-colors whitespace-nowrap',
            size === 'sm' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-[12px]',
            value === option.value
              ? 'bg-abyss-700 text-mist-50 shadow-[var(--shadow-control)]'
              : 'text-mist-500 hover:text-mist-200',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Pagination({
  page,
  pages,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  if (pages <= 1) {
    return (
      <div className="flex items-center justify-between px-4 py-3 text-[11.5px] text-mist-500">
        <span>
          <span className="nums font-mono text-mist-300">{fmtInt(total)}</span> resultados
        </span>
      </div>
    );
  }
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const numbers: number[] = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, page + 2);
  for (let i = start; i <= end; i++) numbers.push(i);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="text-[11.5px] text-mist-500">
        Mostrando <span className="nums font-mono text-mist-200">{fmtInt(from)}–{fmtInt(to)}</span> de{' '}
        <span className="nums font-mono text-mist-200">{fmtInt(total)}</span>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" className="btn btn-xs btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="h-3.5 w-3.5" /> Anterior
        </button>
        {start > 1 && (
          <>
            <button type="button" className="btn btn-xs btn-ghost nums font-mono" onClick={() => onPage(1)}>
              1
            </button>
            {start > 2 && <span className="px-1 text-mist-600">…</span>}
          </>
        )}
        {numbers.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onPage(n)}
            className={cn(
              'h-7 min-w-7 rounded-md px-2 font-mono text-[11px] transition-colors',
              n === page
                ? 'border border-signal/40 bg-signal/10 text-signal-bright'
                : 'text-mist-400 hover:bg-abyss-700 hover:text-mist-100',
            )}
          >
            {n}
          </button>
        ))}
        {end < pages && (
          <>
            {end < pages - 1 && <span className="px-1 text-mist-600">…</span>}
            <button type="button" className="btn btn-xs btn-ghost nums font-mono" onClick={() => onPage(pages)}>
              {pages}
            </button>
          </>
        )}
        <button type="button" className="btn btn-xs btn-ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Siguiente <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function CopyButton({ text, label = 'Copiar', className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      title={label}
      className={cn('btn btn-xs btn-ghost !px-1.5', className)}
      onClick={(event) => {
        event.stopPropagation();
        navigator.clipboard?.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-pos" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

/* ------------------------------ Stat card --------------------------- */

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  delta,
  tone = 'default',
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  delta?: number | null;
  tone?: 'default' | 'signal' | 'amber' | 'violet' | 'neg';
  className?: string;
}) {
  const toneRing: Record<string, string> = {
    default: 'text-mist-400',
    signal: 'text-signal',
    amber: 'text-amber',
    violet: 'text-violet',
    neg: 'text-neg',
  };
  return (
    <div className={cn('panel group relative overflow-hidden p-4', className)}>
      <div className="flex items-start justify-between gap-2">
        <div className="label">{label}</div>
        {Icon && <Icon className={cn('h-3.5 w-3.5 opacity-70', toneRing[tone])} strokeWidth={1.8} />}
      </div>
      <div className="nums mt-2.5 font-mono text-[24px] font-semibold leading-none tracking-[-0.01em] text-mist-50">{value}</div>
      <div className="mt-2.5 flex min-h-[18px] flex-wrap items-center gap-2 text-[11.5px] text-mist-500">
        {delta !== undefined && <Delta value={delta} />}
        {sub && <span className="leading-snug">{sub}</span>}
      </div>
    </div>
  );
}

export function InlineStat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-abyss-925/50 px-3.5 py-3">
      <div className="label">{label}</div>
      <div className="nums mt-1.5 font-mono text-[17px] font-semibold leading-tight text-mist-50">{value}</div>
      {hint && <div className="mt-1 text-[11px] leading-snug text-mist-500">{hint}</div>}
    </div>
  );
}

export function KpiRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-2 gap-3 xl:grid-cols-4', className)}>{children}</div>;
}

export function ProgressBar({
  value,
  color = 'var(--chart-blue)',
  className,
}: {
  value: number;
  color?: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-abyss-700', className)}>
      <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="label mb-1">{label}</div>
      <div className="break-words text-[12.5px] leading-relaxed text-mist-200">{children}</div>
    </div>
  );
}

export function ScoreText({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) return <span className="text-mist-600">—</span>;
  return <span className="nums font-mono text-mist-100">{fmtDec(score, 0)}</span>;
}
