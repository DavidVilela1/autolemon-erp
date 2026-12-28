/**
 * @file Sales orders screen (ADR-0038): internal orders ("Encomendas") that reserve stock in the
 * active warehouse. No invoices and nothing to hand to a customer. Customers: Customers.tsx.
 * @module web/pages
 */
import { useEffect, useState } from 'react';
import { api, fmtDate, fmtMoney, fmtQty } from '../api';
import { Button, ErrorNotice, Field, Form, Loading, Notice, Page, Panel, Pill, Select, Table, useAction, useLoad } from '../components/ui';
import { useSession } from '../session';
import { docStatusLabel, docStatusTone } from '../wms-data';

/** Customer as listed by the API (discount = its price table's). */
interface Customer {
  id: string;
  name: string;
  taxId: string | null;
  priceTable: string | null;
  discountPct: string;
  active: boolean;
}
interface Article {
  id: string;
  code: string;
  brand: string;
  description: string;
  available: string;
  salePrice: string | null;
  salePriceWithVat: string | null;
}
interface OrderRow {
  id: string;
  number: string;
  status: string;
  createdAt: string;
  customerName: string;
  lines: number;
  total: string;
  fulfilment: string | null;
}
interface OrderDoc {
  id: string;
  number: string;
  status: string;
  revision: number;
  note: string | null;
  createdAt: string;
  customer: { id: string; number: string; name: string; taxId: string | null };
  net: string;
  core: string;
  vat: string;
  total: string;
  lines: Array<Record<string, string>>;
  fulfilment: { number: string; status: string; lines: Array<Record<string, string>> } | null;
}
/** A line being written: price and discount empty = the defaults (article price, customer discount). */
interface Draft {
  article: Article;
  qty: string;
  unitPrice: string;
  discountPct: string;
}

const sp = (wh: string) => `/api/sales/w/${wh}`;
const customerLabel = (c: Customer) => `${c.name}${c.taxId ? ` · NIF ${c.taxId}` : ''}`;
const loadCustomers = () => api<Customer[]>('GET', '/api/sales/customers');

/** Compact input inside a table cell (the column header is its visible label). */
function CellInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <input
      aria-label={label}
      value={value}
      placeholder={placeholder}
      inputMode="decimal"
      maxLength={16}
      onChange={(e) => onChange(e.target.value)}
      className="num h-8 w-24 rounded-md border border-line-strong/70 bg-surface px-2 text-sm placeholder:text-ink-soft"
    />
  );
}

