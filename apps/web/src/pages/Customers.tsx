/**
 * @file Sales: customers (ADR-0038, ADR-0039) — record with address, salesperson, price table and
 * invoicing terms; activity (last visit, purchase, payment, yearly spend); visit log. Price
 * tables screen for administrators.
 * @module web/pages
 */
import { type ReactNode, useState } from 'react';
import { api, fmtDate, fmtMoney, fmtQty } from '../api';
import { Button, ErrorNotice, Field, Form, Loading, Notice, Page, Panel, Pill, Select, Table, useAction, useLoad } from '../components/ui';
import { useSession } from '../session';

interface CustomerRow {
  id: string;
  number: string;
  name: string;
  taxId: string | null;
  city: string | null;
  priceTable: string | null;
  salesperson: string | null;
  active: boolean;
}
interface CustomerDetail {
  id: string;
  number: string;
  kind: 'BUSINESS' | 'PRIVATE';
  name: string;
  taxId: string | null;
  country: string;
  region: string | null;
  city: string | null;
  note: string | null;
  active: boolean;
  invoiceType: 'FATURA' | 'FATURA_RECIBO';
  paymentDays: number | null;
  creditLimit: string | null;
  createdAt: string;
  contact: { phone?: string; email?: string; address?: string };
  priceTable: { id: string; name: string; discountPct: string } | null;
  salesperson: { id: string; name: string } | null;
  lastVisit: { visitedOn: string; note: string; by: string } | null;
  lastPurchase: { number: string; at: string; total: string } | null;
  lastPayment: null;
  spentThisYear: string;
  spentByYear: Array<{ year: number; total: string; orders: number }>;
  cores: { pendingQty: string; pendingValue: string; creditDue: string };
  returnsCreditDue: string;
  erasedAt: string | null;
}
interface PriceTable {
  id: string;
  name: string;
  discountPct: string;
  active: boolean;
  customers: number;
}
interface Visit {
  id: string;
  visitedOn: string;
  note: string;
  by: string;
}

/** Countries offered in the form (any ISO code is accepted by the API). */
const COUNTRIES: Array<[string, string]> = [
  ['PT', 'Portugal'],
  ['ES', 'Espanha'],
  ['FR', 'França'],
  ['DE', 'Alemanha'],
  ['IT', 'Itália'],
  ['GB', 'Reino Unido'],
  ['NL', 'Países Baixos'],
  ['BE', 'Bélgica'],
  ['LU', 'Luxemburgo'],
  ['CH', 'Suíça'],
  ['AO', 'Angola'],
  ['BR', 'Brasil'],
  ['CV', 'Cabo Verde'],
  ['MZ', 'Moçambique'],
];
/** Portuguese districts and autonomous regions (free text for other countries). */
const PT_REGIONS = [
  'Aveiro',
  'Beja',
  'Braga',
  'Bragança',
  'Castelo Branco',
  'Coimbra',
  'Évora',
  'Faro',
  'Guarda',
  'Leiria',
  'Lisboa',
  'Portalegre',
  'Porto',
  'Santarém',
  'Setúbal',
  'Viana do Castelo',
  'Vila Real',
  'Viseu',
  'Região Autónoma dos Açores',
  'Região Autónoma da Madeira',
];
const countryName = (code: string) => COUNTRIES.find(([c]) => c === code)?.[1] ?? code;
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Lisbon' });

const EMPTY = {
  kind: 'BUSINESS',
  name: '',
  taxId: '',
  country: 'PT',
  region: '',
  city: '',
  address: '',
  phone: '',
  email: '',
  salespersonId: '',
  priceTableId: '',
  invoiceType: 'FATURA_RECIBO',
  paymentDays: '30',
  creditLimit: '',
  note: '',
  active: true,
};
type FormState = typeof EMPTY;

