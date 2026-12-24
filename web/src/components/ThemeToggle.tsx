import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { cn } from '../lib/format';

const OPTIONS: Array<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Tema claro', icon: Sun },
  { value: 'dark', label: 'Tema oscuro', icon: Moon },
  { value: 'system', label: 'Tema del sistema', icon: Monitor },
];

export function ThemeToggle() {
  const { mode, setMode } = useTheme();

  return (
    <div
      role="group"
      aria-label="Tema de la interfaz"
      className="flex items-center gap-0.5 rounded-md border border-line bg-abyss-925/70 p-0.5"
    >
      {OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = mode === option.value;
        return (
          <button
            key={option.value}
            type="button"
            title={option.label}
            aria-label={option.label}
            aria-pressed={active}
            onClick={() => setMode(option.value)}
            className={cn(
              'flex h-6 w-6 items-center justify-center rounded-[4px] transition-colors',
              active
                ? 'bg-abyss-800 text-signal shadow-[var(--shadow-control)]'
                : 'text-mist-500 hover:bg-abyss-750 hover:text-mist-100',
            )}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={active ? 2.1 : 1.8} />
          </button>
        );
      })}
    </div>
  );
}
