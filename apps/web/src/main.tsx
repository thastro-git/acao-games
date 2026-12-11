import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, Suspense, lazy, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { AdminIndex, Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import "./index.css";
import { AuthProvider, useAuth } from "./lib/session";
import { AddonsPage, ConsoleTypesPage, FinanceCategoriesPage, GamesPage, StationsPage, SuppliersPage } from "./pages/admin/pages";
import { SettingsPage, UsersPage } from "./pages/admin/UsersSettings";
import { BoardPage } from "./pages/Board";
import { CashPage } from "./pages/Cash";
import { CustomersPage } from "./pages/Customers";
import { HistoryPage } from "./pages/History";
import { LoginPage } from "./pages/Login";
// Telas do gestor carregam sob demanda (o atendente não baixa esse código).
const DashboardPage = lazy(() => import("./pages/manager/Dashboard").then((m) => ({ default: m.DashboardPage })));
const FinancePage = lazy(() => import("./pages/manager/Finance").then((m) => ({ default: m.FinancePage })));
const StockPage = lazy(() => import("./pages/manager/Stock").then((m) => ({ default: m.StockPage })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: true } },
});

function ManagerOnly({ children }: { children: ReactNode }) {
  const { isManager } = useAuth();
  return isManager ? <Suspense fallback={<Spinner />}>{children}</Suspense> : <Navigate to="/" replace />;
}

function App() {
  const { user, loading } = useAuth();
  if (loading && !user) return <Spinner />;
  if (!user) return <LoginPage />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<BoardPage />} />
        <Route path="caixa" element={<CashPage />} />
        <Route path="clientes" element={<CustomersPage />} />
        <Route path="historico" element={<HistoryPage />} />
        <Route path="cadastros" element={<ManagerOnly><AdminIndex /></ManagerOnly>} />
        <Route path="cadastros/consoles" element={<ManagerOnly><ConsoleTypesPage /></ManagerOnly>} />
        <Route path="cadastros/tvs" element={<ManagerOnly><StationsPage /></ManagerOnly>} />
        <Route path="cadastros/jogos" element={<ManagerOnly><GamesPage /></ManagerOnly>} />
        <Route path="cadastros/adicionais" element={<ManagerOnly><AddonsPage /></ManagerOnly>} />
        <Route path="dashboard" element={<ManagerOnly><DashboardPage /></ManagerOnly>} />
        <Route path="financeiro" element={<ManagerOnly><FinancePage /></ManagerOnly>} />
        <Route path="estoque" element={<ManagerOnly><StockPage /></ManagerOnly>} />
        <Route path="cadastros/produtos" element={<Navigate to="/estoque" replace />} />
        <Route path="cadastros/fornecedores" element={<ManagerOnly><SuppliersPage /></ManagerOnly>} />
        <Route path="cadastros/categorias" element={<ManagerOnly><FinanceCategoriesPage /></ManagerOnly>} />
        <Route path="cadastros/usuarios" element={<ManagerOnly><UsersPage /></ManagerOnly>} />
        <Route path="cadastros/configuracoes" element={<ManagerOnly><SettingsPage /></ManagerOnly>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
          <Toaster theme="dark" position="top-center" richColors closeButton />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
