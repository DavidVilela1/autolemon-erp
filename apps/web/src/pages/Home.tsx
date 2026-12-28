/**
 * @file ERP home for administrators (ADR-0037): the module menu and a company dashboard with the
 * warehouse figures and the technical state of the system. Owning module: web.
 * @module web/pages
 *
 * The API refuses the dashboard to staff (403); hiding the screen is only a usability aid.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ArrowRight, RefreshCw, ShoppingCart, Warehouse } from 'lucide-react';
import { api, fmtMoney, fmtQty } from '../api';
import { Button, ErrorNotice, Loading, Page, Panel, Pill, Table } from '../components/ui';

interface WarehouseFigures {
  id: string;
  code: string;
  name: string;
  active: boolean;
  articles: number;
  units: string;
  reserved: string;
  blocked: string;
  value: string;
  withoutCost: number;
  low: number;
  out: number;
  inbound: number;
  putaway: number;
  outbound: number;
  incomingTransfers: number;
  returns: number;
  countsToApprove: number;
}

/** Response of GET /api/admin/dashboard. */
export interface Dashboard {
  generatedAt: string;
  modules: Array<{ id: string; version: string; description: string }>;
  wms: {
    warehouses: WarehouseFigures[];
    flow: Array<{ day: string; unitsIn: string; unitsOut: string; movements: number }>;
    throughput: { receiptsClosed: number; ordersDispatched: number; avgOrderHours: string | null };
    catalogue: { articles: number; withoutCost: number; withoutMargin: number; suppliers: number; families: number };
  };
  /** Present when the Sales module is enabled (ADR-0042). */
  sales: {
    thisMonth: { orders: number; total: string };
    drafts: number;
    byMonth: Array<{ month: string; orders: number; total: string }>;
    topCustomers: Array<{ number: string; name: string; total: string }>;
    credit: { coresPendingValue: string; coresCreditDue: string; returnsCreditDue: string };
    vehicleSearchesThisMonth: number;
  } | null;
  system: {
    api: { node: string; uptimeSeconds: number; rssMb: number; heapUsedMb: number };
    http: {
      windowMinutes: number;
      requests: number;
      perMinute: number;
      clientErrors: number;
      serverErrors: number;
      p50Ms: number;
      p95Ms: number;
      p99Ms: number;
      eventLoopP99Ms: number;
      series: Array<{ at: string; requests: number; serverErrors: number; p95Ms: number }>;
    };
    database: {
      pingMs: number;
      version: string;
      sizeMb: number;
      connections: number;
      cacheHitPct: number | null;
      pool: { max: number | null; total: number; idle: number; waiting: number };
    };
    users: { active: number; admins: number; invited: number; disabled: number; withoutMfa: number; sessions: number };
    security: {
      windowMinutes: number;
      loginSuccess: number;
      loginFailure: number;
      accessDenied: number;
      openAlerts: Record<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW', number>;
      auditChain: { verifiedSeq: string; verifiedAt: string; result: string; brokenAtSeq: string | null } | null;
      outbox: { pending: number; oldestPendingAt: string | null };
    };
  };
}

/** ERP modules: enabled ones open; the others are shown as not active, never clickable. */
const MODULES = [
  {
    id: 'wms',
    name: 'Armazém',
    icon: Warehouse,
    href: '#/stock',
    text: 'Stock, receções, arrumação, saídas, transferências, devoluções e contagens.',
  },
  {
    id: 'sales',
    name: 'Vendas',
    icon: ShoppingCart,
    href: '#/vendas',
    text: 'Clientes e encomendas internas que reservam stock no armazém. Sem faturação (módulo próprio, mais tarde).',
  },
] as const;

/** Dashboard refresh period while the screen is open. */
const REFRESH_MS = 60_000;

const num = (n: number) => n.toLocaleString('pt-PT');
/** "1 artigo" / "2 artigos". */
const pl = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;
const ms = (n: number) => `${n.toLocaleString('pt-PT', { maximumFractionDigits: 1 })} ms`;
const dayLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' });

