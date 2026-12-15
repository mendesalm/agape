import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Login } from './pages/Login';
import { Landing } from './pages/Landing';
import { Layout } from './components/Layout';
import { useWakeLock } from './hooks/useWakeLock';

const HubInicialLoja = lazy(() => import('./pages/HubInicialLoja').then((m) => ({ default: m.HubInicialLoja })));
const PainelGerencia = lazy(() => import('./pages/PainelGerencia').then((m) => ({ default: m.PainelGerencia })));
const GerenteAdministrativo = lazy(() =>
  import('./pages/GerenteAdministrativo').then((m) => ({ default: m.GerenteAdministrativo }))
);
const GerenteLogistica = lazy(() =>
  import('./pages/GerenteLogistica').then((m) => ({ default: m.GerenteLogistica }))
);
const Comandas = lazy(() => import('./pages/Comandas').then((m) => ({ default: m.Comandas })));
const PortalCliente = lazy(() => import('./pages/PortalCliente').then((m) => ({ default: m.PortalCliente })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Auditoria = lazy(() => import('./pages/Auditoria').then((m) => ({ default: m.Auditoria })));
const Instancias = lazy(() => import('./pages/Instancias').then((m) => ({ default: m.Instancias })));
const CatalogoGlobalAdmin = lazy(() =>
  import('./pages/CatalogoGlobalAdmin').then((m) => ({ default: m.CatalogoGlobalAdmin }))
);
const EquipeTaverna = lazy(() =>
  import('./pages/EquipeTaverna').then((m) => ({ default: m.EquipeTaverna }))
);

const ProtectedRoute = ({ children }: { children: ReactNode }) => {
  const token = localStorage.getItem('bipfy_token') || localStorage.getItem('barix_token');
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const PageLoader = () => (
  <div className="min-h-[60vh] flex items-center justify-center text-xs font-mono uppercase tracking-widest text-emerald-400 animate-pulse">
    Carregando módulo...
  </div>
);

export default function App() {
  useWakeLock(true);

  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />

          {/* Rota Protegida com Layout */}
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<HubInicialLoja />} />
            <Route path="hub" element={<HubInicialLoja />} />
            <Route path="gerencia" element={<PainelGerencia />} />
            <Route path="gerencia/administrativo" element={<GerenteAdministrativo />} />
            <Route path="gerencia/logistica" element={<GerenteLogistica />} />
            <Route path="financeiro" element={<GerenteAdministrativo />} />
            <Route path="logistica" element={<GerenteLogistica />} />
            <Route path="produtos" element={<GerenteLogistica />} />
            <Route path="comandas" element={<Comandas />} />
            <Route path="cliente" element={<PortalCliente />} />
            <Route path="portal-cliente" element={<PortalCliente />} />
            <Route path="auditoria" element={<Auditoria />} />
            <Route path="equipe" element={<EquipeTaverna />} />
            <Route path="instancias" element={<Instancias />} />
            <Route path="catalogo-global" element={<CatalogoGlobalAdmin />} />
            <Route path="catalogo-mestre" element={<CatalogoGlobalAdmin />} />
            <Route path="dashboard" element={<Dashboard />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
