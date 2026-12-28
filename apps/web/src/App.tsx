/**
 * @file Application shell: hash router, navigation (permission-aware), warehouse selector for
 * admins, and the step-up MFA dialog.
 * @module web
 *
 * Layouts share the shell (ADR-0037/0038): the ERP level for administrators (home with the module
 * menu and dashboard, plus company administration) and one per module (Armazém, Vendas when
 * enabled). Staff see the modules their permissions allow and switch between them in the sidebar.
 *
 * Hiding navigation items is a usability aid only — the API enforces every permission and
 * warehouse scope server-side.
 */
import { type ComponentType, lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ChartColumn,
  ChevronRight,
  ChevronLeft,
  CarFront,
  ClipboardCheck,
  History,
  House,
  Layers,
  LogOut,
  type LucideIcon,
  Network,
  Package,
  PackageSearch,
  Percent,
  Recycle,
  RefreshCw,
  ReceiptText,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Tag,
  Truck,
  Undo2,
  UserRound,
  Users,
  Warehouse,
} from 'lucide-react';
import { Logo } from './components/Logo';
import { api } from './api';
import { Button, Field, Form, Loading } from './components/ui';
import { AccountPage } from './pages/Account';
import { AdminPage, AuditPage, SecurityPage } from './pages/Admin';
import { EnrollmentPage, LoginPage, ResetPasswordPage } from './pages/Auth';
import { HomePage } from './pages/Home';
import { useSession } from './session';

/** A page from a module chunk, fetched the first time it is shown. */
function lazyPage<M extends Record<string, ComponentType>>(load: () => Promise<M>, name: keyof M) {
  return lazy(async () => ({ default: (await load())[name]! }));
}
const wms = () => import('./pages/wms-pages');
const sales = () => import('./pages/sales-pages');
const InboundPage = lazyPage(wms, 'InboundPage');
const PutawayPage = lazyPage(wms, 'PutawayPage');
const CountsPage = lazyPage(wms, 'CountsPage');
const ReplenishmentPage = lazyPage(wms, 'ReplenishmentPage');
const ReturnsPage = lazyPage(wms, 'ReturnsPage');
const TransfersPage = lazyPage(wms, 'TransfersPage');
const OutboundPage = lazyPage(wms, 'OutboundPage');
const CorrectionsPage = lazyPage(wms, 'CorrectionsPage');
const ReportsPage = lazyPage(wms, 'ReportsPage');
const LabelsPage = lazyPage(wms, 'LabelsPage');
const SkusPage = lazyPage(wms, 'SkusPage');
const StockPage = lazyPage(wms, 'StockPage');
const StructurePage = lazyPage(wms, 'StructurePage');
const CustomersPage = lazyPage(sales, 'CustomersPage');
const PriceTablesPage = lazyPage(sales, 'PriceTablesPage');
const CoresPage = lazyPage(sales, 'CoresPage');
const IdentificationPage = lazyPage(sales, 'IdentificationPage');
const PartsSearchPage = lazyPage(sales, 'PartsSearchPage');
const SalesSettingsPage = lazyPage(sales, 'SalesSettingsPage');
const SalesOrdersPage = lazyPage(sales, 'SalesOrdersPage');

interface RouteDef {
  path: string;
  /** Navigation icon (decorative; the label names the screen). */
  icon: LucideIcon;
  label: string;
  /** Layout the screen belongs to: the ERP level (administrators) or a module. */
  module: 'erp' | 'wms' | 'sales';
  /** Navigation section; routes without one (the account) live in the user block. */
  group?: 'Geral' | 'Empresa' | 'Vendas' | 'Stock' | 'Operações' | 'Análise' | 'Configuração';
  perm?: string;
  admin?: boolean;
  render: () => ReactNode;
}

/** Order of the navigation sections. */
const NAV_GROUPS = ['Geral', 'Empresa', 'Vendas', 'Stock', 'Operações', 'Análise', 'Configuração'] as const;