function uptime(s: number): string {
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min`;
}

/** One headline figure. */
function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'danger' | 'ok' }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3 shadow-[var(--shadow-card)]">
      <dt className="text-[13px] text-ink-soft">{label}</dt>
      <dd
        className={`mt-1 text-[22px] tabular-nums leading-tight font-semibold tracking-[-0.02em] ${tone === 'danger' ? 'text-danger' : ''}`}
      >
        {value}
      </dd>
      {sub && <dd className="mt-0.5 text-[13px] text-ink-soft">{sub}</dd>}
    </div>
  );
}

/** Rounded data-end bar path from baseline `y0` to `y1` (either direction). */
function barPath(x: number, y0: number, y1: number, w: number): string {
  const h = Math.abs(y1 - y0);
  if (h < 0.5) return '';
  const r = Math.min(4, w / 2, h);
  const up = y1 < y0;
  const s = up ? 1 : -1; // rounding bends toward the baseline
  return `M${x},${y0} V${y1 + s * r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + s * r} V${y0} Z`;
}

/**
 * Bar chart with one series above the baseline and an optional second series below it (the
 * polarity is the position). Drawn at the container's real width so text keeps its size. Hover
 * shows a tooltip; the table view carries the same numbers for keyboard and screen readers.
 */
function BarChart({
  label,
  labels,
  up,
  down,
  tip,
  every = 1,
}: {
  label: string;
  labels: string[];
  up: number[];
  down?: number[];
  tip: (i: number) => string;
  every?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = down ? 176 : 128;
  const L = 40; // y-axis labels
  const top = 10;
  const axis = 20;
  const base = down ? top + (H - top - axis) / 2 : H - axis;
  const half = base - top;
  const max = Math.max(1, ...up, ...(down ?? []));
  const empty = [...up, ...(down ?? [])].every((v) => v === 0);
  const slot = (W - L) / labels.length;
  const bw = Math.max(3, Math.min(20, slot * 0.6));
  const tick = (y: number, text: string) => (
    <g>
      <line x1={L} x2={W} y1={y} y2={y} className="stroke-line" strokeDasharray="2 3" strokeWidth={1} />
      <text x={L - 6} y={y} textAnchor="end" dominantBaseline="middle" className="fill-ink-soft text-[11px]">
        {text}
      </text>
    </g>
  );
  return (
    <div ref={box} className="relative">
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block"
        role="img"
        aria-label={label}
        onMouseLeave={() => setHover(null)}
      >
        {tick(top, fmtQty(max))}
        {down && tick(H - axis, fmtQty(max))}
        <line x1={L} x2={W} y1={base} y2={base} className="stroke-line-strong" strokeWidth={1} />
        {empty && (
          <text x={L + (W - L) / 2} y={base - 10} textAnchor="middle" className="fill-ink-soft text-[13px]">
            Sem movimento neste período
          </text>
        )}
        <text x={L - 6} y={base} textAnchor="end" dominantBaseline="middle" className="fill-ink-soft text-[11px]">
          0
        </text>
        {labels.map((l, i) => {
          const x0 = L + i * slot;
          const x = x0 + (slot - bw) / 2;
          return (
            <g key={l + i}>
              {hover === i && <rect x={x0} y={top} width={slot} height={H - top - axis} className="fill-ink/[0.05]" />}
              <path d={barPath(x, base, base - (up[i]! / max) * half, bw)} className="fill-series-1" />
              {down && <path d={barPath(x, base + 2, base + 2 + (down[i]! / max) * (half - 2), bw)} className="fill-series-2" />}
              {i % every === 0 && (
                <text x={x0 + slot / 2} y={H - 4} textAnchor="middle" className="fill-ink-soft text-[11px]">
                  {l}
                </text>
              )}
              <rect x={x0} y={0} width={slot} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          role="presentation"
          className="pointer-events-none absolute top-0 left-[var(--x)] z-10 -translate-x-1/2 -translate-y-[calc(100%+4px)] rounded-md bg-ink px-2 py-1 text-xs whitespace-nowrap text-white shadow-[var(--shadow-pop)]"
          ref={(el) => {
            // Positioned through CSSOM: the production CSP forbids inline style attributes.
            const centre = L + (hover + 0.5) * slot;
            el?.style.setProperty('--x', `${Math.min(W - 90, Math.max(90, centre))}px`);
          }}
        >
          {tip(hover)}
        </div>
      )}
    </div>
  );
}

function Legend({ items }: { items: Array<[string, string]> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-soft" aria-label="Legenda">
      {items.map(([cls, text]) => (
        <li key={text} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-xs ${cls}`} />
          {text}
        </li>
      ))}
    </ul>
  );
}

