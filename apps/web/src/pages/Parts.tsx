/**
 * @file Sales: parts search (ADR-0041) — vehicle identification by plate or VIN with its search
 * history, cross-reference and technical-attribute search with stock and price, cores (cascos)
 * and the Sales settings (core options, prepared integrations).
 * @module web/pages
 */
import { type ReactNode, useState } from 'react';
import { api, fmtDate, fmtMoney, fmtQty } from '../api';
import { Button, ErrorNotice, Field, Form, Loading, Notice, Page, Panel, Pill, Select, Table, useAction, useLoad } from '../components/ui';
import { addToDraft, setDraft, useSalesDraft } from '../sales-draft';
import { useSession } from '../session';
import { type FamilyRow, familyLabel, loadFamilies } from '../wms-data';

interface CustomerOption {
  id: string;
  number: string;
  name: string;
}
interface Vehicle {
  id: string;
  plate: string | null;
  vin: string | null;
  make: string;
  model: string | null;
  version: string | null;
  year: number | null;
  engineCode: string | null;
  engineCc: number | null;
  powerKw: number | null;
  fuel: string | null;
  source: 'MANUAL' | 'PROVIDER';
  provider: string | null;
}
interface IdentifyResult {
  searchId: string;
  queryType: 'PLATE' | 'VIN';
  query: string;
  outcome: 'FOUND' | 'NOT_FOUND';
  vehicle: Vehicle | null;
  decoded: { make: string | null; modelYear: number | null; checkDigitOk: boolean; wmi: string } | null;
  provider: string | null;
  providerError: boolean;
}
interface SearchRow {
  id: string;
  createdAt: string;
  queryType: string;
  query: string;
  outcome: 'FOUND' | 'NOT_FOUND' | 'ADDED';
  userName: string;
  customerNumber: string | null;
  customerName: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
}

const FUELS: Array<{ value: string; label: string }> = [
  { value: 'GASOLINA', label: 'Gasolina' },
  { value: 'GASOLEO', label: 'Gasóleo' },
  { value: 'GPL', label: 'GPL' },
  { value: 'GNV', label: 'Gás natural' },
  { value: 'ELETRICO', label: 'Elétrico' },
  { value: 'HIBRIDO', label: 'Híbrido' },
  { value: 'HIBRIDO_PLUGIN', label: 'Híbrido plug-in' },
  { value: 'OUTRO', label: 'Outro' },
];
const fuelLabel = (f: string | null) => FUELS.find((x) => x.value === f)?.label ?? null;
const vehicleLabel = (v: Pick<Vehicle, 'plate' | 'vin' | 'make' | 'model' | 'year'>) =>
  [v.plate ?? v.vin, v.make, v.model, v.year].filter(Boolean).join(' ');
const OUTCOME: Record<SearchRow['outcome'], [string, 'ok' | 'warn' | 'neutral']> = {
  FOUND: ['Encontrado', 'ok'],
  NOT_FOUND: ['Não encontrado', 'warn'],
  ADDED: ['Registado à mão', 'neutral'],
};
const loadCustomers = () => api<CustomerOption[]>('GET', '/api/sales/customers');

/** Label / value list (empty values shown as a dash). */
function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-soft">{k}</dt>
          <dd>{v === null || v === undefined || v === '' ? '—' : v}</dd>
        </div>
      ))}
    </dl>
  );
}

function VehicleFacts({ v }: { v: Vehicle }) {
  const engine = [v.engineCode, v.engineCc && `${v.engineCc} cm³`, v.powerKw && `${v.powerKw} kW`].filter(Boolean).join(' · ');
  return (
    <Facts
      rows={[
        ['Matrícula', v.plate && <span className="font-mono">{v.plate}</span>],
        ['VIN', v.vin && <span className="font-mono">{v.vin}</span>],
        ['Marca', v.make],
        ['Modelo', v.model],
        ['Versão', v.version],
        ['Ano', v.year],
        ['Motor', engine || null],
        ['Combustível', fuelLabel(v.fuel)],
        ['Origem dos dados', v.source === 'PROVIDER' ? `Fornecedor ${v.provider}` : 'Registo manual'],
      ]}
    />
  );
}

