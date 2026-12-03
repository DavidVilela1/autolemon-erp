/**
 * @file Application shell: hash router, navigation (permission-aware), warehouse selector for
 * admins, and the step-up MFA dialog.
 * @module web
 *
 * Hiding navigation items is a usability aid only — the API enforces every permission and
 * warehouse scope server-side.
 */
import { type ReactNode, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ChartColumn,
  ClipboardCheck,
  History,
  Layers,
  LogOut,
  type LucideIcon,
  Network,
  Package,
  PackageSearch,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Tag,
  Truck,
  Undo2,
  UserRound,
} from 'lucide-react';
import { Logo } from './components/Logo';
import { Button, Field, Form } from './components/ui';
import { AccountPage } from './pages/Account';
import { AdminPage, AuditPage, SecurityPage } from './pages/Admin';
import { EnrollmentPage, LoginPage, ResetPasswordPage } from './pages/Auth';
import { InboundPage, PutawayPage } from './pages/Inbound';
import { CountsPage, ReplenishmentPage, ReturnsPage, TransfersPage } from './pages/Operations';
import { OutboundPage } from './pages/Outbound';
import { CorrectionsPage, ReportsPage } from './pages/Reports';
import { LabelsPage, SkusPage } from './pages/Skus';
import { StockPage } from './pages/Stock';
import { StructurePage } from './pages/Structure';
import { useSession } from './session';

interface RouteDef {
  path: string;
  /** Navigation icon (decorative; the label names the screen). */
  icon: LucideIcon;
  label: string;
  /** Navigation section; routes without one (the account) live in the user block. */
  group?: 'Stock' | 'Operações' | 'Análise' | 'Configuração';
  perm?: string;
  admin?: boolean;
  render: () => ReactNode;
}

/** Order of the navigation sections. */
const NAV_GROUPS = ['Stock', 'Operações', 'Análise', 'Configuração'] as const;