/** "Ver tabela" disclosure: the chart's numbers as a table (accessibility, exact values). */
function TableView({ children }: { children: ReactNode }) {
  return (
    <details className="mt-2 text-[13px]">
      <summary className="cursor-pointer text-ink-soft hover:text-ink">Ver tabela</summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `sec-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-[15px] font-semibold tracking-[-0.01em]">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Modules({ d }: { d: Dashboard }) {
  const wh = d.wms.warehouses;
  const articles = wh.reduce((s, w) => s + w.articles, 0);
  const alerts = wh.reduce((s, w) => s + w.low + w.out, 0);
  return (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {MODULES.map((m) => {
        const installed = d.modules.find((x) => x.id === m.id);
        const body = (
          <>
            <div className="flex items-start justify-between gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-ink text-lemon" aria-hidden="true">
                <m.icon size={18} strokeWidth={1.8} />
              </span>
              {installed ? <Pill tone="ok">Ativo · v{installed.version}</Pill> : <Pill>Não ativo</Pill>}
            </div>
            <p className="mt-3 text-[15px] font-semibold">{m.name}</p>
            <p id={`mod-${m.id}`} className="mt-0.5 text-[13px] text-ink-soft">
              {m.text}
            </p>
            {installed && m.id === 'wms' && (
              <p className="mt-3 flex items-center justify-between text-[13px]">
                <span className="text-ink-soft">
                  {pl(articles, 'artigo', 'artigos')} em stock · {num(alerts)} abaixo do mínimo
                </span>
                <ArrowRight aria-hidden="true" size={15} className="transition-transform duration-200 group-hover:translate-x-0.5" />
              </p>
            )}
          </>
        );
        return (
          <li key={m.id}>
            {installed && m.href ? (
              <a
                href={m.href}
                aria-label={`Abrir ${m.name}`}
                aria-describedby={`mod-${m.id}`}
                className="group block h-full rounded-lg border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-200 hover:border-line-strong/60 hover:shadow-[var(--shadow-pop)]"
              >
                {body}
              </a>
            ) : (
              <div className="h-full rounded-lg border border-dashed border-line bg-subtle p-4">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const monthLabel = (m: string) =>
  new Date(`${m}-01T12:00:00Z`).toLocaleDateString('pt-PT', { month: 'short', year: '2-digit', timeZone: 'Europe/Lisbon' });

/** Sales figures: confirmed orders (with IVA), credit still to issue, identification use. */
function SalesSection({ d }: { d: NonNullable<Dashboard['sales']> }) {
  const totals = d.byMonth.map((m) => Number(m.total));
  return (
    <Section title="Vendas">
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Vendido este mês (c/ IVA)"
          value={fmtMoney(d.thisMonth.total)}
          sub={`${pl(d.thisMonth.orders, 'encomenda confirmada', 'encomendas confirmadas')}`}
        />
        <Stat label="Encomendas em rascunho" value={num(d.drafts)} sub="Por confirmar" />
        <Stat
          label="Crédito por emitir"
          value={fmtMoney((Number(d.credit.coresCreditDue) + Number(d.credit.returnsCreditDue)).toFixed(2))}
          sub={`Cascos ${fmtMoney(d.credit.coresCreditDue)} · devoluções ${fmtMoney(d.credit.returnsCreditDue)}`}
        />
        <Stat
          label="Cascos por devolver"
          value={fmtMoney(d.credit.coresPendingValue)}
          sub={`${num(d.vehicleSearchesThisMonth)} identificações de veículos este mês`}
        />
      </dl>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Vendido por mês · últimos 6 meses">
          <BarChart
            label={`Total confirmado por mês, com IVA: ${d.byMonth.map((m) => `${monthLabel(m.month)} ${fmtMoney(m.total)}`).join(', ')}.`}
            labels={d.byMonth.map((m) => monthLabel(m.month))}
            up={totals}
            tip={(i) =>
              `${monthLabel(d.byMonth[i]!.month)} · ${fmtMoney(d.byMonth[i]!.total)} · ${pl(d.byMonth[i]!.orders, 'encomenda', 'encomendas')}`
            }
          />
          <TableView>
            <Table
              rowKey={(m) => m.month}
              rows={d.byMonth}
              cols={[
                { h: 'Mês', c: (m) => monthLabel(m.month) },
                { h: 'Encomendas', c: (m) => num(m.orders), num: true },
                { h: 'Total c/ IVA', c: (m) => fmtMoney(m.total), num: true },
              ]}
            />
          </TableView>
        </Panel>
        <Panel title="Melhores clientes este ano">
          <Table
            rowKey={(c) => c.number}
            rows={d.topCustomers}
            empty="Sem vendas confirmadas este ano."
            cols={[
              { h: 'Cliente', c: (c) => `${c.number} · ${c.name}` },
              { h: 'Total c/ IVA', c: (c) => fmtMoney(c.total), num: true },
            ]}
          />
        </Panel>
      </div>
    </Section>
  );
}

function WarehouseSection({ d }: { d: Dashboard['wms'] }) {
  const wh = d.warehouses;
  const sum = (f: (w: WarehouseFigures) => number) => wh.reduce((s, w) => s + f(w), 0);
  const value = sum((w) => Number(w.value)).toFixed(2);
  const open = sum((w) => w.inbound + w.putaway + w.outbound + w.incomingTransfers + w.returns + w.countsToApprove);
  const flowIn = d.flow.map((f) => Number(f.unitsIn));
  const flowOut = d.flow.map((f) => Number(f.unitsOut));
  return (
    <Section title="Armazém">
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Valor do stock (último custo)"
          value={fmtMoney(value)}
          sub={`${fmtQty(sum((w) => Number(w.units)))} unidades em ${pl(wh.length, 'armazém', 'armazéns')}`}
        />
        <Stat
          label="Abaixo do mínimo"
          value={num(sum((w) => w.low + w.out))}
          sub={`${num(sum((w) => w.out))} sem stock disponível`}
          tone={sum((w) => w.out) > 0 ? 'danger' : undefined}
        />
        <Stat label="Trabalho em aberto" value={num(open)} sub="Receções, arrumações, saídas, transferências, devoluções e contagens" />
        <Stat
          label="Saídas concluídas (30 dias)"
          value={num(d.throughput.ordersDispatched)}
          sub={
            d.throughput.avgOrderHours === null
              ? `${pl(d.throughput.receiptsClosed, 'receção fechada', 'receções fechadas')}`
              : `Em média ${fmtQty(d.throughput.avgOrderHours)} h por saída · ${pl(d.throughput.receiptsClosed, 'receção fechada', 'receções fechadas')}`
          }
        />
      </dl>
      <Panel title="Fluxo de mercadoria · últimos 14 dias">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Legend
            items={[
              ['bg-series-1', 'Unidades recebidas (receções e devoluções)'],
              ['bg-series-2', 'Unidades expedidas (saídas)'],
            ]}
          />
        </div>
        <BarChart
          label={`Unidades recebidas e expedidas por dia nos últimos 14 dias: ${fmtQty(flowIn.reduce((a, b) => a + b, 0))} recebidas, ${fmtQty(flowOut.reduce((a, b) => a + b, 0))} expedidas.`}
          labels={d.flow.map((f) => dayLabel(f.day))}
          up={flowIn}
          down={flowOut}
          every={2}
          tip={(i) => `${dayLabel(d.flow[i]!.day)} · recebidas ${fmtQty(flowIn[i])} · expedidas ${fmtQty(flowOut[i])}`}
        />
        <TableView>
          <Table
            rowKey={(f) => f.day}
            rows={d.flow}
            cols={[
              { h: 'Dia', c: (f) => dayLabel(f.day) },
              { h: 'Recebidas', c: (f) => fmtQty(f.unitsIn), num: true },
              { h: 'Expedidas', c: (f) => fmtQty(f.unitsOut), num: true },
              { h: 'Movimentos', c: (f) => num(f.movements), num: true },
            ]}
          />
        </TableView>
      </Panel>
      <Panel title="Por armazém">
        <Table
          rowKey={(w) => w.id}
          rows={wh}
          cols={[
            { h: 'Armazém', c: (w) => <span className="whitespace-nowrap">{`${w.code} · ${w.name}`}</span> },
            { h: 'Artigos', c: (w) => num(w.articles), num: true },
            { h: 'Unidades', c: (w) => fmtQty(w.units), num: true },
            { h: 'Valor', c: (w) => fmtMoney(w.value), num: true },
            { h: 'Abaixo do mínimo', c: (w) => num(w.low), num: true },
            { h: 'Sem stock', c: (w) => (w.out > 0 ? <span className="font-medium text-danger">{num(w.out)}</span> : '0'), num: true },
            { h: 'Receções', c: (w) => num(w.inbound), num: true },
            { h: 'Arrumações', c: (w) => num(w.putaway), num: true },
            { h: 'Saídas', c: (w) => num(w.outbound), num: true },
            { h: 'Transf. a chegar', c: (w) => num(w.incomingTransfers), num: true },
            { h: 'Devoluções', c: (w) => num(w.returns), num: true },
            { h: 'Contagens a aprovar', c: (w) => num(w.countsToApprove), num: true },
          ]}
        />
        <p className="mt-3 text-[13px] text-ink-soft">
          Catálogo: {pl(d.catalogue.articles, 'artigo', 'artigos')} · {num(d.catalogue.withoutCost)} sem custo ·{' '}
          {num(d.catalogue.withoutMargin)} sem margem (sem preço de venda) · {pl(d.catalogue.suppliers, 'fornecedor', 'fornecedores')} ·{' '}
          {pl(d.catalogue.families, 'família', 'famílias')}
        </p>
      </Panel>
    </Section>
  );
}

/** Two-column list of label → value. */
function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-soft">{k}</dt>
          <dd className="num text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SystemSection({ s }: { s: Dashboard['system'] }) {
  const alerts = s.security.openAlerts;
  const serious = alerts.CRITICAL + alerts.HIGH;
  const chain = s.security.auditChain;
  return (
    <Section title="Sistema">
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={`Pedidos à API (${s.http.windowMinutes} min)`}
          value={num(s.http.requests)}
          sub={`${fmtQty(s.http.perMinute)} por minuto`}
        />
        <Stat label="Tempo de resposta (p95)" value={ms(s.http.p95Ms)} sub={`p50 ${ms(s.http.p50Ms)} · p99 ${ms(s.http.p99Ms)}`} />
        <Stat
          label="Erros do servidor (5xx)"
          value={num(s.http.serverErrors)}
          sub={`${num(s.http.clientErrors)} pedidos recusados (4xx)`}
          tone={s.http.serverErrors > 0 ? 'danger' : undefined}
        />
        <Stat
          label="Base de dados"
          value={ms(s.database.pingMs)}
          sub={`Latência · ${fmtQty(s.database.sizeMb)} MB${s.database.cacheHitPct === null ? '' : ` · cache ${fmtQty(s.database.cacheHitPct)} %`}`}
        />
      </dl>
      <Panel title={`Pedidos por minuto · últimos ${s.http.windowMinutes} minutos`}>
        <BarChart
          label={`Pedidos à API por minuto nos últimos ${s.http.windowMinutes} minutos: ${num(s.http.requests)} no total.`}
          labels={s.http.series.map((x) => timeLabel(x.at))}
          up={s.http.series.map((x) => x.requests)}
          every={5}
          tip={(i) => {
            const x = s.http.series[i]!;
            return `${timeLabel(x.at)} · ${num(x.requests)} pedidos · p95 ${ms(x.p95Ms)}${x.serverErrors ? ` · ${num(x.serverErrors)} erros` : ''}`;
          }}
        />
        <TableView>
          <Table
            rowKey={(x) => x.at}
            rows={s.http.series}
            cols={[
              { h: 'Minuto', c: (x) => timeLabel(x.at) },
              { h: 'Pedidos', c: (x) => num(x.requests), num: true },
              { h: 'Erros 5xx', c: (x) => num(x.serverErrors), num: true },
              { h: 'p95', c: (x) => ms(x.p95Ms), num: true },
            ]}
          />
        </TableView>
      </Panel>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="Segurança · últimas 24 h">
          <Facts
            rows={[
              [
                'Alertas abertos',
                serious > 0 ? (
                  <Pill tone="danger">{num(serious)} críticos/altos</Pill>
                ) : (
                  num(alerts.CRITICAL + alerts.HIGH + alerts.MEDIUM + alerts.LOW)
                ),
              ],
              [
                'Cadeia de auditoria',
                chain === null ? (
                  'Ainda não verificada'
                ) : chain.result === 'OK' ? (
                  <Pill tone="ok">Íntegra</Pill>
                ) : (
                  <Pill tone="danger">Quebrada</Pill>
                ),
              ],
              ['Entradas com sucesso', num(s.security.loginSuccess)],
              ['Entradas falhadas', num(s.security.loginFailure)],
              ['Acessos recusados', num(s.security.accessDenied)],
              ['Eventos por publicar', num(s.security.outbox.pending)],
            ]}
          />
          <p className="mt-3 text-[13px]">
            <a className="link-grow text-ink-soft hover:text-ink" href="#/seguranca">
              Abrir segurança
            </a>
          </p>
        </Panel>
        <Panel title="Utilizadores">
          <Facts
            rows={[
              ['Ativos', num(s.users.active)],
              ['Administradores', num(s.users.admins)],
              ['Convites pendentes', num(s.users.invited)],
              ['Ativos sem MFA', s.users.withoutMfa > 0 ? <Pill tone="danger">{num(s.users.withoutMfa)}</Pill> : '0'],
              ['Desativados', num(s.users.disabled)],
              ['Sessões abertas', num(s.users.sessions)],
            ]}
          />
        </Panel>
        <Panel title="Servidor">
          <Facts
            rows={[
              ['API ativa há', uptime(s.api.uptimeSeconds)],
              ['Memória (RSS)', `${fmtQty(s.api.rssMb)} MB`],
              ['Atraso do event loop (p99)', ms(s.http.eventLoopP99Ms)],
              [
                'Ligações à base de dados',
                `${num(s.database.pool.total)} de ${s.database.pool.max ?? '—'} · ${num(s.database.pool.waiting)} em espera`,
              ],
              ['PostgreSQL', s.database.version.split(' ')[0]],
              ['Node.js', s.api.node],
            ]}
          />
        </Panel>
      </div>
      <p className="text-[13px] text-ink-soft">
        Tráfego e tempos de resposta medidos neste servidor da API desde o último arranque. Não substituem a monitorização externa da
        produção.
      </p>
    </Section>
  );
}

/** Admin home: module menu + dashboard, refreshed every minute while open. */
export function HomePage() {
  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setBusy(true);
    api<Dashboard>('GET', '/api/admin/dashboard')
      .then((d) => alive && (setData(d), setError(undefined)))
      .catch((e: unknown) => alive && setError(e))
      .finally(() => alive && setBusy(false));
    const t = setTimeout(() => setTick((x) => x + 1), REFRESH_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [tick]);
  return (
    <Page
      title="Início"
      purpose="Escolha o módulo onde vai trabalhar e acompanhe a empresa: armazéns, trabalho em aberto e estado técnico do sistema."
      actions={
        <div className="flex items-center gap-3">
          {data && (
            <span className="text-[13px] text-ink-soft" aria-live="polite">
              Atualizado às {new Date(data.generatedAt).toLocaleTimeString('pt-PT', { timeZone: 'Europe/Lisbon' })}
            </span>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => setTick((x) => x + 1)}>
            <RefreshCw aria-hidden="true" size={14} className={busy ? 'motion-safe:animate-spin' : ''} />
            Atualizar
          </Button>
        </div>
      }
    >
      {error !== undefined && <ErrorNotice error={error} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-8">
          <Section title="Módulos">
            <Modules d={data} />
          </Section>
          <WarehouseSection d={data.wms} />
          {data.sales && <SalesSection d={data.sales} />}
          <SystemSection s={data.system} />
        </div>
      )}
    </Page>
  );
}