/** Manual entry of a vehicle the search did not find, pre-filled from the plate/VIN typed. */
function VehicleForm({ result, onSaved }: { result: IdentifyResult; onSaved: (v: { id: string; label: string }) => void }) {
  const [v, setV] = useState({
    plate: result.queryType === 'PLATE' ? result.query : '',
    vin: result.queryType === 'VIN' ? result.query : '',
    make: result.decoded?.make ?? '',
    model: '',
    version: '',
    year: result.decoded?.modelYear ? String(result.decoded.modelYear) : '',
    engineCode: '',
    engineCc: '',
    powerKw: '',
    fuel: '',
  });
  const a = useAction();
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  return (
    <section aria-label="Registar veículo">
      <h3 className="mb-2 text-sm font-semibold">Registar o veículo</h3>
      <p className="mb-3 text-[13px] text-ink-soft">
        Fica guardado: a próxima pesquisa desta matrícula ou VIN encontra-o.
        {result.decoded?.modelYear && ' O ano lido do VIN é indicativo — confirme no documento do veículo.'}
      </p>
      <Form
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={() =>
          void a.run(async () => {
            const body: Record<string, unknown> = { make: v.make, searchId: result.searchId };
            for (const k of ['plate', 'vin', 'model', 'version', 'engineCode', 'fuel'] as const) if (v[k].trim()) body[k] = v[k].trim();
            for (const k of ['year', 'engineCc', 'powerKw'] as const) if (v[k].trim()) body[k] = Number(v[k]);
            const r = await api<{ id: string }>('POST', '/api/sales/vehicles', body);
            onSaved({
              id: r.id,
              label: vehicleLabel({
                plate: v.plate || null,
                vin: v.vin || null,
                make: v.make,
                model: v.model || null,
                year: v.year ? Number(v.year) : null,
              }),
            });
          })
        }
      >
        <Field label="Matrícula" value={v.plate} onChange={(x) => set({ plate: x })} maxLength={10} placeholder="AA-00-AA" />
        <Field label="VIN (n.º de quadro)" value={v.vin} onChange={(x) => set({ vin: x })} maxLength={17} />
        <Field label="Marca" value={v.make} onChange={(x) => set({ make: x })} required maxLength={40} />
        <Field label="Modelo" value={v.model} onChange={(x) => set({ model: x })} maxLength={60} />
        <Field label="Versão" value={v.version} onChange={(x) => set({ version: x })} maxLength={80} />
        <Field label="Ano" value={v.year} onChange={(x) => set({ year: x })} inputMode="numeric" maxLength={4} />
        <Field label="Código do motor" value={v.engineCode} onChange={(x) => set({ engineCode: x })} maxLength={30} />
        <Field label="Cilindrada (cm³)" value={v.engineCc} onChange={(x) => set({ engineCc: x })} inputMode="numeric" maxLength={5} />
        <Field label="Potência (kW)" value={v.powerKw} onChange={(x) => set({ powerKw: x })} inputMode="numeric" maxLength={4} />
        <Select label="Combustível" value={v.fuel} onChange={(x) => set({ fuel: x })} options={[{ value: '', label: '—' }, ...FUELS]} />
        <div className="flex items-end sm:col-span-2 lg:col-span-3">
          <Button type="submit" disabled={a.busy}>
            Guardar veículo
          </Button>
        </div>
      </Form>
      <ErrorNotice error={a.error} />
    </section>
  );
}

/** Carries customer and vehicle to the order in preparation and opens the parts search. */
function FindParts({ customerId, vehicle }: { customerId: string; vehicle: { id: string; label: string } }) {
  return (
    <div className="mt-4">
      <Button
        onClick={() => {
          setDraft({ vehicle, ...(customerId ? { customerId } : {}) });
          window.location.hash = '#/vendas/pesquisa';
        }}
      >
        Procurar peças para este veículo
      </Button>
    </div>
  );
}

/** Identification by plate or VIN, with the search history. */
export function IdentificationPage() {
  const customers = useLoad(loadCustomers, []);
  const [customerId, setCustomerId] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<IdentifyResult>();
  const [saved, setSaved] = useState<{ id: string; label: string }>();
  const history = useLoad(
    () => api<SearchRow[]>('GET', `/api/sales/vehicle-searches${customerId ? `?customerId=${customerId}` : ''}`),
    [customerId],
  );
  const a = useAction();
  const q = query.trim();
  const identify = () =>
    void a.run(async () => {
      setSaved(undefined);
      setResult(await api<IdentifyResult>('POST', '/api/sales/vehicles/identify', { query: q, ...(customerId ? { customerId } : {}) }));
      history.reload();
    });
  return (
    <Page
      title="Identificação do veículo"
      purpose="Identifique o veículo do cliente pela matrícula ou pelo VIN. Cada pesquisa fica no histórico com o utilizador e o cliente."
      steps={['Escolha o cliente (opcional)', 'Escreva a matrícula ou o VIN', 'Se não existir, registe-o uma vez']}
    >
      <Notice kind="info">
        Sem fornecedor de dados ligado: a pesquisa encontra os veículos já registados nesta empresa. O IMT não tem consulta aberta; a
        identificação automática por matrícula (e o TecDoc) liga-se em Vendas → Definições quando houver contrato.
      </Notice>
      <Panel>
        <Form className="grid items-end gap-3 md:grid-cols-[1fr_1fr_auto]" onSubmit={identify}>
          <Select
            label="Cliente"
            value={customerId}
            onChange={setCustomerId}
            options={[
              { value: '', label: '— sem cliente —' },
              ...(customers.data ?? []).map((c) => ({ value: c.id, label: `${c.number} · ${c.name}` })),
            ]}
          />
          <Field
            label="Matrícula ou VIN"
            value={query}
            onChange={setQuery}
            required
            autoFocus
            maxLength={25}
            placeholder="AA-00-AA ou 17 caracteres"
            hint="Formatos AA-00-00, 00-00-AA, 00-AA-00, AA-00-AA ou VIN de 17 caracteres."
          />
          <Button type="submit" disabled={a.busy || !q}>
            Identificar
          </Button>
        </Form>
        <ErrorNotice error={a.error ?? customers.error} />
      </Panel>
      {result && (
        <section aria-label="Resultado da identificação">
          <Panel title={`${result.queryType === 'PLATE' ? 'Matrícula' : 'VIN'} ${result.query}`}>
            {result.vehicle ? (
              <>
                <div className="mb-3">
                  <Pill tone="ok">Veículo identificado</Pill>
                </div>
                <VehicleFacts v={result.vehicle} />
                <FindParts customerId={customerId} vehicle={{ id: result.vehicle.id, label: vehicleLabel(result.vehicle) }} />
              </>
            ) : saved ? (
              <>
                <Notice kind="ok">Veículo registado. A próxima pesquisa encontra-o.</Notice>
                <FindParts customerId={customerId} vehicle={saved} />
              </>
            ) : (
              <div className="space-y-4">
                <Notice kind="info">
                  Veículo não registado.
                  {result.providerError && ' O fornecedor de dados não respondeu; tente mais tarde ou registe à mão.'}
                </Notice>
                {result.decoded && (
                  <Facts
                    rows={[
                      ['Fabricante (VIN)', result.decoded.make ?? `Código ${result.decoded.wmi} sem correspondência`],
                      ['Ano do modelo (VIN)', result.decoded.modelYear && `${result.decoded.modelYear} (indicativo)`],
                      ['Dígito de controlo', result.decoded.checkDigitOk ? 'Correto' : 'Não confere (normal em VIN europeus)'],
                    ]}
                  />
                )}
                <VehicleForm result={result} onSaved={(v) => (setSaved(v), history.reload())} />
              </div>
            )}
          </Panel>
        </section>
      )}
      <Panel title={customerId ? 'Histórico de pesquisas deste cliente' : 'Histórico de pesquisas'}>
        {history.loading && !history.data ? (
          <Loading />
        ) : (
          <Table
            rows={history.data ?? []}
            rowKey={(r) => r.id}
            empty="Sem pesquisas."
            cols={[
              { h: 'Data', c: (r) => <span className="whitespace-nowrap">{fmtDate(r.createdAt)}</span> },
              { h: 'Utilizador', c: (r) => r.userName },
              { h: 'Cliente', c: (r) => (r.customerNumber ? `${r.customerNumber} · ${r.customerName}` : '—') },
              {
                h: 'Pesquisa',
                c: (r) => (
                  <>
                    <span className="text-xs text-ink-soft">{r.queryType === 'PLATE' ? 'Matrícula ' : 'VIN '}</span>
                    <span className="font-mono">{r.query}</span>
                  </>
                ),
              },
              { h: 'Resultado', c: (r) => <Pill tone={OUTCOME[r.outcome][1]}>{OUTCOME[r.outcome][0]}</Pill> },
              { h: 'Veículo', c: (r) => (r.make ? [r.make, r.model, r.year].filter(Boolean).join(' ') : '—') },
            ]}
          />
        )}
        <ErrorNotice error={history.error} />
      </Panel>
    </Page>
  );
}

