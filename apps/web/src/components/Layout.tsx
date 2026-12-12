import {
  BarChart3,
  Bell,
  Gamepad2,
  History,
  Landmark,
  LayoutGrid,
  LogOut,
  Monitor,
  Package,
  PlugZap,
  Settings,
  Swords,
  Tags,
  Truck,
  UserCog,
  Users,
  Wallet,
  Smartphone,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router";
import { useAddons, useCash, useConsoleTypes, useCustomers, useGames, useProducts, useRealtime, useSettings } from "../lib/queries";
import { useAuth } from "../lib/session";
import { unlockAudio } from "../lib/sound";
import { isNative, setupNotifications } from "../lib/native";
import { AlertWatcher } from "./AlertWatcher";
import { SyncStatus, UpdateBanner } from "./SyncStatus";
import { cn } from "./ui";

const main = [
  { to: "/", label: "Painel", icon: LayoutGrid, end: true },
  { to: "/caixa", label: "Caixa", icon: Wallet },
  { to: "/clientes", label: "Clientes", icon: Users },
  { to: "/historico", label: "Histórico", icon: History },
];

const manage = [
  { to: "/dashboard", label: "Dashboard", icon: BarChart3 },
  { to: "/financeiro", label: "Financeiro", icon: Landmark },
  { to: "/estoque", label: "Estoque", icon: Package },
];

const admin = [
  { to: "/cadastros/consoles", label: "Consoles e preços", icon: Gamepad2 },
  { to: "/cadastros/tvs", label: "TVs", icon: Monitor },
  { to: "/cadastros/jogos", label: "Jogos", icon: Swords },
  { to: "/cadastros/adicionais", label: "Adicionais", icon: PlugZap },
  { to: "/cadastros/fornecedores", label: "Fornecedores", icon: Truck },
  { to: "/cadastros/categorias", label: "Categorias financeiras", icon: Tags },
  { to: "/cadastros/usuarios", label: "Usuários", icon: UserCog },
  { to: "/cadastros/configuracoes", label: "Configurações", icon: Settings },
];

function Item({ to, label, icon: Icon, end }: { to: string; label: string; icon: typeof Bell; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
          isActive ? "bg-brand/20 text-white" : "text-slate-400 hover:bg-panel-2 hover:text-slate-200",
        )
      }
    >
      <Icon className="size-5 shrink-0" />
      {label}
    </NavLink>
  );
}

export function Layout() {
  const { user, logout, isManager } = useAuth();
  const online = useRealtime();
  // Deixa no aparelho tudo o que o balcão usa, para funcionar mesmo se a internet cair.
  useProducts();
  useAddons();
  useGames();
  useCustomers();
  useConsoleTypes();
  useSettings();
  useCash();
  const [notifPerm, setNotifPerm] = useState(() => ("Notification" in window ? Notification.permission : "denied"));

  // No app Android: pede permissão de notificação logo ao entrar.
  useEffect(() => {
    void setupNotifications();
  }, []);

  // Libera o som no primeiro toque (exigência dos navegadores).
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 flex-col overflow-y-auto border-r border-line bg-panel p-3 lg:flex">
        <div className="mb-6 flex items-center gap-2 px-2 pt-2">
          <div className="grid size-9 place-items-center rounded-xl bg-brand">
            <Gamepad2 className="size-5" />
          </div>
          <div>
            <div className="font-bold leading-tight">Ação Games</div>
            <div className="text-xs text-muted">{user?.name}</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1">
          {main.map((i) => (
            <Item key={i.to} {...i} />
          ))}
        </nav>
        {isManager && (
          <>
            <div className="mb-1 mt-6 px-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Gestão</div>
            <nav className="flex flex-col gap-1">
              {manage.map((i) => (
                <Item key={i.to} {...i} />
              ))}
            </nav>
            <div className="mb-1 mt-6 px-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Cadastros</div>
            <nav className="flex flex-col gap-1">
              {admin.map((i) => (
                <Item key={i.to} {...i} />
              ))}
            </nav>
          </>
        )}
        <div className="mt-auto flex flex-col gap-1">
          {!isNative && (
            <a href="/app/download" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-400 hover:bg-panel-2">
              <Smartphone className="size-5" /> Baixar app Android
            </a>
          )}
          {!isNative && notifPerm === "default" && (
            <button
              onClick={() => Notification.requestPermission().then(setNotifPerm)}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-amber-300 hover:bg-panel-2"
            >
              <Bell className="size-5" /> Ativar notificações
            </button>
          )}
          <button onClick={logout} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-400 hover:bg-panel-2">
            <LogOut className="size-5" /> Sair
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <UpdateBanner />
        <SyncStatus online={online} />
        <main className="flex-1 overflow-y-auto p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <Outlet />
        </main>
        {/* Navegação inferior no celular */}
        <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-panel/95 px-[env(safe-area-inset-left)] pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          {[...main, ...(isManager ? [{ to: "/cadastros", label: "Gestão", icon: Settings }] : [])].map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cn("flex flex-1 flex-col items-center gap-1 py-2.5 text-xs", isActive ? "text-brand-2" : "text-slate-400")}
            >
              <Icon className="size-5" />
              {label}
            </NavLink>
          ))}
          <button onClick={logout} className="flex flex-1 flex-col items-center gap-1 py-2.5 text-xs text-slate-400">
            <LogOut className="size-5" /> Sair
          </button>
        </nav>
      </div>
      <AlertWatcher />
    </div>
  );
}

/** Índice dos cadastros (usado no celular). */
export function AdminIndex() {
  return (
    <div className="grid gap-2">
      <h1 className="mb-1 text-2xl font-bold">Gestão</h1>
      {manage.map((i) => (
        <Item key={i.to} {...i} />
      ))}
      <h2 className="mb-1 mt-4 text-lg font-semibold">Cadastros</h2>
      {admin.map((i) => (
        <Item key={i.to} {...i} />
      ))}
    </div>
  );
}