/** Business modules: name, home screen and the permission that opens it. */
const MODULES = [
  { id: 'wms', label: 'Armazém', logo: 'ERP · ARMAZÉM', href: '#/stock', perm: 'wms.view', icon: Warehouse },
  { id: 'sales', label: 'Vendas', logo: 'ERP · VENDAS', href: '#/vendas', perm: 'sales.view', icon: ShoppingCart },
] as const;

// The first visible route is the landing screen: the home for administrators, Stock for staff.
const ROUTES: RouteDef[] = [
  { path: '/', icon: House, module: 'erp', group: 'Geral', label: 'Início', admin: true, render: () => <HomePage /> },
  { path: '/stock', icon: PackageSearch, module: 'wms', group: 'Stock', label: 'Stock', perm: 'wms.view', render: () => <StockPage /> },
  {
    path: '/vendas',
    icon: ReceiptText,
    module: 'sales',
    group: 'Vendas',
    label: 'Encomendas',
    perm: 'sales.view',
    render: () => <SalesOrdersPage />,
  },
  {
    path: '/vendas/clientes',
    icon: Users,
    module: 'sales',
    group: 'Vendas',
    label: 'Clientes',
    perm: 'sales.view',
    render: () => <CustomersPage />,
  },
  {
    path: '/vendas/identificacao',
    icon: CarFront,
    module: 'sales',
    group: 'Vendas',
    label: 'Identificação',
    perm: 'sales.view',
    render: () => <IdentificationPage />,
  },
  {
    path: '/vendas/pesquisa',
    icon: Search,
    module: 'sales',
    group: 'Vendas',
    label: 'Pesquisa de peças',
    perm: 'sales.view',
    render: () => <PartsSearchPage />,
  },
  {
    path: '/vendas/cascos',
    icon: Recycle,
    module: 'sales',
    group: 'Vendas',
    label: 'Cascos',
    perm: 'sales.view',
    render: () => <CoresPage />,
  },
  {
    path: '/vendas/definicoes',
    icon: SlidersHorizontal,
    module: 'sales',
    group: 'Vendas',
    label: 'Definições',
    admin: true,
    render: () => <SalesSettingsPage />,
  },
  {
    path: '/vendas/tabelas',
    icon: Percent,
    module: 'sales',
    group: 'Vendas',
    label: 'Tabelas de preços',
    admin: true,
    render: () => <PriceTablesPage />,
  },
  {
    path: '/rececao',
    module: 'wms',
    icon: ArrowDownToLine,
    group: 'Operações',
    label: 'Receção',
    perm: 'wms.receive',
    render: () => <InboundPage />,
  },
  {
    path: '/arrumacao',
    module: 'wms',
    icon: Layers,
    group: 'Operações',
    label: 'Arrumação',
    perm: 'wms.putaway',
    render: () => <PutawayPage />,
  },
  { path: '/saidas', module: 'wms', icon: Truck, group: 'Operações', label: 'Saídas', perm: 'wms.pick', render: () => <OutboundPage /> },
  {
    path: '/transferencias',
    module: 'wms',
    icon: ArrowLeftRight,
    group: 'Operações',
    label: 'Transferências',
    perm: 'wms.view',
    render: () => <TransfersPage />,
  },
  {
    path: '/devolucoes',
    module: 'wms',
    icon: Undo2,
    group: 'Operações',
    label: 'Devoluções',
    perm: 'wms.returns',
    render: () => <ReturnsPage />,
  },
  {
    path: '/contagens',
    module: 'wms',
    icon: ClipboardCheck,
    group: 'Operações',
    label: 'Contagens',
    perm: 'wms.count',
    render: () => <CountsPage />,
  },
  {
    path: '/reposicao',
    module: 'wms',
    icon: RefreshCw,
    group: 'Operações',
    label: 'Reposição',
    perm: 'wms.replenish',
    render: () => <ReplenishmentPage />,
  },
  {
    path: '/historico',
    module: 'wms',
    icon: History,
    group: 'Análise',
    label: 'Histórico',
    perm: 'wms.report',
    render: () => <CorrectionsPage />,
  },
  {
    path: '/relatorios',
    module: 'wms',
    icon: ChartColumn,
    group: 'Análise',
    label: 'Relatórios',
    perm: 'wms.report',
    render: () => <ReportsPage />,
  },
  { path: '/artigos', module: 'wms', icon: Package, group: 'Stock', label: 'Artigos', perm: 'wms.view', render: () => <SkusPage /> },
  {
    path: '/estrutura',
    module: 'wms',
    icon: Network,
    group: 'Configuração',
    label: 'Estrutura',
    perm: 'wms.view',
    render: () => <StructurePage />,
  },
  { path: '/etiquetas', module: 'wms', icon: Tag, group: 'Stock', label: 'Etiquetas', perm: 'wms.view', render: () => <LabelsPage /> },
  { path: '/admin', module: 'erp', icon: Settings, group: 'Empresa', label: 'Administração', admin: true, render: () => <AdminPage /> },
  {
    path: '/auditoria',
    module: 'erp',
    icon: ScrollText,
    group: 'Empresa',
    label: 'Auditoria',
    perm: 'admin.audit.read',
    render: () => <AuditPage />,
  },
  {
    path: '/seguranca',
    module: 'erp',
    icon: ShieldCheck,
    group: 'Empresa',
    label: 'Segurança',
    perm: 'admin.audit.read',
    render: () => <SecurityPage />,
  },
  // Shown in the ERP layout for administrators and in the Armazém layout for staff (see App).
  { path: '/conta', module: 'wms', icon: UserRound, label: 'A minha conta', render: () => <AccountPage /> },
];

