import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { AdminIndex, Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import "./index.css";
import { AuthProvider, useAuth } from "./lib/session";
import { AddonsPage, ConsoleTypesPage, GamesPage, ProductsPage, StationsPage } from "./pages/admin/pages";
import { SettingsPage, UsersPage } from "./pages/admin/UsersSettings";
import { BoardPage } from "./pages/Board";
import { CashPage } from "./pages/Cash";
import { CustomersPage } from "./pages/Customers";
import { HistoryPage } from "./pages/History";
import { LoginPage } from "./pages/Login";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: true } },
});

function ManagerOnly({ children }: { children: ReactNode }) {
  const { isManager } = useAuth();
  return isManager ? children : <Navigate to="/" replace />;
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
        <Route path="cadastros/produtos" element={<ManagerOnly><ProductsPage /></ManagerOnly>} />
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
          <Toaster theme="dark" position="top-right" richColors closeButton />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
