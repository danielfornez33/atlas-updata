import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { AppProvider } from './context/AppContext';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CreditsProvider } from './context/CreditsContext';
import { AppShell } from './components/AppShell';
import { LoginPage } from './components/LoginPage';
import { ForbiddenView, RequirePermission, firstAllowedPath } from './components/RequirePermission';
import { EmptyState, Spinner } from './components/ui';
import TerminalPage from './pages/Terminal';
import DirectorioPage from './pages/Directorio';
import EmpresaPerfilPage from './pages/EmpresaPerfil';
import ScreenerPage from './pages/Screener';
import MapaRedPage from './pages/MapaRed';
import OportunidadesPage from './pages/Oportunidades';
import RiesgoPage from './pages/Riesgo';
import ComparadorPage from './pages/Comparador';
import CrmPage from './pages/Crm';
import MiDiaPage from './pages/MiDia';
import PedidosPage from './pages/Pedidos';
import InteligenciaNegocioPage from './pages/InteligenciaNegocio';
import MonitorProductosPage from './pages/MonitorProductos';
import CampoPage from './pages/Campo';
import DrogueriaPage from './pages/Drogueria';
import GerenciaPage from './pages/Gerencia';
import VisitadoresPage from './pages/Visitadores';
import AlertasPage from './pages/Alertas';
import EnviosPage from './pages/Envios';
import DatosPage from './pages/Datos';
import AdminPage from './pages/Admin';

function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="panel mt-6">
      <EmptyState
        icon={Compass}
        title="Esta vista no existe"
        description="La ruta solicitada no está disponible en Updata. Usa la búsqueda global (Ctrl/⌘ + K) o vuelve a la terminal de mercado."
        action={
          <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/')}>
            Ir a la terminal
          </button>
        }
        className="!py-24"
      />
    </div>
  );
}

function HomeRoute() {
  const { can } = useAuth();
  if (can('dashboard.view')) return <TerminalPage />;
  const fallback = firstAllowedPath(can);
  if (fallback && fallback !== '/') return <Navigate to={fallback} replace />;
  return <ForbiddenView permission="dashboard.view" />;
}

function AuthGate() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="app-canvas flex h-full flex-col items-center justify-center gap-3 text-mist-500">
        <Spinner className="h-5 w-5" />
        <span className="text-[12.5px]">Comprobando sesión…</span>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <AppProvider>
      <CreditsProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomeRoute />} />
          <Route path="screener" element={<RequirePermission permission="screener.view"><ScreenerPage /></RequirePermission>} />
          <Route path="red" element={<RequirePermission permission="network.view"><MapaRedPage /></RequirePermission>} />
          <Route path="empresas" element={<RequirePermission permission="directory.view"><DirectorioPage /></RequirePermission>} />
          <Route path="empresas/:cod" element={<RequirePermission permission="companies.view"><EmpresaPerfilPage /></RequirePermission>} />
          <Route path="oportunidades" element={<RequirePermission permission="opportunities.view"><OportunidadesPage /></RequirePermission>} />
          <Route path="drogueria" element={<RequirePermission permission="opportunities.view"><DrogueriaPage /></RequirePermission>} />
          <Route path="visitadores" element={<RequirePermission permission="opportunities.view"><VisitadoresPage /></RequirePermission>} />
          <Route path="gerencia" element={<RequirePermission permission="crm.view_all"><GerenciaPage /></RequirePermission>} />
          <Route path="riesgo" element={<RequirePermission permission="risk.view"><RiesgoPage /></RequirePermission>} />
          <Route path="comparador" element={<RequirePermission permission="compare.view"><ComparadorPage /></RequirePermission>} />
          <Route path="mi-dia" element={<RequirePermission permission={['crm.view', 'crm.manage', 'field.view', 'field.manage', 'field.supervise']}><MiDiaPage /></RequirePermission>} />
          <Route path="crm" element={<RequirePermission permission={['crm.view', 'crm.manage']}><CrmPage /></RequirePermission>} />
          <Route path="campo" element={<RequirePermission permission={['field.view', 'field.manage', 'field.supervise']}><CampoPage /></RequirePermission>} />
          <Route path="pedidos" element={<RequirePermission permission={['field.view', 'field.manage', 'crm.view', 'crm.manage']}><PedidosPage /></RequirePermission>} />
          <Route path="listas" element={<Navigate to="/crm?tab=listas" replace />} />
          <Route path="alertas" element={<RequirePermission permission={['alerts.view', 'alerts.manage']}><AlertasPage /></RequirePermission>} />
          <Route path="envios" element={<RequirePermission permission="shipments.view"><EnviosPage /></RequirePermission>} />
          <Route path="datos" element={<RequirePermission permission="data.view"><DatosPage /></RequirePermission>} />
          <Route path="inteligencia-negocio" element={<RequirePermission permission="admin.bi.view"><InteligenciaNegocioPage /></RequirePermission>} />
          <Route path="monitor-productos" element={<RequirePermission permission="products.view"><MonitorProductosPage /></RequirePermission>} />
          <Route
            path="admin"
            element={
              <RequirePermission permission={['admin.users.view', 'admin.users.manage', 'admin.roles.manage', 'admin.audit.view', 'admin.credits.view', 'admin.credits.manage', 'admin.integrations.view', 'admin.integrations.manage']}>
                <AdminPage />
              </RequirePermission>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      </CreditsProvider>
    </AppProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <AuthGate />
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
