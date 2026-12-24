import { useId } from 'react';
import { cn } from '../lib/format';

/** Marca gráfica de Updata (hoja/gota con vacío circular). */
export function UpdataMark({ className }: { className?: string }) {
  const gradientId = `updata-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg viewBox="0 0 280 368" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="90" y1="10" x2="220" y2="360" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#86ff63" />
          <stop offset="0.42" stopColor="#4ce829" />
          <stop offset="0.78" stopColor="#35d91f" />
          <stop offset="1" stopColor="#23bd12" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${gradientId})`}
        fillRule="evenodd"
        clipRule="evenodd"
        d="M100 8C138 50 208 102 254.9 167.2A126 126 0 1 1 70.4 134.7C64 98 78 44 100 8ZM224 234A76 76 0 1 0 72 234A76 76 0 1 0 224 234Z"
      />
    </svg>
  );
}

/**
 * Lockup de marca Updata: símbolo + wordmark + tagline.
 * `collapsed` oculta el texto en escritorio cuando el sidebar está colapsado.
 */
export function UpdataLogo({
  collapsed = false,
  size = 'md',
  showTagline = true,
  markSrc,
  className,
}: {
  collapsed?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  /** Imagen del icono (se usa sin filtros ni modificaciones). Si se omite, usa el SVG de marca. */
  markSrc?: string;
  className?: string;
}) {
  const wordClass = size === 'lg' ? 'text-[28px]' : size === 'md' ? 'text-[22px]' : 'text-[19px]';
  const tagClass = size === 'lg' ? 'text-[9.5px]' : 'text-[8px]';
  const markSizeClass = size === 'lg' ? 'h-12 w-auto' : size === 'md' ? 'h-10 w-auto' : 'h-9 w-auto';
  return (
    <span className={cn('flex min-w-0 items-center gap-2.5', className)}>
      {markSrc ? (
        <img
          src={markSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={cn('shrink-0 select-none object-contain', markSizeClass)}
        />
      ) : (
        <UpdataMark
          className={cn(
            'shrink-0 drop-shadow-[0_0_9px_rgba(76,232,41,0.32)]',
            size === 'lg' ? 'h-12 w-[36px]' : size === 'md' ? 'h-10 w-[31px]' : 'h-9 w-[27px]',
          )}
        />
      )}
      <span className={cn('min-w-0 leading-none', collapsed && 'lg:hidden')}>
        <span className={cn('block font-extrabold tracking-[-0.035em] text-mist-50', wordClass)}>Updata</span>
        {showTagline && (
          <span
            className={cn(
              'mt-1 block whitespace-nowrap font-semibold uppercase leading-none text-mist-500',
              tagClass,
            )}
            style={{ letterSpacing: '0.085em' }}
          >
            Datos · Análisis · Asesoría
          </span>
        )}
      </span>
    </span>
  );
}