function toForm(c: CustomerDetail): FormState {
  return {
    kind: c.kind,
    name: c.name,
    taxId: c.taxId ?? '',
    country: c.country,
    region: c.region ?? '',
    city: c.city ?? '',
    address: c.contact.address ?? '',
    phone: c.contact.phone ?? '',
    email: c.contact.email ?? '',
    salespersonId: c.salesperson?.id ?? '',
    priceTableId: c.priceTable?.id ?? '',
    invoiceType: c.invoiceType,
    paymentDays: String(c.paymentDays ?? 30),
    creditLimit: c.creditLimit ? c.creditLimit.replace('.', ',') : '',
    note: c.note ?? '',
    active: c.active,
  };
}

/** Body for POST/PUT: empty optional fields become null (clears them on change). */
function toBody(f: FormState, editing: boolean) {
  return {
    kind: f.kind,
    name: f.name,
    taxId: f.taxId || null,
    contact: { phone: f.phone, email: f.email, address: f.address },
    country: f.country,
    region: f.region,
    city: f.city,
    salespersonId: f.salespersonId || null,
    priceTableId: f.priceTableId || null,
    invoiceType: f.invoiceType,
    ...(f.invoiceType === 'FATURA' ? { paymentDays: f.paymentDays } : {}),
    creditLimit: f.creditLimit || null,
    note: f.note,
    ...(editing ? { active: f.active } : {}),
  };
}