const ROUTES: RouteDef[] = [
  { path: '/', icon: PackageSearch, group: 'Stock', label: 'Stock', perm: 'wms.view', render: () => <StockPage /> },
  { path: '/rececao', icon: ArrowDownToLine, group: 'Operações', label: 'Receção', perm: 'wms.receive', render: () => <InboundPage /> },
  { path: '/arrumacao', icon: Layers, group: 'Operações', label: 'Arrumação', perm: 'wms.putaway', render: () => <PutawayPage /> },
  { path: '/saidas', icon: Truck, group: 'Operações', label: 'Saídas', perm: 'wms.pick', render: () => <OutboundPage /> },
  {
    path: '/transferencias',
    icon: ArrowLeftRight,
    group: 'Operações',
    label: 'Transferências',
    perm: 'wms.view',
    render: () => <TransfersPage />,
  },
  { path: '/devolucoes', icon: Undo2, group: 'Operações', label: 'Devoluções', perm: 'wms.returns', render: () => <ReturnsPage /> },
  { path: '/contagens', icon: ClipboardCheck, group: 'Operações', label: 'Contagens', perm: 'wms.count', render: () => <CountsPage /> },
  {
    path: '/reposicao',
    icon: RefreshCw,
    group: 'Operações',
    label: 'Reposição',
    perm: 'wms.replenish',
    render: () => <ReplenishmentPage />,
  },
  { path: '/historico', icon: History, group: 'Análise', label: 'Histórico', perm: 'wms.report', render: () => <CorrectionsPage /> },
  { path: '/relatorios', icon: ChartColumn, group: 'Análise', label: 'Relatórios', perm: 'wms.report', render: () => <ReportsPage /> },
  { path: '/artigos', icon: Package, group: 'Stock', label: 'Artigos', perm: 'wms.view', render: () => <SkusPage /> },
  { path: '/estrutura', icon: Network, group: 'Configuração', label: 'Estrutura', perm: 'wms.view', render: () => <StructurePage /> },
  { path: '/etiquetas', icon: Tag, group: 'Stock', label: 'Etiquetas', perm: 'wms.view', render: () => <LabelsPage /> },
  { path: '/admin', icon: Settings, group: 'Configuração', label: 'Administração', admin: true, render: () => <AdminPage /> },
  {
    path: '/auditoria',
    icon: ScrollText,
    group: 'Configuração',
    label: 'Auditoria',
    perm: 'admin.audit.read',
    render: () => <AuditPage />,
  },
  {
    path: '/seguranca',
    icon: ShieldCheck,
    group: 'Configuração',
    label: 'Segurança',
    perm: 'admin.audit.read',
    render: () => <SecurityPage />,
  },
  { path: '/conta', icon: UserRound, label: 'A minha conta', render: () => <AccountPage /> },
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

/** Root component. */
export function App() {
  const path = useHashPath();
  const { session, loading, activeWh, setActiveWh, can, logout } = useSession();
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
  const visible = ROUTES.filter((r) => (r.admin ? isAdmin : !r.perm || can(r.perm)));
  const route = visible.find((r) => r.path === path) ?? visible[0];
  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only">
        Saltar para o conteúdo
      </a>
      <aside className="on-dark no-print sticky top-0 flex h-screen w-[232px] shrink-0 flex-col bg-ink text-white">
        <div className="px-6 pt-6 pb-5">
          <Logo />
        </div>
        <nav aria-label="Principal" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {NAV_GROUPS.map((g) => {
            const items = visible.filter((r) => r.group === g);
            return (
              items.length > 0 && (
                <div key={g} className="mb-4">
                  <p aria-hidden="true" className="px-4 pb-1 text-xs text-white/60">
                    {g}
                  </p>
                  <ul aria-label={g}>
                    {items.map((r) => (
                      <li key={r.path}>
                        <a
                          href={`#${r.path}`}
                          aria-current={route?.path === r.path ? 'page' : undefined}
                          className={`group flex items-center gap-2.5 rounded-md px-3 py-1.5 text-[13.5px] ${route?.path === r.path ? 'bg-lemon font-semibold text-ink shadow-[0_0_24px_-6px_var(--color-lemon)]' : 'text-white/85 hover:translate-x-0.5 hover:bg-white/10 hover:text-white'}`}
                        >
                          <r.icon
                            aria-hidden="true"
                            size={15}
                            strokeWidth={route?.path === r.path ? 2.4 : 1.8}
                            className={`shrink-0 transition-[color,rotate,scale] duration-200 ${route?.path === r.path ? '' : 'text-white/60 group-hover:-rotate-6 group-hover:scale-115 group-hover:text-lemon'}`}
                          />
                          {r.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            );
          })}
        </nav>
        <div className="space-y-3 border-t border-white/20 px-3 py-4 text-sm">
          {isAdmin ? (
            <label className="flex flex-col gap-1 px-1">
              <span className="text-xs text-white/60">Armazém ativo</span>
              <select
                className="bg-white px-2 py-1.5 text-ink"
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
              <span className="block text-xs text-white/60">Armazém</span>
              {activeWh?.code}
            </p>
          )}
          <div className="px-1">
            <p className="truncate font-bold" title={session.user.displayName}>
              {session.user.displayName}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <a
                href="#/conta"
                aria-current={route?.path === '/conta' ? 'page' : undefined}
                className={`underline-offset-4 hover:underline ${route?.path === '/conta' ? 'text-lemon' : 'text-white/80'}`}
              >
                A minha conta
              </a>
              <button
                className="group inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/30 px-2.5 py-1 hover:border-lemon hover:text-lemon"
                onClick={() => void logout()}
              >
                <LogOut aria-hidden="true" size={14} className="transition-transform duration-200 group-hover:-translate-x-0.5" />
                Sair
              </button>
            </div>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 flex-1 px-10 py-8">
        <p className="no-print mb-4 font-mono text-xs text-ink-soft">
          AUTOLEMON ERP&nbsp;&nbsp;/&nbsp;&nbsp;ARMAZÉM&nbsp;&nbsp;/&nbsp;&nbsp;{route?.label.toUpperCase()}
        </p>
        <div key={route?.path} className="animate-rise">
          {activeWh || route?.path === '/conta' ? route?.render() : <p>Sem armazém atribuído. Contacte o administrador.</p>}
        </div>
      </main>
      <StepUpDialog />
    </div>
  );
}
