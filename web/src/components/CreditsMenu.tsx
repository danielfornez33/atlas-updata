import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarClock, Coins, ExternalLink, Info, RefreshCw } from 'lucide-react';
import { useCredits } from '../context/CreditsContext';
import { useAuth } from '../context/AuthContext';
import { useClickOutside } from '../lib/hooks';
import { cn, fmtDate, fmtInt, timeAgo } from '../lib/format';
import { PREMIUM_SHORT } from '../lib/credits';
import type { PremiumField } from '../lib/types';
import { ProgressBar } from './ui';

const TX_LABELS: Record<string, string> = {
  reveal: 'Revelación',
  grant: 'Bonificación',
  plan: 'Plan',
  reset: 'Reinicio de ciclo',
  export: 'Exportación',
};

export function CreditsMenu() {
  const { wallet, loading, error, reload } = useCredits();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const canBilling = can(['admin.billing.view', 'admin.billing.manage']);

  const remaining = wallet?.credits.remaining ?? 0;
  const total = (wallet?.credits.included ?? 0) + (wallet?.credits.bonus ?? 0);
  const used = wallet?.credits.used ?? 0;
  const pctUsed = total > 0 ? Math.min(100, (used / total) * 100) : 0;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={wallet ? `Plan ${wallet.plan.name} · ${remaining} créditos disponibles en la bolsa de la droguería` : 'Créditos'}
        className={cn(
          'flex h-8 items-center gap-1.5 rounded-md border border-line bg-abyss-800/70 px-2 text-[11.5px] font-semibold text-mist-100 transition-colors hover:border-line-bright hover:bg-abyss-750',
          open && 'border-line-bright bg-abyss-750',
        )}
      >
        <Coins className="h-3.5 w-3.5 text-amber" />
        <span className="nums">{loading && !wallet ? '…' : fmtInt(remaining)}</span>
        <span className="hidden text-[10.5px] font-medium text-mist-500 xl:inline">créditos</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Mis créditos"
          className="animate-fade-up absolute right-0 top-[calc(100%+6px)] z-50 w-[340px] max-w-[calc(100vw-24px)] rounded-lg border border-line-strong bg-abyss-850/98 shadow-[var(--shadow-flyout)] backdrop-blur-xl"
        >
          {!wallet ? (
            <div className="flex items-center gap-2 px-4 py-5 text-[12px] text-mist-500">
              {error ? <AlertTriangle className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              {error ?? 'Cargando bolsa de créditos de la droguería…'}
            </div>
          ) : (
            <>
              <div className="border-b border-line px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-signal">Plan {wallet.plan.name} · bolsa compartida</div>
                    <div className="mt-0.5 text-[10px] text-mist-500">La droguería paga la plataforma y los créditos; los vendedores no pagan.</div>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span className="nums text-[26px] font-semibold leading-none text-mist-50">{fmtInt(remaining)}</span>
                      <span className="text-[11.5px] text-mist-500">créditos disponibles</span>
                    </div>
                  </div>
                  <span className="rounded-md border border-line bg-abyss-900 px-2 py-1 text-[10.5px] font-semibold text-mist-400">
                    ${wallet.plan.priceUsd}/mes
                  </span>
                </div>
                <div className="mt-3">
                  <ProgressBar value={pctUsed} color={pctUsed >= 90 ? 'var(--chart-red)' : pctUsed >= 70 ? 'var(--chart-gold)' : 'var(--chart-blue)'} />
                  <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-mist-500">
                    <span>
                      {fmtInt(used)} usados de {fmtInt(total)} ({fmtInt(wallet.credits.included)} plan
                      {wallet.credits.bonus > 0 ? ` + ${fmtInt(wallet.credits.bonus)} bono` : ''})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="h-3 w-3" /> renueva {fmtDate(wallet.period.end)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 border-b border-line px-4 py-3 text-center">
                <div>
                  <div className="label !text-[10px]">Revelaciones hoy</div>
                  <div className="nums mt-1 text-[13px] font-semibold text-mist-100">
                    {wallet.today.reveals}
                    <span className="text-[10.5px] font-normal text-mist-500"> / {wallet.limits.dailyRevealLimit}</span>
                  </div>
                </div>
                <div>
                  <div className="label !text-[10px]">Catálogo hoy</div>
                  <div className="nums mt-1 text-[13px] font-semibold text-mist-100">
                    {fmtInt(wallet.today.catalogRows)}
                    <span className="text-[10.5px] font-normal text-mist-500"> / {fmtInt(wallet.limits.dailyCatalogRows)}</span>
                  </div>
                </div>
                <div>
                  <div className="label !text-[10px]">Exportado hoy</div>
                  <div className="nums mt-1 text-[13px] font-semibold text-mist-100">
                    {fmtInt(wallet.today.exportRows)}
                    <span className="text-[10.5px] font-normal text-mist-500"> / {fmtInt(wallet.limits.dailyExportRows)}</span>
                  </div>
                </div>
              </div>

              <div className="border-b border-line px-4 py-3">
                <div className="label mb-2">Costo por dato premium</div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11.5px]">
                  {(Object.keys(PREMIUM_SHORT) as PremiumField[]).map((field) => (
                    <div key={field} className="flex items-center justify-between gap-2">
                      <span className="text-mist-400">{PREMIUM_SHORT[field]}</span>
                      <span className="nums font-semibold text-mist-100">{wallet.costs[field]} créd.</span>
                    </div>
                  ))}
                  <div className="col-span-2 flex items-center justify-between gap-2 border-t border-line pt-1.5">
                    <span className="text-mist-300">Ficha completa (pack)</span>
                    <span className="nums font-semibold text-amber">{wallet.costs.pack} créd.</span>
                  </div>
                </div>
                <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-mist-500">
                  <Info className="mt-0.5 h-3 w-3 shrink-0" />
                  Cada dato se cobra una sola vez para la droguería y queda desbloqueado para todo el equipo. Los campos sin
                  información no consumen créditos. Los datos de visitadores médicos cuestan ×{wallet.costMultipliers?.visitadoresMedicos ?? 2}.
                </p>
              </div>

              <div className="px-4 py-3">
                <div className="label mb-2">Movimientos recientes</div>
                {wallet.transactions.length === 0 ? (
                  <div className="text-[11.5px] text-mist-500">Aún no hay movimientos de créditos de la droguería.</div>
                ) : (
                  <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                    {wallet.transactions.slice(0, 8).map((tx) => (
                      <div key={tx.id} className="flex items-start justify-between gap-2 text-[11px]">
                        <div className="min-w-0">
                          <div className="truncate text-mist-300">{tx.detail}</div>
                          <div className="text-[10px] text-mist-600">
                            {TX_LABELS[tx.type] ?? tx.type} · {timeAgo(tx.at)}
                          </div>
                        </div>
                        <span
                          className={cn(
                            'nums shrink-0 font-semibold',
                            tx.credits > 0 ? 'text-pos' : tx.credits < 0 ? 'text-neg' : 'text-mist-500',
                          )}
                        >
                          {tx.credits > 0 ? '+' : ''}
                          {tx.credits !== 0 ? tx.credits : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5">
                <button type="button" className="btn btn-xs btn-ghost" onClick={() => void reload()}>
                  <RefreshCw className="h-3 w-3" /> Actualizar
                </button>
                {canBilling ? (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost text-signal"
                    onClick={() => {
                      setOpen(false);
                      navigate('/admin?tab=credits');
                    }}
                  >
                    Gestionar créditos <ExternalLink className="h-3 w-3" />
                  </button>
                ) : (
                  <span className="text-[10.5px] text-mist-500">Solicita recargas a un administrador</span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