// ---------------------------------------------------------------- parts search

interface Xref {
  ref: string;
  articles: Array<{ id: string; code: string; brand: string; description: string }>;
  supersessions: Array<{
    oldBrand: string;
    oldReference: string;
    kind: 'SUPERSEDED' | 'OBSOLETE';
    note: string | null;
    current: { id: string; code: string; brand: string; description: string } | null;
    via: Array<{ code: string; brand: string }>;
  }>;
  replaces: Array<{ oldBrand: string; oldReference: string; kind: string }>;
  equivalents: Array<{ brand: string; reference: string; kind: 'OEM' | 'AFTERMARKET'; skuId: string | null; description: string | null }>;
}
interface Attribute {
  id: string;
  name: string;
  unit: string | null;
  dataType: 'NUMBER' | 'TEXT';
  familyName: string | null;
}
interface StockArticle {
  id: string;
  code: string;
  brand: string;
  description: string;
  available: string;
  availability: string;
  salePrice: string | null;
  salePriceWithVat: string | null;
}
const AVAIL: Record<string, [string, 'ok' | 'warn' | 'danger']> = {
  EM_STOCK: ['Em stock', 'ok'],
  STOCK_BAIXO: ['Stock baixo', 'warn'],
  SEM_STOCK: ['Sem stock', 'danger'],
};

