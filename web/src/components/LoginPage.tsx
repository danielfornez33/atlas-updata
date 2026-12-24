import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  BellRing,
  Building2,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../lib/format';
import { Spinner } from './ui';
import { ThemeToggle } from './ThemeToggle';
import { UpdataLogo } from './UpdataLogo';

const DEMO_ACCOUNTS = [
  {
    role: 'Superadministrador',
    name: 'Sofía Ramírez',
    email: 'admin@atlas.local',
    password: 'AtlasAdmin#2026',
    hint: 'Control total · usuarios, roles y auditoría',
  },
  {
    role: 'Gerente',
    name: 'Carlos Mendoza',
    email: 'gerente@atlas.local',
    password: 'AtlasDemo#2026',
    hint: 'Todos los módulos de negocio y exportaciones',
  },
  {
    role: 'Supervisor de ventas',
    name: 'Laura Gómez',
    email: 'supervisor@atlas.local',
    password: 'AtlasDemo#2026',
    hint: 'Mercado, oportunidades, riesgo y operación',
  },
  {
    role: 'Vendedor',
    name: 'Diego Pérez',
    email: 'vendedor@atlas.local',
    password: 'AtlasDemo#2026',
    hint: 'Directorio, fichas, oportunidades, CRM y alertas',
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Ingresa tu email y contraseña.');
      return;
    }
    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="app-canvas h-full overflow-y-auto pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-full w-full max-w-[1240px] flex-col px-4 py-4 sm:px-5 sm:py-5 lg:px-8">
        <header className="flex items-center justify-between gap-3">
          <UpdataLogo size="md" markSrc="/updata-sidebar-icon.png" className="min-w-0" />
          <ThemeToggle />
        </header>

        <div className="grid flex-1 items-center gap-5 py-5 sm:gap-8 sm:py-8 lg:grid-cols-[minmax(0,1fr)_440px] lg:py-10">
          {/* Presentación */}
          <section className="hidden lg:block">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-line bg-abyss-800/70 px-3 py-1 text-[11.5px] font-medium text-mist-400">
              <ShieldCheck className="h-3.5 w-3.5 text-signal" />
              Plataforma SaaS con accesos por rol
            </div>
            <h1 className="max-w-xl text-[34px] font-semibold leading-[1.12] tracking-[-0.02em] text-mist-50">
              Inteligencia comercial farmacéutica, <span className="text-signal">en un solo lugar.</span>
            </h1>
            <p className="mt-4 max-w-lg text-[13.5px] leading-relaxed text-mist-500">
              Vende más y cobra más rápido: descubre farmacias con oportunidad, organiza tu rutero y controla cartera,
              inventario y equipo comercial con datos de mercado.
            </p>

            <div className="mt-8 grid max-w-xl grid-cols-2 gap-3">
              {[
                { icon: Building2, title: 'Directorio y CRM', text: 'Catálogo de empresas, listas de prospección, pipeline y notas.' },
                { icon: BarChart3, title: 'Terminal de mercado', text: 'KPIs, rankings, screener, scoring y comparador de cuentas.' },
                { icon: BellRing, title: 'Oportunidades y riesgo', text: 'Prospección por zona, share of wallet, churn y alertas.' },
                { icon: Users, title: 'Equipos y permisos', text: 'Roles de superadministrador, gerente, supervisor y vendedor.' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="panel p-3.5">
                    <span className="mb-2 flex h-7 w-7 items-center justify-center rounded-md bg-signal/10 text-signal">
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
                    </span>
                    <div className="text-[12.5px] font-semibold text-mist-100">{item.title}</div>
                    <div className="mt-1 text-[11.5px] leading-snug text-mist-500">{item.text}</div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Formulario */}
          <section className="panel w-full p-4 sm:p-6">
            <div className="mb-5">
              <div className="text-[11.5px] font-semibold text-signal">Acceso corporativo</div>
              <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Inicia sesión</h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist-500">
                Usa tu cuenta para acceder a los módulos habilitados para tu rol.
              </p>
            </div>

            <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="label mb-1.5 block">
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    id="login-email"
                    type="email"
                    className="input !pl-9"
                    placeholder="nombre@empresa.com"
                    autoComplete="username"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="label mb-1.5 block">
                  Contraseña
                </label>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    className="input !pl-9 !pr-10"
                    placeholder="Tu contraseña"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-mist-500 hover:bg-abyss-750 hover:text-mist-100"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {error && (
                <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2.5 text-[12px] leading-relaxed text-rose-300">
                  {error}
                </div>
              )}

              <button type="submit" className="btn btn-primary w-full" disabled={submitting}>
                {submitting ? <Spinner className="h-4 w-4 !text-[#062004]" /> : null}
                {submitting ? 'Verificando acceso…' : 'Iniciar sesión'}
                {!submitting && <ArrowRight className="h-3.5 w-3.5" />}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <span className="h-px flex-1 bg-line" />
              <span className="text-[11px] font-medium text-mist-500">Cuentas de demostración</span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(account.password);
                    setError(null);
                  }}
                  title={`Cargar credenciales de ${account.name}`}
                  className="group rounded-lg border border-line bg-abyss-925/50 p-3 text-left transition-colors hover:border-line-bright hover:bg-abyss-750/70"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-mist-100">{account.role}</span>
                    <UserCog className="h-3.5 w-3.5 text-mist-500 group-hover:text-signal" />
                  </div>
                  <div className="mt-0.5 text-[11px] text-mist-500">{account.name}</div>
                  <div className="mt-1.5 font-mono text-[10px] text-mist-400">{account.email}</div>
                  <div className="mt-0.5 text-[10px] leading-snug text-mist-600">{account.hint}</div>
                </button>
              ))}
            </div>

            <p className="mt-4 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-mist-500">
              <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0 text-pos" />
              Pulsa una cuenta para cargar sus credenciales y luego inicia sesión. Las cuentas demo usan contraseñas conocidas:
              cámbialas o crea tus propios usuarios desde Administración.
            </p>
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-[10.5px] text-mist-600">
          <span>Updata · Datos · Análisis · Asesoría</span>
          <span>Acceso exclusivo para cuentas autorizadas</span>
        </footer>
      </div>
    </div>
  );
}