/** Article search with free stock and price, for adding order lines. */
function ArticlePicker({ wh, onPick }: { wh: string; onPick: (a: Article) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Article[]>([]);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(
      () =>
        void api<Article[]>('GET', `${sp(wh)}/articles?q=${encodeURIComponent(q.trim())}`)
          .then((r) => (setFound(r), setError(undefined)))
          .catch(setError),
      250,
    );
    return () => clearTimeout(t);
  }, [q, wh]);
  return (
    <div className="space-y-2">
      <Field label="Procurar artigo" value={q} onChange={setQ} placeholder="Referência, descrição ou código de barras…" />
      {error !== undefined && <ErrorNotice error={error} />}
      {found.length > 0 && (
        <Table
          rows={found}
          rowKey={(a) => a.id}
          cols={[
            { h: 'Referência', c: (a) => <span className="font-mono whitespace-nowrap">{a.code}</span> },
            { h: 'Descrição', c: (a) => `${a.brand} · ${a.description}` },
            { h: 'Disponível', c: (a) => fmtQty(a.available), num: true },
            { h: 'Preço c/ IVA', c: (a) => (a.salePriceWithVat ? fmtMoney(a.salePriceWithVat) : 'Sem preço'), num: true },
            {
              h: 'Ação',
              c: (a) => (
                <Button small variant="secondary" onClick={() => (onPick(a), setQ(''))}>
                  Adicionar
                </Button>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}

/** Line editor shared by the new-order form and the draft editor. */
function LinesEditor({ lines, setLines, discount }: { lines: Draft[]; setLines: (l: Draft[]) => void; discount: string }) {
  const set = (i: number, patch: Partial<Draft>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <Table
      rows={lines.map((l, i) => ({ ...l, i }))}
      rowKey={(l) => `${l.article.id}-${l.i}`}
      empty="Ainda sem artigos: procure e adicione acima."
      cols={[
        { h: 'Artigo', c: (l) => <span className="font-mono whitespace-nowrap">{l.article.code}</span> },
        {
          h: 'Quantidade',
          c: (l) => <CellInput label={`Quantidade de ${l.article.code}`} value={l.qty} onChange={(v) => set(l.i, { qty: v })} />,
        },
        {
          h: 'Preço s/ IVA (€)',
          c: (l) => (
            <CellInput
              label={`Preço sem IVA de ${l.article.code}`}
              value={l.unitPrice}
              placeholder={l.article.salePrice ? l.article.salePrice.replace('.', ',') : 'obrigatório'}
              onChange={(v) => set(l.i, { unitPrice: v })}
            />
          ),
        },
        {
          h: 'Desconto (%)',
          c: (l) => (
            <CellInput
              label={`Desconto de ${l.article.code}`}
              value={l.discountPct}
              placeholder={discount.replace('.', ',')}
              onChange={(v) => set(l.i, { discountPct: v })}
            />
          ),
        },
        {
          h: 'Ação',
          c: (l) => (
            <Button small variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== l.i))}>
              Remover
            </Button>
          ),
        },
      ]}
    />
  );
}

const toInput = (lines: Draft[]) =>
  lines.map((l) => ({
    skuId: l.article.id,
    qty: l.qty.replace(',', '.'),
    ...(l.unitPrice ? { unitPrice: l.unitPrice } : {}),
    ...(l.discountPct ? { discountPct: l.discountPct } : {}),
  }));

/** Internal orders of the active warehouse. */
export function SalesOrdersPage() {
  const { activeWh, can } = useSession();
  const wh = activeWh!.id;
  const [status, setStatus] = useState('');
  const list = useLoad(() => api<OrderRow[]>('GET', `${sp(wh)}/orders${status ? `?status=${status}` : ''}`), [wh, status]);
  const customers = useLoad(loadCustomers, []);
  const [openId, setOpenId] = useState<string>();
  const doc = useLoad(() => (openId ? api<OrderDoc>('GET', `${sp(wh)}/orders/${openId}`) : Promise.resolve(undefined)), [wh, openId]);
  const [customerId, setCustomerId] = useState('');
  const [lines, setLines] = useState<Draft[]>([]);
  const a = useAction();
  const manage = can('sales.manage');
  const customer = customers.data?.find((c) => c.id === customerId);
  const refresh = () => (list.reload(), doc.reload());
  const add = (art: Article) => setLines([...lines, { article: art, qty: '1', unitPrice: '', discountPct: '' }]);
  return (
    <Page
      title="Encomendas"
      purpose={`Encomendas internas de clientes no armazém ${activeWh!.code}: ao confirmar, o stock fica reservado para a saída.`}
      steps={['Escolha o cliente', 'Junte os artigos', 'Confirme para reservar o stock']}
    >
      <Notice kind="info">
        Documento interno: não é fatura nem orçamento para entregar ao cliente. A faturação será um módulo próprio, certificado.
      </Notice>
      {a.error !== undefined && <ErrorNotice error={a.error} />}
      {a.message && <Notice kind="ok">{a.message}</Notice>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <Panel title="Encomendas">
            <div className="mb-3 max-w-xs">
              <Select
                label="Estado"
                value={status}
                onChange={setStatus}
                options={[
                  { value: '', label: 'Todos' },
                  { value: 'DRAFT', label: 'Rascunho' },
                  { value: 'CONFIRMED', label: 'Confirmada' },
                  { value: 'CANCELLED', label: 'Anulada' },
                ]}
              />
            </div>
            {list.error !== undefined && <ErrorNotice error={list.error} />}
            {list.loading ? (
              <Loading />
            ) : (
              <Table
                rows={list.data ?? []}
                rowKey={(r) => r.id}
                empty="Sem encomendas."
                onRowClick={(r) => setOpenId(r.id)}
                cols={[
                  {
                    h: 'Número',
                    c: (r) => (
                      <Button variant="ghost" small onClick={() => setOpenId(r.id)}>
                        <span className="font-mono whitespace-nowrap">{r.number}</span>
                      </Button>
                    ),
                  },
                  { h: 'Cliente', c: (r) => r.customerName },
                  { h: 'Total', c: (r) => fmtMoney(r.total), num: true },
                  {
                    h: 'Estado',
                    c: (r) => (
                      <>
                        <Pill tone={docStatusTone(r.status)}>{docStatusLabel(r.status)}</Pill>
                        {r.fulfilment && (
                          <span className="mt-0.5 block text-xs text-ink-soft">Armazém: {docStatusLabel(r.fulfilment)}</span>
                        )}
                      </>
                    ),
                  },
                ]}
              />
            )}
          </Panel>
          {manage && (
            <Panel title="Nova encomenda">
              <Form
                className="space-y-3"
                onSubmit={() =>
                  void a.run(async () => {
                    const r = await api<{ id: string }>('POST', `${sp(wh)}/orders`, { customerId, lines: toInput(lines) });
                    setLines([]);
                    setOpenId(r.id);
                    list.reload();
                  }, 'Encomenda criada em rascunho.')
                }
              >
                <Select
                  label="Cliente"
                  value={customerId}
                  onChange={setCustomerId}
                  required
                  options={(customers.data ?? []).filter((c) => c.active).map((c) => ({ value: c.id, label: customerLabel(c) }))}
                />
                {customer?.priceTable && (
                  <p className="text-[13px] text-ink-soft">
                    Tabela de preços {customer.priceTable}: {fmtQty(customer.discountPct)} % de desconto.
                  </p>
                )}
                <ArticlePicker wh={wh} onPick={add} />
                <LinesEditor lines={lines} setLines={setLines} discount={customer?.discountPct ?? '0'} />
                <Button type="submit" disabled={a.busy || !customerId || lines.length === 0}>
                  Criar encomenda
                </Button>
              </Form>
            </Panel>
          )}
        </div>
        <OrderPanel doc={doc.data} loading={doc.loading && !!openId} wh={wh} manage={manage} run={a.run} refresh={refresh} />
      </div>
    </Page>
  );
}

function OrderPanel({
  doc,
  loading,
  wh,
  manage,
  run,
  refresh,
}: {
  doc: OrderDoc | undefined;
  loading: boolean;
  wh: string;
  manage: boolean;
  run: ReturnType<typeof useAction>['run'];
  refresh: () => void;
}) {
  if (loading) return <Loading />;
  if (!doc) return <Panel title="Encomenda">Abra uma encomenda da lista para a ver aqui.</Panel>;
  const progress = (skuId: string) => doc.fulfilment?.lines.find((l) => l.skuId === skuId);
  return (
    <section aria-label={`Encomenda ${doc.number}`}>
      <Panel title={`Encomenda ${doc.number}`}>
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <Pill tone={docStatusTone(doc.status)}>{docStatusLabel(doc.status)}</Pill>
          <span>
            {doc.customer.name}
            {doc.customer.taxId && <span className="text-ink-soft"> · NIF {doc.customer.taxId}</span>}
          </span>
          <span className="text-ink-soft">Criada {fmtDate(doc.createdAt)}</span>
          {doc.fulfilment && (
            <span className="text-ink-soft">
              Saída <span className="font-mono">{doc.fulfilment.number}</span> · {docStatusLabel(doc.fulfilment.status)}
            </span>
          )}
        </div>
        <Table
          rows={doc.lines}
          rowKey={(l) => l.id!}
          cols={[
            {
              h: 'Artigo',
              c: (l) => (
                <>
                  <span className="font-mono whitespace-nowrap">{l.code}</span>
                  <span className="block text-xs text-ink-soft">
                    {l.brand} · {l.description}
                  </span>
                </>
              ),
            },
            { h: 'Qtd.', c: (l) => fmtQty(l.qty), num: true },
            { h: 'Preço s/ IVA', c: (l) => fmtMoney(l.unitPrice), num: true },
            { h: 'Desc.', c: (l) => <span className="whitespace-nowrap">{fmtQty(l.discountPct)} %</span>, num: true },
            { h: 'Total s/ IVA', c: (l) => fmtMoney(l.net), num: true },
            ...(Number(doc.core) > 0
              ? [{ h: 'Casco', c: (l: Record<string, string>) => (l.coreUnitValue ? fmtMoney(l.core) : '—'), num: true }]
              : []),
            ...(doc.fulfilment
              ? [
                  { h: 'Reservado', c: (l: Record<string, string>) => fmtQty(progress(l.skuId!)?.qtyAllocated), num: true },
                  { h: 'Expedido', c: (l: Record<string, string>) => fmtQty(progress(l.skuId!)?.qtyDispatched), num: true },
                ]
              : []),
          ]}
        />
        <dl className="mt-3 ml-auto grid w-64 grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          <dt className="text-ink-soft">Total s/ IVA</dt>
          <dd className="num">{fmtMoney(doc.net)}</dd>
          {Number(doc.core) > 0 && (
            <>
              <dt className="text-ink-soft">Cascos (caução)</dt>
              <dd className="num">{fmtMoney(doc.core)}</dd>
            </>
          )}
          <dt className="text-ink-soft">IVA</dt>
          <dd className="num">{fmtMoney(doc.vat)}</dd>
          <dt className="font-semibold">Total</dt>
          <dd className="num font-semibold">{fmtMoney(doc.total)}</dd>
        </dl>
        {manage && doc.status !== 'CANCELLED' && (
          <div className="mt-4 flex flex-wrap gap-2">
            {doc.status === 'DRAFT' && (
              <Button
                onClick={() =>
                  void run(
                    () => api('POST', `${sp(wh)}/orders/${doc.id}/confirm`).then(refresh),
                    'Encomenda confirmada. Veja em "Reservado" o stock que ficou guardado por linha.',
                  )
                }
              >
                Confirmar e reservar stock
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => void run(() => api('POST', `${sp(wh)}/orders/${doc.id}/cancel`).then(refresh), 'Encomenda anulada.')}
            >
              Anular encomenda
            </Button>
          </div>
        )}
      </Panel>
    </section>
  );
}