/** Cross-reference and technical search with free stock and price in the active warehouse. */
export function PartsSearchPage() {
  const { activeWh, can } = useSession();
  const wh = activeWh!.id;
  const draft = useSalesDraft();
  const families = useLoad(loadFamilies, []);
  const [ref, setRef] = useState('');
  const [familyId, setFamilyId] = useState('');
  const attrs = useLoad(
    () => (familyId ? api<Attribute[]>('GET', `/api/wms/attributes?familyId=${familyId}`) : Promise.resolve([] as Attribute[])),
    [familyId],
  );
  const [ranges, setRanges] = useState<Record<string, { min: string; max: string; text: string }>>({});
  const [xref, setXref] = useState<Xref | null>(null);
  const [found, setFound] = useState<StockArticle[]>();
  const a = useAction();
  const fams: FamilyRow[] = families.data ?? [];
  const filters = Object.entries(ranges).flatMap(([id, r]) =>
    r.text.trim() ? [`${id}=${r.text.trim()}`] : r.min.trim() || r.max.trim() ? [`${id}:${r.min.trim()}:${r.max.trim()}`] : [],
  );
  const search = () =>
    void a.run(async () => {
      const p = new URLSearchParams();
      if (ref.trim()) p.set('q', ref.trim());
      if (familyId) p.set('familyId', familyId);
      for (const f of filters) p.append('attr', f);
      p.set('limit', '50');
      const [x, list] = await Promise.all([
        ref.trim() ? api<Xref>('GET', `/api/wms/cross-reference?ref=${encodeURIComponent(ref.trim())}`) : Promise.resolve(null),
        api<StockArticle[]>('GET', `/api/sales/w/${wh}/articles?${p.toString()}`),
      ]);
      setXref(x);
      setFound(list);
    });
  const setRange = (id: string, patch: Partial<{ min: string; max: string; text: string }>) =>
    setRanges({ ...ranges, [id]: { min: '', max: '', text: '', ...ranges[id], ...patch } });
  return (
    <Page
      title="Pesquisa de peças"
      purpose={`Uma referência (de origem, de outra marca ou antiga) leva a todos os equivalentes, com stock em ${activeWh!.code} e preço.`}
      steps={['Escreva a referência ou escolha a família', 'Filtre por medidas', 'Veja equivalentes, stock e preço']}
    >
      {(draft.vehicle || draft.lines.length > 0) && (
        <Notice kind="info">
          Encomenda em preparação{draft.vehicle && ` para ${draft.vehicle.label}`}: {draft.lines.length} artigo(s).{' '}
          <a className="font-medium underline" href="#/vendas">
            Abrir a encomenda
          </a>
        </Notice>
      )}
      <Panel>
        <Form className="space-y-3" onSubmit={search}>
          <div className="grid items-end gap-3 md:grid-cols-[2fr_1fr_auto]">
            <Field label="Referência" value={ref} onChange={setRef} autoFocus maxLength={40} placeholder="OEM, aftermarket ou antiga" />
            <Select
              label="Família"
              value={familyId}
              onChange={(x) => (setFamilyId(x), setRanges({}))}
              options={[{ value: '', label: 'Todas' }, ...fams.map((f) => ({ value: f.id, label: familyLabel(f, fams) }))]}
            />
            <Button type="submit" disabled={a.busy || (!ref.trim() && !familyId && filters.length === 0)}>
              Pesquisar
            </Button>
          </div>
          {(attrs.data ?? []).length > 0 && (
            <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <legend className="mb-1 text-sm font-medium">Medidas e características</legend>
              {(attrs.data ?? []).map((t) =>
                t.dataType === 'NUMBER' ? (
                  <div key={t.id} className="grid grid-cols-2 gap-2">
                    <Field
                      label={`${t.name} mín.${t.unit ? ` (${t.unit})` : ''}`}
                      value={ranges[t.id]?.min ?? ''}
                      onChange={(x) => setRange(t.id, { min: x })}
                      inputMode="decimal"
                      maxLength={14}
                    />
                    <Field
                      label={`${t.name} máx.${t.unit ? ` (${t.unit})` : ''}`}
                      value={ranges[t.id]?.max ?? ''}
                      onChange={(x) => setRange(t.id, { max: x })}
                      inputMode="decimal"
                      maxLength={14}
                    />
                  </div>
                ) : (
                  <Field
                    key={t.id}
                    label={t.name}
                    value={ranges[t.id]?.text ?? ''}
                    onChange={(x) => setRange(t.id, { text: x })}
                    maxLength={80}
                  />
                ),
              )}
            </fieldset>
          )}
        </Form>
        <ErrorNotice error={a.error ?? families.error ?? attrs.error} />
      </Panel>
      {xref && (
        <section aria-label="Referências cruzadas">
          <Panel title={`Referências cruzadas de ${xref.ref}`}>
            <div className="space-y-2">
              {xref.supersessions.map((s) => (
                <Notice key={`${s.oldBrand}${s.oldReference}`} kind="info">
                  {s.oldBrand} <span className="font-mono">{s.oldReference}</span>{' '}
                  {s.kind === 'SUPERSEDED' ? 'foi substituída' : 'está obsoleta'}
                  {s.current ? (
                    <>
                      {s.kind === 'SUPERSEDED' ? ' por ' : ' — alternativa: '}
                      {s.via.map((v) => `${v.brand} ${v.code} → `).join('')}
                      <strong>
                        {s.current.brand} <span className="font-mono">{s.current.code}</span>
                      </strong>{' '}
                      ({s.current.description})
                    </>
                  ) : (
                    ' (sem alternativa)'
                  )}
                  {s.note && ` · ${s.note}`}
                </Notice>
              ))}
              {xref.replaces.length > 0 && (
                <p className="text-sm text-ink-soft">
                  Substitui:{' '}
                  {xref.replaces.map((r) => `${r.oldBrand} ${r.oldReference}${r.kind === 'OBSOLETE' ? ' (obsoleta)' : ''}`).join(', ')}
                </p>
              )}
            </div>
            <h3 className="mt-3 mb-2 text-sm font-semibold">Equivalentes</h3>
            <Table
              rows={xref.equivalents}
              rowKey={(e) => `${e.brand}|${e.reference}`}
              empty="Sem equivalentes registados para esta referência."
              cols={[
                { h: 'Tipo', c: (e) => (e.kind === 'OEM' ? <Pill tone="warn">Origem (OEM)</Pill> : <Pill>Aftermarket</Pill>) },
                { h: 'Marca', c: (e) => e.brand },
                { h: 'Referência', c: (e) => <span className="font-mono">{e.reference}</span> },
                { h: 'No catálogo', c: (e) => e.description ?? 'Não' },
              ]}
            />
          </Panel>
        </section>
      )}
      {found && (
        <Panel title={`Artigos (${found.length})`}>
          <Table
            rows={found}
            rowKey={(r) => r.id}
            empty="Nenhum artigo do catálogo corresponde."
            cols={[
              { h: 'Referência', c: (r) => <span className="font-mono whitespace-nowrap">{r.code}</span> },
              { h: 'Marca', c: (r) => r.brand },
              { h: 'Descrição', c: (r) => r.description },
              { h: 'Disponível', c: (r) => fmtQty(r.available), num: true },
              {
                h: 'Stock',
                c: (r) => <Pill tone={AVAIL[r.availability]?.[1] ?? 'neutral'}>{AVAIL[r.availability]?.[0] ?? r.availability}</Pill>,
              },
              { h: 'Preço c/ IVA', c: (r) => (r.salePriceWithVat ? fmtMoney(r.salePriceWithVat) : 'Sem preço'), num: true },
              ...(can('sales.manage')
                ? [
                    {
                      h: 'Encomenda',
                      c: (r: StockArticle) => (
                        <Button small variant="secondary" disabled={!r.salePrice} onClick={() => addToDraft(r)}>
                          Adicionar à encomenda
                        </Button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Panel>
      )}
    </Page>
  );
}

// ---------------------------------------------------------------- cores

interface CoreReturn {
  id: string;
  qty: string;
  result: 'ACCEPTED' | 'PARTIAL' | 'REJECTED';
  credit: string;
  note: string | null;
  createdAt: string;
  by: string;
  sentQty: string;
}
interface Deposit {
  id: string;
  status: 'OPEN' | 'CLOSED' | 'CANCELLED';
  createdAt: string;
  orderNumber: string;
  customerNumber: string;
  customerName: string;
  code: string;
  brand: string;
  description: string;
  qty: string;
  qtyReturned: string;
  unitValue: string;
  creditDue: string;
  supplierReturns: boolean;
  partialCredit: boolean;
  returns: CoreReturn[];
}
interface SupplierReturn {
  id: string;
  status: 'SENT' | 'CREDITED';
  qty: string;
  expectedCredit: string;
  creditedAmount: string | null;
  sentAt: string;
  supplierName: string;
  code: string;
  brand: string;
  orderNumber: string;
}
const RESULT: Record<CoreReturn['result'], string> = { ACCEPTED: 'Aceite', PARTIAL: 'Crédito parcial', REJECTED: 'Rejeitado' };
const DEPOSIT: Record<Deposit['status'], [string, 'warn' | 'ok' | 'neutral']> = {
  OPEN: ['Por devolver', 'warn'],
  CLOSED: ['Devolvido', 'ok'],
  CANCELLED: ['Anulado', 'neutral'],
};

/** Records a return of cores for one deposit. */
function ReturnForm({ wh, d, onDone }: { wh: string; d: Deposit; onDone: () => void }) {
  const left = Number(d.qty) - Number(d.qtyReturned);
  const [v, setV] = useState({ qty: String(left), result: 'ACCEPTED', credit: '', note: '' });
  const a = useAction();
  return (
    <Form
      className="grid items-end gap-2 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={() =>
        void a.run(async () => {
          await api('POST', `/api/sales/w/${wh}/cores/${d.id}/returns`, {
            qty: v.qty.replace(',', '.'),
            result: v.result,
            ...(v.result === 'PARTIAL' ? { credit: v.credit.replace(',', '.') } : {}),
            ...(v.note.trim() ? { note: v.note.trim() } : {}),
          });
          onDone();
        })
      }
    >
      <Field label="Cascos devolvidos" value={v.qty} onChange={(x) => setV({ ...v, qty: x })} required inputMode="decimal" maxLength={14} />
      <Select
        label="Resultado da inspeção"
        value={v.result}
        onChange={(x) => setV({ ...v, result: x })}
        options={[
          { value: 'ACCEPTED', label: `Aceite (crédito total ${fmtMoney(d.unitValue)}/un.)` },
          ...(d.partialCredit
            ? [
                { value: 'PARTIAL', label: 'Crédito parcial' },
                { value: 'REJECTED', label: 'Rejeitado (sem crédito)' },
              ]
            : []),
        ]}
      />
      {v.result === 'PARTIAL' && (
        <Field
          label="Crédito (€)"
          value={v.credit}
          onChange={(x) => setV({ ...v, credit: x })}
          required
          inputMode="decimal"
          maxLength={14}
        />
      )}
      <Field label="Nota da inspeção" value={v.note} onChange={(x) => setV({ ...v, note: x })} maxLength={300} />
      <Button type="submit" disabled={a.busy}>
        Registar devolução
      </Button>
      <div className="sm:col-span-2 lg:col-span-5">
        <ErrorNotice error={a.error} />
      </div>
    </Form>
  );
}

/** Sends accepted cores of one return to a supplier. */
function SupplierForm({ wh, r, onDone }: { wh: string; r: CoreReturn; onDone: () => void }) {
  const suppliers = useLoad(() => api<Array<{ id: string; name: string }>>('GET', '/api/wms/suppliers'), []);
  const [v, setV] = useState({ supplierId: '', qty: String(Number(r.qty) - Number(r.sentQty)), expectedCredit: '' });
  const a = useAction();
  return (
    <Form
      className="mt-2 grid items-end gap-2 sm:grid-cols-4"
      onSubmit={() =>
        void a.run(async () => {
          await api('POST', `/api/sales/w/${wh}/core-returns/${r.id}/supplier`, {
            supplierId: v.supplierId,
            qty: v.qty.replace(',', '.'),
            expectedCredit: v.expectedCredit.replace(',', '.'),
          });
          onDone();
        })
      }
    >
      <Select
        label="Fornecedor"
        value={v.supplierId}
        onChange={(x) => setV({ ...v, supplierId: x })}
        required
        options={(suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
      />
      <Field
        label="Quantidade a enviar"
        value={v.qty}
        onChange={(x) => setV({ ...v, qty: x })}
        required
        inputMode="decimal"
        maxLength={14}
      />
      <Field
        label="Crédito esperado (€)"
        value={v.expectedCredit}
        onChange={(x) => setV({ ...v, expectedCredit: x })}
        required
        inputMode="decimal"
        maxLength={14}
      />
      <Button type="submit" disabled={a.busy}>
        Enviar ao fornecedor
      </Button>
      <div className="sm:col-span-4">
        <ErrorNotice error={a.error ?? suppliers.error} />
      </div>
    </Form>
  );
}

/** Core values per article (administrators). */
function CoreValues() {
  const list = useLoad(
    () => api<Array<{ skuId: string; code: string; brand: string; description: string; value: string }>>('GET', '/api/sales/core-values'),
    [],
  );
  const [q, setQ] = useState('');
  const found = useLoad(
    () =>
      q.trim().length >= 2
        ? api<Array<{ id: string; code: string; brand: string; description: string }>>(
            'GET',
            `/api/wms/skus?q=${encodeURIComponent(q.trim())}&limit=10`,
          )
        : Promise.resolve([]),
    [q],
  );
  const [value, setValue] = useState('');
  const a = useAction();
  const set = (skuId: string, v: string | null) =>
    void a.run(
      async () => (await api('PUT', `/api/sales/core-values/${skuId}`, { value: v }), list.reload()),
      v ? 'Valor de casco guardado.' : 'Valor de casco removido.',
    );
  return (
    <Panel title="Valores de casco por artigo">
      <p className="mb-2 text-sm text-ink-soft">
        Caução por unidade (sem IVA) cobrada ao vender o artigo e creditada quando o casco volta. Alterar o valor não muda encomendas já
        feitas.
      </p>
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.skuId}
        empty="Nenhum artigo com casco."
        cols={[
          { h: 'Artigo', c: (r) => `${r.code} · ${r.brand} · ${r.description}` },
          { h: 'Casco s/ IVA', c: (r) => fmtMoney(r.value), num: true },
          {
            h: 'Ações',
            c: (r) => (
              <Button small variant="secondary" onClick={() => set(r.skuId, null)}>
                Remover casco
              </Button>
            ),
          },
        ]}
      />
      <div className="mt-3 grid items-end gap-2 sm:grid-cols-[2fr_1fr]">
        <Field label="Procurar artigo para casco" value={q} onChange={setQ} maxLength={60} placeholder="Referência ou descrição" />
        <Field label="Valor do casco (€)" value={value} onChange={setValue} inputMode="decimal" maxLength={14} />
      </div>
      {(found.data ?? []).length > 0 && (
        <Table
          rows={found.data ?? []}
          rowKey={(r) => r.id}
          cols={[
            { h: 'Artigo', c: (r) => `${r.code} · ${r.brand} · ${r.description}` },
            {
              h: 'Ação',
              c: (r) => (
                <Button
                  small
                  disabled={!value.trim() || a.busy}
                  onClick={() => (set(r.id, value.replace(',', '.')), setQ(''), setValue(''))}
                >
                  Definir casco
                </Button>
              ),
            },
          ]}
        />
      )}
      <ErrorNotice error={list.error ?? found.error ?? a.error} />
      {a.message && <Notice kind="ok">{a.message}</Notice>}
    </Panel>
  );
}

/** Cores sold, returned, inspected, credited, and sent to suppliers. */
export function CoresPage() {
  const { activeWh, can, session } = useSession();
  const wh = activeWh!.id;
  const admin = session?.user.role === 'ADMIN';
  const manage = can('sales.manage');
  const [status, setStatus] = useState('OPEN');
  const list = useLoad(() => api<Deposit[]>('GET', `/api/sales/w/${wh}/cores?status=${status}`), [wh, status]);
  const sent = useLoad(() => api<SupplierReturn[]>('GET', `/api/sales/w/${wh}/core-supplier-returns`), [wh]);
  const [openId, setOpenId] = useState<string>();
  const [sendId, setSendId] = useState<string>();
  const [credit, setCredit] = useState<Record<string, string>>({});
  const a = useAction();
  const open = list.data?.find((d) => d.id === openId);
  const refresh = (msg: string) => (list.reload(), sent.reload(), setSendId(undefined), a.run(async () => undefined, msg));
  return (
    <Page
      title="Cascos"
      purpose={`Cascos vendidos com caução em ${activeWh!.code}: registe as devoluções e o crédito ao cliente; acompanhe os cascos enviados aos fornecedores.`}
      steps={['Confirme a encomenda (abre o casco)', 'Registe a devolução e a inspeção', 'O crédito fica por emitir']}
    >
      <Notice kind="info">
        O crédito dos cascos fica registado «por emitir»: a nota de crédito ao cliente chega com o módulo de faturação certificado.
      </Notice>
      <Panel>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Select
            label="Mostrar"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'OPEN', label: 'Por devolver' },
              { value: 'CLOSED', label: 'Devolvidos' },
              { value: 'CANCELLED', label: 'Anulados' },
              { value: 'ALL', label: 'Todos' },
            ]}
          />
        </div>
        {list.loading && !list.data ? (
          <Loading />
        ) : (
          <Table
            rows={list.data ?? []}
            rowKey={(d) => d.id}
            empty="Sem cascos neste estado."
            cols={[
              { h: 'Data', c: (d) => <span className="whitespace-nowrap">{fmtDate(d.createdAt)}</span> },
              { h: 'Encomenda', c: (d) => <span className="font-mono whitespace-nowrap">{d.orderNumber}</span> },
              { h: 'Cliente', c: (d) => `${d.customerNumber} · ${d.customerName}` },
              { h: 'Artigo', c: (d) => `${d.code} · ${d.brand}` },
              { h: 'Vendidos', c: (d) => fmtQty(d.qty), num: true },
              { h: 'Devolvidos', c: (d) => fmtQty(d.qtyReturned), num: true },
              { h: 'Casco/un.', c: (d) => fmtMoney(d.unitValue), num: true },
              { h: 'Crédito por emitir', c: (d) => fmtMoney(d.creditDue), num: true },
              { h: 'Estado', c: (d) => <Pill tone={DEPOSIT[d.status][1]}>{DEPOSIT[d.status][0]}</Pill> },
              {
                h: 'Ações',
                c: (d) => (
                  <Button small variant="secondary" onClick={() => (setOpenId(openId === d.id ? undefined : d.id), setSendId(undefined))}>
                    {openId === d.id ? 'Fechar' : 'Abrir'}
                  </Button>
                ),
              },
            ]}
          />
        )}
        <ErrorNotice error={list.error} />
      </Panel>
      {open && (
        <section aria-label={`Casco ${open.orderNumber} ${open.code}`}>
          <Panel title={`${open.orderNumber} · ${open.code} · ${open.customerName}`}>
            <p className="mb-3 text-[13px] text-ink-soft">
              Opções desta venda: crédito parcial/rejeição {open.partialCredit ? 'permitidos' : 'não permitidos'}; devolução ao fornecedor{' '}
              {open.supplierReturns ? 'permitida' : 'não permitida'}. São as opções em vigor quando a encomenda foi confirmada.
            </p>
            <Table
              rows={open.returns}
              rowKey={(r) => r.id}
              empty="Ainda sem devoluções."
              cols={[
                { h: 'Data', c: (r) => <span className="whitespace-nowrap">{fmtDate(r.createdAt)}</span> },
                { h: 'Qtd.', c: (r) => fmtQty(r.qty), num: true },
                { h: 'Inspeção', c: (r) => RESULT[r.result] },
                { h: 'Crédito', c: (r) => fmtMoney(r.credit), num: true },
                { h: 'Nota', c: (r) => r.note ?? '—' },
                { h: 'Por', c: (r) => r.by },
                ...(open.supplierReturns
                  ? [
                      {
                        h: 'Fornecedor',
                        c: (r: CoreReturn) =>
                          r.result === 'REJECTED' ? (
                            '—'
                          ) : Number(r.sentQty) >= Number(r.qty) ? (
                            'Enviado'
                          ) : manage ? (
                            <Button small variant="secondary" onClick={() => setSendId(sendId === r.id ? undefined : r.id)}>
                              Enviar
                            </Button>
                          ) : (
                            'Por enviar'
                          ),
                      },
                    ]
                  : []),
              ]}
            />
            {sendId && open.returns.find((r) => r.id === sendId) && (
              <SupplierForm
                key={sendId}
                wh={wh}
                r={open.returns.find((r) => r.id === sendId)!}
                onDone={() => void refresh('Casco enviado ao fornecedor.')}
              />
            )}
            {manage && open.status === 'OPEN' && (
              <div className="mt-4">
                <ReturnForm key={open.id + open.qtyReturned} wh={wh} d={open} onDone={() => void refresh('Devolução registada.')} />
              </div>
            )}
          </Panel>
        </section>
      )}
      {a.message && <Notice kind="ok">{a.message}</Notice>}
      <Panel title="Cascos enviados a fornecedores">
        <Table
          rows={sent.data ?? []}
          rowKey={(r) => r.id}
          empty="Nenhum casco enviado."
          cols={[
            { h: 'Enviado', c: (r) => <span className="whitespace-nowrap">{fmtDate(r.sentAt)}</span> },
            { h: 'Fornecedor', c: (r) => r.supplierName },
            { h: 'Artigo', c: (r) => `${r.code} · ${r.brand}` },
            { h: 'Qtd.', c: (r) => fmtQty(r.qty), num: true },
            { h: 'Crédito esperado', c: (r) => fmtMoney(r.expectedCredit), num: true },
            {
              h: 'Crédito recebido',
              c: (r) =>
                r.status === 'CREDITED' ? (
                  fmtMoney(r.creditedAmount)
                ) : manage ? (
                  <Form
                    className="flex items-end gap-2"
                    onSubmit={() =>
                      void a.run(async () => {
                        await api('POST', `/api/sales/w/${wh}/core-supplier-returns/${r.id}/credited`, {
                          amount: (credit[r.id] ?? '').replace(',', '.'),
                        });
                        sent.reload();
                      }, 'Crédito do fornecedor registado.')
                    }
                  >
                    <Field
                      label="Valor (€)"
                      value={credit[r.id] ?? ''}
                      onChange={(x) => setCredit({ ...credit, [r.id]: x })}
                      required
                      inputMode="decimal"
                      maxLength={14}
                    />
                    <Button small type="submit">
                      Registar crédito
                    </Button>
                  </Form>
                ) : (
                  'Pendente'
                ),
            },
          ]}
        />
        <ErrorNotice error={sent.error ?? a.error} />
      </Panel>
      {admin && <CoreValues />}
    </Page>
  );
}

// ---------------------------------------------------------------- settings

interface Settings {
  coreSupplierReturns: boolean;
  corePartialCredit: boolean;
  vehicleSearchDays: number | null;
  updatedAt: string | null;
  updatedBy: string | null;
}
interface Integration {
  id: string;
  name: string;
  supplier: string;
  supplies: string[];
  status: 'AVAILABLE' | 'NO_CONNECTOR';
}

function Check({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex gap-3 rounded-md border border-line p-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-[13px] text-ink-soft">{hint}</span>
      </span>
    </label>
  );
}

/** Sales settings (administrators): core options and prepared integrations. */
export function SalesSettingsPage() {
  const settings = useLoad(() => api<Settings>('GET', '/api/sales/settings'), []);
  const integrations = useLoad(() => api<Integration[]>('GET', '/api/admin/integrations'), []);
  const [v, setV] = useState<{ coreSupplierReturns: boolean; corePartialCredit: boolean; days: string }>();
  const a = useAction();
  const s = settings.data;
  const cur =
    v ??
    (s && {
      coreSupplierReturns: s.coreSupplierReturns,
      corePartialCredit: s.corePartialCredit,
      days: s.vehicleSearchDays ? String(s.vehicleSearchDays) : '',
    });
  return (
    <Page title="Definições de vendas" purpose="Como a empresa trata os cascos e que integrações de dados estão preparadas.">
      <Panel title="Cascos e privacidade">
        {!cur ? (
          <Loading />
        ) : (
          <Form
            className="space-y-3"
            onSubmit={() =>
              void a.run(async () => {
                await api('PUT', '/api/sales/settings', {
                  coreSupplierReturns: cur.coreSupplierReturns,
                  corePartialCredit: cur.corePartialCredit,
                  vehicleSearchDays: cur.days.trim() ? Number(cur.days) : null,
                });
                setV(undefined);
                settings.reload();
              }, 'Definições guardadas. Valem para as encomendas confirmadas a partir de agora.')
            }
          >
            <div className="rounded-md border border-line bg-subtle p-3 text-sm">
              <span className="font-medium">Opção 1 — Caução na venda, crédito na devolução</span>
              <span className="block text-[13px] text-ink-soft">
                Sempre ativa. A encomenda cobra o valor do casco; cada casco devolvido e aceite gera crédito total ao cliente.
              </span>
            </div>
            <Check
              label="Opção 2 — Devolver cascos ao fornecedor e acompanhar o crédito dele"
              hint="Os cascos aceites podem ser enviados a um fornecedor/reconstrutor e registar-se o crédito que ele dá."
              checked={cur.coreSupplierReturns}
              onChange={(x) => setV({ ...cur, coreSupplierReturns: x })}
            />
            <Check
              label="Opção 3 — Rejeição ou crédito parcial na inspeção"
              hint="Na devolução, o casco pode ser rejeitado (sem crédito) ou aceite com crédito parcial."
              checked={cur.corePartialCredit}
              onChange={(x) => setV({ ...cur, corePartialCredit: x })}
            />
            <div className="max-w-sm">
              <Field
                label="Guardar o histórico de identificação (dias)"
                value={cur.days}
                onChange={(x) => setV({ ...cur, days: x })}
                inputMode="numeric"
                maxLength={4}
                placeholder="vazio = guardar sempre"
                hint="Dados pessoais (RGPD): entre 30 e 3650 dias. As pesquisas mais antigas são apagadas automaticamente."
              />
            </div>
            <Notice kind="info">
              A alteração vale só para cascos de encomendas confirmadas depois de guardar. Os cascos já em curso mantêm as opções com que
              foram vendidos.
            </Notice>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={a.busy}>
                Guardar definições
              </Button>
              {s?.updatedAt && (
                <span className="text-[13px] text-ink-soft">
                  Última alteração {fmtDate(s.updatedAt)}
                  {s.updatedBy && ` por ${s.updatedBy}`}
                </span>
              )}
            </div>
          </Form>
        )}
        <ErrorNotice error={settings.error ?? a.error} />
        {a.message && <Notice kind="ok">{a.message}</Notice>}
      </Panel>
      <Panel title="Integrações de dados">
        <p className="mb-3 text-sm text-ink-soft">
          O AutoLemon está preparado para estas fontes. A ativação fica disponível quando o conector existir e a empresa tiver a licença.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {(integrations.data ?? []).map((i) => (
            <div key={i.id} className="rounded-md border border-line p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium">{i.name}</span>
                <Pill>{i.status === 'AVAILABLE' ? 'Disponível' : 'Sem conector nesta versão'}</Pill>
              </div>
              <p className="mt-1 text-[13px] text-ink-soft">{i.supplier}</p>
              <ul className="mt-2 list-disc pl-5 text-[13px]">
                {i.supplies.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              <div className="mt-3">
                <Button small variant="secondary" disabled>
                  Ativar
                </Button>
              </div>
            </div>
          ))}
        </div>
        <ErrorNotice error={integrations.error} />
      </Panel>
    </Page>
  );
}