/** Label → value rows. */
function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-soft">{k}</dt>
          <dd>{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function CustomerForm({
  initial,
  editId,
  onDone,
  onCancel,
}: {
  initial: FormState;
  editId?: string;
  onDone: (id: string) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState(initial);
  const set = (patch: Partial<FormState>) => setF({ ...f, ...patch });
  const people = useLoad(() => api<Array<{ id: string; name: string }>>('GET', '/api/sales/salespeople'), []);
  const tables = useLoad(() => api<PriceTable[]>('GET', '/api/sales/price-tables'), []);
  const a = useAction();
  return (
    <Panel title={editId ? 'Editar cliente' : 'Novo cliente'}>
      {a.error !== undefined && <ErrorNotice error={a.error} />}
      <Form
        className="space-y-4"
        onSubmit={() =>
          void a.run(async () => {
            const r = editId
              ? await api<{ id: string }>('PUT', `/api/sales/customers/${editId}`, toBody(f, true))
              : await api<{ id: string }>('POST', '/api/sales/customers', toBody(f, false));
            onDone(r.id);
          })
        }
      >
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-[13px] font-semibold">Identificação</legend>
          <Select
            label="Tipo"
            value={f.kind}
            onChange={(v) => set({ kind: v })}
            options={[
              { value: 'BUSINESS', label: 'Empresa' },
              { value: 'PRIVATE', label: 'Particular' },
            ]}
          />
          <Field
            label="NIF"
            value={f.taxId}
            onChange={(v) => set({ taxId: v })}
            maxLength={30}
            hint="9 dígitos; estrangeiro com o prefixo do país"
          />
          <div className="sm:col-span-2">
            <Field label="Nome" value={f.name} onChange={(v) => set({ name: v })} required maxLength={120} />
          </div>
        </fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-[13px] font-semibold">Morada e contactos</legend>
          <Select
            label="País"
            value={f.country}
            onChange={(v) => set({ country: v, region: '' })}
            options={COUNTRIES.map(([value, label]) => ({ value, label }))}
          />
          {f.country === 'PT' ? (
            <Select
              label="Distrito / região"
              value={f.region}
              onChange={(v) => set({ region: v })}
              options={[{ value: '', label: '—' }, ...PT_REGIONS.map((r) => ({ value: r, label: r }))]}
            />
          ) : (
            <Field label="Distrito / região" value={f.region} onChange={(v) => set({ region: v })} maxLength={80} />
          )}
          <Field label="Cidade" value={f.city} onChange={(v) => set({ city: v })} maxLength={80} />
          <Field
            label="Morada"
            value={f.address}
            onChange={(v) => set({ address: v })}
            maxLength={300}
            autoComplete="off"
            hint="Rua, número e código postal"
          />
          <Field label="Telefone" value={f.phone} onChange={(v) => set({ phone: v })} maxLength={40} autoComplete="off" />
          <Field label="E-mail" type="email" value={f.email} onChange={(v) => set({ email: v })} maxLength={120} autoComplete="off" />
        </fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-[13px] font-semibold">Condições comerciais</legend>
          <Select
            label="Comercial"
            value={f.salespersonId}
            onChange={(v) => set({ salespersonId: v })}
            options={[{ value: '', label: 'Sem comercial' }, ...(people.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
          <Select
            label="Tabela de preços"
            value={f.priceTableId}
            onChange={(v) => set({ priceTableId: v })}
            options={[
              { value: '', label: 'Preço base (sem desconto)' },
              ...(tables.data ?? [])
                .filter((t) => t.active || t.id === f.priceTableId)
                .map((t) => ({ value: t.id, label: `${t.name} · ${fmtQty(t.discountPct)} %` })),
            ]}
          />
          <Select
            label="Faturação"
            value={f.invoiceType}
            onChange={(v) => set({ invoiceType: v })}
            options={[
              { value: 'FATURA_RECIBO', label: 'Fatura-Recibo (pago no ato)' },
              { value: 'FATURA', label: 'Fatura (pagamento a prazo)' },
            ]}
          />
          {f.invoiceType === 'FATURA' && (
            <Field
              label="Prazo de pagamento (dias)"
              value={f.paymentDays}
              onChange={(v) => set({ paymentDays: v })}
              inputMode="numeric"
              maxLength={3}
              required
            />
          )}
          <Field
            label="Plafond (€)"
            value={f.creditLimit}
            onChange={(v) => set({ creditLimit: v })}
            inputMode="decimal"
            maxLength={16}
            hint="Vazio = sem plafond definido"
          />
        </fieldset>
        <Field label="Nota" value={f.note} onChange={(v) => set({ note: v })} maxLength={500} />
        {editId && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />
            Ativo (pode receber encomendas)
          </label>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={a.busy}>
            {editId ? 'Guardar cliente' : 'Criar cliente'}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      </Form>
    </Panel>
  );
}

function Visits({ id, manage, onAdded }: { id: string; manage: boolean; onAdded: () => void }) {
  const list = useLoad(() => api<Visit[]>('GET', `/api/sales/customers/${id}/visits`), [id]);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const a = useAction();
  return (
    <Panel title="Visitas">
      {a.error !== undefined && <ErrorNotice error={a.error} />}
      {manage && (
        <Form
          className="mb-4 grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end"
          onSubmit={() =>
            void a.run(async () => {
              await api('POST', `/api/sales/customers/${id}/visits`, { visitedOn: date, note });
              setNote('');
              list.reload();
              onAdded();
            }, 'Visita registada.')
          }
        >
          <Field label="Data da visita" type="date" value={date} onChange={setDate} required />
          <Field label="O que aconteceu" value={note} onChange={setNote} maxLength={1000} required />
          <Button type="submit" disabled={a.busy}>
            Registar visita
          </Button>
        </Form>
      )}
      {a.message && <Notice kind="ok">{a.message}</Notice>}
      {list.loading ? (
        <Loading />
      ) : (
        <Table
          rows={list.data ?? []}
          rowKey={(v) => v.id}
          empty="Sem visitas registadas."
          cols={[
            { h: 'Data', c: (v) => <span className="whitespace-nowrap">{day(v.visitedOn)}</span> },
            { h: 'Notas', c: (v) => v.note },
            { h: 'Por', c: (v) => v.by },
          ]}
        />
      )}
    </Panel>
  );
}

function CustomerCard({ c, manage, onEdit, reload }: { c: CustomerDetail; manage: boolean; onEdit: () => void; reload: () => void }) {
  const address = [c.contact.address, c.city, c.region, countryName(c.country)].filter(Boolean).join(', ');
  return (
    <div className="space-y-4">
      <section aria-label={`Cliente ${c.name}`}>
        <Panel title={`${c.number} · ${c.name}`}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {c.active ? <Pill tone="ok">Ativo</Pill> : <Pill>Desativado</Pill>}
            <span className="text-[13px] text-ink-soft">Cliente desde {fmtDate(c.createdAt)}</span>
            {manage && (
              <Button small variant="secondary" onClick={onEdit}>
                Editar
              </Button>
            )}
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Facts
              rows={[
                ['Tipo', c.kind === 'BUSINESS' ? 'Empresa' : 'Particular'],
                ['NIF', c.taxId],
                ['Morada', address || null],
                ['Telefone', c.contact.phone],
                ['E-mail', c.contact.email],
                ['Nota', c.note],
              ]}
            />
            <Facts
              rows={[
                ['Comercial', c.salesperson?.name],
                ['Tabela de preços', c.priceTable ? `${c.priceTable.name} · ${fmtQty(c.priceTable.discountPct)} % desc.` : 'Preço base'],
                ['Faturação', c.invoiceType === 'FATURA' ? `Fatura · ${c.paymentDays} dias` : 'Fatura-Recibo (pago no ato)'],
                ['Plafond', c.creditLimit ? fmtMoney(c.creditLimit) : 'Sem plafond definido'],
              ]}
            />
          </div>
        </Panel>
      </section>
      <Panel title="Atividade">
        <div className="grid gap-6 xl:grid-cols-2">
          <Facts
            rows={[
              ['Última visita', c.lastVisit ? `${day(c.lastVisit.visitedOn)} · ${c.lastVisit.by} — ${c.lastVisit.note}` : 'Sem visitas'],
              [
                'Última compra',
                c.lastPurchase
                  ? `${fmtDate(c.lastPurchase.at)} · ${c.lastPurchase.number} · ${fmtMoney(c.lastPurchase.total)}`
                  : 'Sem compras',
              ],
              ['Último pagamento', 'Sem pagamentos registados (chegam com a faturação)'],
              ['Gasto este ano', fmtMoney(c.spentThisYear)],
              [
                'Cascos por devolver',
                Number(c.cores.pendingQty) > 0 ? `${fmtQty(c.cores.pendingQty)} · ${fmtMoney(c.cores.pendingValue)} de caução` : 'Nenhum',
              ],
              ['Crédito de cascos por emitir', fmtMoney(c.cores.creditDue)],
              ['Crédito de devoluções por emitir', fmtMoney(c.returnsCreditDue)],
            ]}
          />
          <Table
            rows={c.spentByYear}
            rowKey={(y) => String(y.year)}
            empty="Sem compras confirmadas."
            cols={[
              { h: 'Ano', c: (y) => y.year },
              { h: 'Encomendas', c: (y) => y.orders, num: true },
              { h: 'Total c/ IVA', c: (y) => fmtMoney(y.total), num: true },
            ]}
          />
        </div>
        <p className="mt-3 text-[13px] text-ink-soft">
          Compras = encomendas confirmadas (com IVA), por ano civil. O ano recomeça a 1 de janeiro; os anos anteriores ficam no histórico.
        </p>
      </Panel>
      <Visits id={c.id} manage={manage} onAdded={reload} />
      <PersonalData c={c} onErased={reload} />
    </div>
  );
}

/** RGPD: export everything held about the customer, or erase the personal data (administrators). */
function PersonalData({ c, onErased }: { c: CustomerDetail; onErased: () => void }) {
  const { session, withStepUp } = useSession();
  const [confirm, setConfirm] = useState('');
  const a = useAction();
  if (session?.user.role !== 'ADMIN') return null;
  const download = () =>
    void a.run(async () => {
      const data = await withStepUp(() => api('GET', `/api/sales/customers/${c.id}/export`));
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `dados-${c.number}.json`;
      link.click();
      URL.revokeObjectURL(url);
    }, 'Ficheiro com os dados do cliente descarregado.');
  return (
    <Panel title="Dados pessoais (RGPD)">
      {c.erasedAt ? (
        <p className="text-sm">Dados pessoais apagados em {fmtDate(c.erasedAt)}. As encomendas ficam, sem dados pessoais.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">
            Exportar: ficheiro com tudo o que a empresa guarda sobre o cliente (ficha, contactos, visitas, encomendas, pesquisas, cascos,
            devoluções). Apagar: retira nome, NIF, contactos, morada, notas e visitas, e desliga pesquisas e veículos; as encomendas ficam
            como «Cliente apagado». Ambos pedem nova verificação e ficam no registo de auditoria.
          </p>
          <Button variant="secondary" disabled={a.busy} onClick={download}>
            Exportar dados do cliente
          </Button>
          <Form
            className="flex flex-wrap items-end gap-2"
            onSubmit={() =>
              void a.run(async () => {
                await withStepUp(() => api('POST', `/api/sales/customers/${c.id}/erase`));
                setConfirm('');
                onErased();
              }, 'Dados pessoais apagados.')
            }
          >
            <Field label={`Para apagar, escreva ${c.number}`} value={confirm} onChange={setConfirm} maxLength={40} />
            <Button type="submit" variant="secondary" disabled={a.busy || confirm.trim() !== c.number}>
              Apagar dados pessoais
            </Button>
          </Form>
        </div>
      )}
      <ErrorNotice error={a.error} />
      {a.message && <Notice kind="ok">{a.message}</Notice>}
    </Panel>
  );
}

/** Customers of the company. */
export function CustomersPage() {
  const { can } = useSession();
  const manage = can('sales.manage');
  const [q, setQ] = useState('');
  const [person, setPerson] = useState('');
  const people = useLoad(() => api<Array<{ id: string; name: string }>>('GET', '/api/sales/salespeople'), []);
  const params = new URLSearchParams({ includeInactive: 'true', ...(q ? { q } : {}), ...(person ? { salespersonId: person } : {}) });
  const list = useLoad(() => api<CustomerRow[]>('GET', `/api/sales/customers?${params}`), [q, person]);
  const [openId, setOpenId] = useState<string>();
  const [mode, setMode] = useState<'view' | 'new' | 'edit'>('view');
  const doc = useLoad(() => (openId ? api<CustomerDetail>('GET', `/api/sales/customers/${openId}`) : Promise.resolve(undefined)), [openId]);
  const [saved, setSaved] = useState('');
  const open = (id: string) => (setOpenId(id), setMode('view'), setSaved(''));
  return (
    <Page
      title="Clientes"
      purpose="Clientes da empresa: morada, comercial, tabela de preços, condições de faturação, visitas e compras."
      actions={
        manage && (
          <Button onClick={() => (setMode('new'), setSaved(''))} disabled={mode === 'new'}>
            Novo cliente
          </Button>
        )
      }
    >
      {saved && <Notice kind="ok">{saved}</Notice>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title="Lista">
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <Field label="Procurar cliente" value={q} onChange={setQ} placeholder="Nome, número, NIF ou cidade…" />
            <Select
              label="Comercial"
              value={person}
              onChange={setPerson}
              options={[{ value: '', label: 'Todos' }, ...(people.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
            />
          </div>
          {list.error !== undefined && <ErrorNotice error={list.error} />}
          {list.loading ? (
            <Loading />
          ) : (
            <Table
              rows={list.data ?? []}
              rowKey={(c) => c.id}
              empty="Sem clientes."
              onRowClick={(c) => open(c.id)}
              cols={[
                {
                  h: 'Cliente',
                  c: (c) => (
                    <Button variant="ghost" small onClick={() => open(c.id)}>
                      <span className="text-left">
                        {c.name}
                        <span className="block font-mono text-xs text-ink-soft">{c.number}</span>
                      </span>
                    </Button>
                  ),
                },
                { h: 'Cidade', c: (c) => c.city ?? '—' },
                { h: 'Comercial', c: (c) => c.salesperson ?? '—' },
                { h: 'Tabela', c: (c) => c.priceTable ?? 'Base' },
                { h: 'Estado', c: (c) => (c.active ? <Pill tone="ok">Ativo</Pill> : <Pill>Desativado</Pill>) },
              ]}
            />
          )}
        </Panel>
        <div>
          {mode === 'new' ? (
            <CustomerForm
              key="new"
              initial={EMPTY}
              onCancel={() => setMode('view')}
              onDone={(id) => (list.reload(), open(id), setSaved('Cliente criado.'))}
            />
          ) : mode === 'edit' && doc.data ? (
            <CustomerForm
              key={doc.data.id}
              initial={toForm(doc.data)}
              editId={doc.data.id}
              onCancel={() => setMode('view')}
              onDone={() => (list.reload(), doc.reload(), setMode('view'), setSaved('Cliente guardado.'))}
            />
          ) : doc.loading && openId && doc.data?.id !== openId ? (
            // Keep the card mounted while it refreshes (its visit form shows the confirmation).

            <Loading />
          ) : doc.data ? (
            <CustomerCard c={doc.data} manage={manage} onEdit={() => setMode('edit')} reload={doc.reload} />
          ) : (
            <Panel title="Ficha do cliente">Escolha um cliente da lista{manage ? ' ou crie um novo' : ''}.</Panel>
          )}
        </div>
      </div>
    </Page>
  );
}

/** Price tables: a name and a discount over the articles' sale price (administrators). */
export function PriceTablesPage() {
  const list = useLoad(() => api<PriceTable[]>('GET', '/api/sales/price-tables'), []);
  const [editId, setEditId] = useState<string>();
  const [name, setName] = useState('');
  const [discount, setDiscount] = useState('');
  const a = useAction();
  const reset = () => (setEditId(undefined), setName(''), setDiscount(''));
  return (
    <Page
      title="Tabelas de preços"
      purpose="Cada cliente fica numa tabela; a tabela dá o desconto sobre o preço de venda dos artigos nas novas encomendas."
    >
      {a.error !== undefined && <ErrorNotice error={a.error} />}
      {a.message && <Notice kind="ok">{a.message}</Notice>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Tabelas">
          {list.loading ? (
            <Loading />
          ) : (
            <Table
              rows={list.data ?? []}
              rowKey={(p) => p.id}
              empty="Sem tabelas: os clientes pagam o preço base."
              cols={[
                { h: 'Nome', c: (p) => p.name },
                { h: 'Desconto', c: (p) => `${fmtQty(p.discountPct)} %`, num: true },
                { h: 'Clientes', c: (p) => p.customers, num: true },
                { h: 'Estado', c: (p) => (p.active ? <Pill tone="ok">Ativa</Pill> : <Pill>Desativada</Pill>) },
                {
                  h: 'Ação',
                  c: (p) => (
                    <div className="flex gap-1">
                      <Button
                        small
                        variant="secondary"
                        onClick={() => (setEditId(p.id), setName(p.name), setDiscount(p.discountPct.replace('.', ',')))}
                      >
                        Editar
                      </Button>
                      <Button
                        small
                        variant="ghost"
                        onClick={() =>
                          void a.run(
                            () => api('PUT', `/api/sales/price-tables/${p.id}`, { active: !p.active }).then(list.reload),
                            p.active ? 'Tabela desativada.' : 'Tabela ativada.',
                          )
                        }
                      >
                        {p.active ? 'Desativar' : 'Ativar'}
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Panel>
        <Panel title={editId ? 'Editar tabela' : 'Nova tabela'}>
          <Form
            className="space-y-3"
            onSubmit={() =>
              void a.run(
                async () => {
                  if (editId) await api('PUT', `/api/sales/price-tables/${editId}`, { name, discountPct: discount });
                  else await api('POST', '/api/sales/price-tables', { name, discountPct: discount });
                  reset();
                  list.reload();
                },
                editId ? 'Tabela guardada.' : 'Tabela criada.',
              )
            }
          >
            <Field label="Nome da tabela" value={name} onChange={setName} required maxLength={80} placeholder="Ex.: Oficinas, Revenda…" />
            <Field label="Desconto (%)" value={discount} onChange={setDiscount} required inputMode="decimal" maxLength={6} />
            <p className="text-[13px] text-ink-soft">
              Mudar o desconto vale para as novas encomendas; as já criadas mantêm os seus preços.
            </p>
            <div className="flex gap-2">
              <Button type="submit" disabled={a.busy}>
                {editId ? 'Guardar tabela' : 'Criar tabela'}
              </Button>
              {editId && (
                <Button variant="secondary" onClick={reset}>
                  Cancelar
                </Button>
              )}
            </div>
          </Form>
        </Panel>
      </div>
    </Page>
  );
}