function useHashPath(): string {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash.slice(1) || '/';
}

function StepUpDialog() {
  const { stepUpPrompt } = useSession();
  const [code, setCode] = useState('');
  if (!stepUpPrompt) return null;
  const { resolve, passkeys, totpAllowed } = stepUpPrompt;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stepup-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50"
    >
      <div className="w-full max-w-sm rounded-md bg-surface p-5 shadow-lg">
        <h2 id="stepup-title" className="mb-2 text-lg font-semibold">
          Confirmar identidade
        </h2>
        <p className="mb-3 text-sm text-ink-soft">
          Esta ação é sensível. {totpAllowed ? 'Introduza o código atual da aplicação autenticadora' : 'Confirme com a sua chave de acesso'}
          {totpAllowed && passkeys > 0 ? ' ou use a sua chave de acesso.' : '.'}
        </p>
        {passkeys > 0 && (
          <div className="mb-3">
            <Button onClick={() => (resolve({ kind: 'passkey' }), setCode(''))}>Usar chave de acesso</Button>
          </div>
        )}
        {totpAllowed ? (
          <Form
            className="space-y-3"
            onSubmit={() => {
              resolve({ kind: 'totp', code });
              setCode('');
            }}
          >
            <Field
              label="Código de 6 dígitos"
              value={code}
              onChange={setCode}
              required
              autoFocus={passkeys === 0}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
            />
            <div className="flex gap-2">
              <Button type="submit" variant={passkeys > 0 ? 'secondary' : undefined}>
                Confirmar
              </Button>
              <Button variant="secondary" onClick={() => (resolve(null), setCode(''))}>
                Cancelar
              </Button>
            </div>
          </Form>
        ) : (
          <Button variant="secondary" onClick={() => resolve(null)}>
            Cancelar
          </Button>
        )}
      </div>
    </div>
  );
}

/** Keeps the browser tab title on the current screen (history, bookmarks, screen readers). */
function DocumentTitle({ label }: { label?: string }) {
  useEffect(() => {
    document.title = label ? `${label} · AutoLemon ERP` : 'AutoLemon ERP';
  }, [label]);
  return null;
}

/** Root component. */
export function App() {
  const path = useHashPath();
  const { session, loading, activeWh, setActiveWh, can, logout } = useSession();
  // Enabled modules (ENABLED_MODULES on the server); the WMS is always on.
  const [enabled, setEnabled] = useState<string[]>(['wms']);
  useEffect(() => {
    if (!session) return;
    void api<{ modules: Array<{ id: string }> }>('GET', '/api/system/modules')
      .then((r) => setEnabled(r.modules.map((m) => m.id)))
      .catch(() => undefined);
  }, [session]);
  const invite = /^\/convite\/([A-Za-z0-9_-]{43})$/.exec(path);
  if (invite) return <EnrollmentPage token={invite[1]!} />;
  const reset = /^\/redefinir\/([A-Za-z0-9_-]{43})$/.exec(path);
  if (reset) return <ResetPasswordPage token={reset[1]!} />;
  if (loading) return <p className="m-8 text-ink-soft">A carregar…</p>;
  if (!session) return <LoginPage />;
  const isAdmin = session.user.role === 'ADMIN';
  if (session.security.mustRegisterPasskey) {
    // Admin passkey policy: until a passkey exists, only the account page is reachable
    // (the API enforces the same rule; this keeps the UI honest about it).
    return (
      <main id="main" className="mx-auto max-w-4xl p-5">
        <AccountPage enforced />
        <StepUpDialog />
      </main>
    );
  }
  const visible = ROUTES.filter(
    (r) => (r.module === 'erp' || enabled.includes(r.module)) && (r.admin ? isAdmin : !r.perm || can(r.perm)),
  ).map((r) => (r.path === '/conta' && isAdmin ? { ...r, module: 'erp' as const } : r));
  const route = visible.find((r) => r.path === path) ?? visible[0];
  const layout = route?.module ?? 'wms';
  const nav = visible.filter((r) => r.module === layout);
  const mod = MODULES.find((m) => m.id === layout);
  // Modules this person can open (enabled on the server and allowed by a permission).
  const mine = MODULES.filter((m) => enabled.includes(m.id) && can(m.perm));
  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only">
        Saltar para o conteúdo
      </a>
      <aside className="on-dark no-print sticky top-0 flex h-screen w-[228px] shrink-0 flex-col bg-ink text-white">
        <div className="px-5 pt-5 pb-5">
          <Logo label={mod?.logo ?? 'ERP'} />
        </div>
        {isAdmin && layout !== 'erp' && (
          <a
            href="#/"
            className="group mx-3 mb-3 flex h-8 items-center gap-2 rounded-md border border-white/15 px-3 text-[13px] text-white/80 hover:border-white/30 hover:text-white"
          >
            <ChevronLeft aria-hidden="true" size={15} className="transition-transform duration-200 group-hover:-translate-x-0.5" />
            Menu principal
          </a>
        )}
        {!isAdmin && mine.length > 1 && (
          <nav aria-label="Módulos" className="mx-3 mb-3 grid grid-cols-2 gap-1 rounded-md border border-white/15 p-1">
            {mine.map((m) => (
              <a
                key={m.id}
                href={m.href}
                aria-current={m.id === layout ? 'page' : undefined}
                className={`flex h-7 items-center justify-center rounded text-[13px] ${m.id === layout ? 'bg-white/10 font-medium text-lemon' : 'text-white/70 hover:text-white'}`}
              >
                {m.label}
              </a>
            ))}
          </nav>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <nav aria-label="Principal">
            {NAV_GROUPS.map((g) => {
              const items = nav.filter((r) => r.group === g);
              return (
                items.length > 0 && (
                  <div key={g} className="mb-4">
                    <p aria-hidden="true" className="px-3 pb-1 text-[11px] font-medium text-white/55">
                      {g}
                    </p>
                    <ul aria-label={g}>
                      {items.map((r) => (
                        <li key={r.path}>
                          <a
                            href={`#${r.path}`}
                            aria-current={route?.path === r.path ? 'page' : undefined}
                            className={`group flex h-8 items-center gap-2.5 rounded-md px-3 text-[13px] ${route?.path === r.path ? 'bg-white/10 font-medium text-white' : 'text-white/70 hover:bg-white/[0.06] hover:text-white'}`}
                          >
                            <r.icon
                              aria-hidden="true"
                              size={15}
                              strokeWidth={route?.path === r.path ? 2.2 : 1.8}
                              className={`shrink-0 transition-[color,scale] duration-200 ${route?.path === r.path ? 'text-lemon' : 'text-white/55 group-hover:scale-110 group-hover:text-white'}`}
                            />
                            {r.label}
                            {route?.path === r.path && <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 rounded-full bg-lemon" />}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              );
            })}
          </nav>
          {layout === 'erp' && (
            <nav aria-label="Módulos" className="mb-4">
              <p aria-hidden="true" className="px-3 pb-1 text-[11px] font-medium text-white/55">
                Módulos
              </p>
              <ul>
                {MODULES.map((m) =>
                  enabled.includes(m.id) ? (
                    <li key={m.id}>
                      <a
                        href={m.href}
                        className="group flex h-8 items-center gap-2.5 rounded-md px-3 text-[13px] text-white/70 hover:bg-white/[0.06] hover:text-white"
                      >
                        <m.icon
                          aria-hidden="true"
                          size={15}
                          strokeWidth={1.8}
                          className="shrink-0 text-white/55 transition-[color,scale] duration-200 group-hover:scale-110 group-hover:text-white"
                        />
                        {m.label}
                      </a>
                    </li>
                  ) : (
                    <li key={m.id} className="flex h-8 items-center gap-2.5 px-3 text-[13px] text-white/55">
                      <m.icon aria-hidden="true" size={15} strokeWidth={1.8} className="shrink-0" />
                      {m.label}
                      <span className="ml-auto rounded-full border border-white/15 px-1.5 text-[10px] leading-4">Não ativo</span>
                    </li>
                  ),
                )}
              </ul>
            </nav>
          )}
        </div>
        <div className="space-y-3 border-t border-white/10 px-3 py-4 text-[13px]">
          {layout === 'erp' ? null : isAdmin ? (
            <label className="flex flex-col gap-1 px-1">
              <span className="text-[11px] font-medium text-white/55">Armazém ativo</span>
              <select
                className="h-8 rounded-md border border-white/15 bg-white/[0.06] px-2 text-[13px] text-white hover:bg-white/10"
                value={activeWh?.id ?? ''}
                onChange={(e) => void setActiveWh(e.target.value)}
              >
                {session.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="px-1">
              <span className="block text-[11px] font-medium text-white/55">Armazém</span>
              {activeWh?.code}
            </p>
          )}
          <div className="px-1">
            <p className="truncate font-medium" title={session.user.displayName}>
              {session.user.displayName}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <a
                href="#/conta"
                aria-current={route?.path === '/conta' ? 'page' : undefined}
                className={`link-grow ${route?.path === '/conta' ? 'text-lemon' : 'text-white/70 hover:text-white'}`}
              >
                A minha conta
              </a>
              <button
                className="group inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 px-2.5 text-white/80 hover:border-white/30 hover:text-white"
                onClick={() => void logout()}
              >
                <LogOut aria-hidden="true" size={14} className="transition-transform duration-200 group-hover:-translate-x-0.5" />
                Sair
              </button>
            </div>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 flex-1 px-8 pt-5 pb-10">
        <DocumentTitle label={route?.label} />
        <nav aria-label="Localização" className="no-print mb-5">
          <ol className="flex items-center gap-1.5 text-[13px] text-ink-soft">
            <li translate="no">
              {isAdmin && route?.path !== '/' ? (
                <a href="#/" className="link-grow hover:text-ink">
                  AutoLemon ERP
                </a>
              ) : (
                'AutoLemon ERP'
              )}
            </li>
            <li aria-hidden="true">
              <ChevronRight size={13} />
            </li>
            {mod && (
              <>
                <li>
                  {`#${route?.path}` !== mod.href ? (
                    <a href={mod.href} className="link-grow hover:text-ink">
                      {mod.label}
                    </a>
                  ) : (
                    mod.label
                  )}
                </li>
                <li aria-hidden="true">
                  <ChevronRight size={13} />
                </li>
              </>
            )}
            <li aria-current="page" className="font-medium text-ink">
              {route?.label}
            </li>
          </ol>
        </nav>
        <div key={route?.path} className="animate-rise">
          {activeWh || layout === 'erp' || route?.path === '/conta' ? (
            <Suspense fallback={<Loading />}>{route?.render()}</Suspense>
          ) : (
            <p>Sem armazém atribuído. Contacte o administrador.</p>
          )}
        </div>
      </main>
      <StepUpDialog />
    </div>
  );
}
