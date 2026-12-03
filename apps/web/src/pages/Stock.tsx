/**
 * @file "Stock": one screen to search articles and see their stock in the active warehouse
 * (Reference · Description · Stock · Availability), plus other matches (documents, locations,
 * boxes). Clicking an article opens the product window: article data, prices (administrators),
 * stock here by location with move / quality-status actions, other warehouses, last entry and
 * exit, equivalences (ADR-0036).
 * @module web/pages
 */
import { Boxes, Euro, Link2, MapPin, Package, Search, Warehouse, X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, fmtDate, fmtMoney, fmtQty } from '../api';
import { Button, ErrorNotice, Field, Form, Loading, Notice, Page, Panel, Pill, Select, Table, useAction, useLoad } from '../components/ui';
import { useSession } from '../session';
import {
  familyLabel,
  holderOptions,
  holderRef,
  loadContainers,
  loadFamilies,
  loadNodes,
  loadPositions,
  type Row,
  type SkuRow,
  STATUS_PT,
  wp,
} from '../wms-data';

interface StockArticle {
  id: string;
  code: string;
  brand: string;
  description: string;
  onHand: string;
  available: string;
  minQty: string | null;
  availability: Availability;
}
type Availability = 'SEM_STOCK' | 'STOCK_BAIXO' | 'EM_STOCK';

interface Hit {
  kind: 'inbound' | 'outbound' | 'transfer' | 'return' | 'count' | 'sku' | 'location' | 'container';
  id: string;
  label: string;
  detail: string | null;
  status: string | null;
}

/** pt-PT name of each other-result kind and the screen where it is handled. */
const KIND: Record<Hit['kind'], { pt: string; href: string }> = {
  inbound: { pt: 'Entrada', href: '#/rececao' },
  outbound: { pt: 'Saída', href: '#/saidas' },
  transfer: { pt: 'Transferência', href: '#/transferencias' },
  return: { pt: 'Devolução', href: '#/devolucoes' },
  count: { pt: 'Contagem', href: '#/contagens' },
  sku: { pt: 'Artigo', href: '#/artigos' },
  location: { pt: 'Localização', href: '#/estrutura' },
  container: { pt: 'Caixa', href: '#/estrutura' },
};

const AVAILABILITY: Record<Availability, { pt: string; mark: string }> = {
  EM_STOCK: { pt: 'Em stock', mark: 'bg-ok' },
  STOCK_BAIXO: { pt: 'Stock baixo', mark: 'bg-lemon ring-1 ring-ink' },
  SEM_STOCK: { pt: 'Sem stock', mark: 'bg-danger' },
};

/** Availability as a square marker plus text (the text carries the meaning; colour only helps). */
function AvailabilityMark({ value }: { value: Availability }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden="true" className={`avail-dot inline-block h-2.5 w-2.5 rounded-full ${AVAILABILITY[value].mark}`} />
      {AVAILABILITY[value].pt}
    </span>
  );
}

/** Waits until typing pauses before searching. */
function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Stock and search screen. */
export function StockPage() {
  const { activeWh } = useSession();
  const wh = activeWh!.id;
  const [q, setQ] = useState('');
  const [brand, setBrand] = useState('');
  const [familyId, setFamilyId] = useState('');
  const [availability, setAvailability] = useState('');
  const dq = useDebounced(q.trim());
  const params = new URLSearchParams(Object.entries({ q: dq, brand, familyId, availability }).filter(([, v]) => v));
  const articles = useLoad(() => api<StockArticle[]>('GET', `${wp(wh)}/stock/articles?${params}`), [wh, params.toString()]);
  const others = useLoad(
    () =>
      dq
        ? api<{ hits: Hit[] }>('GET', `${wp(wh)}/search?q=${encodeURIComponent(dq)}`).then((r) => r.hits.filter((h) => h.kind !== 'sku'))
        : Promise.resolve([] as Hit[]),
    [wh, dq],
  );
  const brands = useLoad(() => api<Array<{ brand: string }>>('GET', '/api/wms/brands'), []);
  const families = useLoad(loadFamilies, []);
  const fams = families.data ?? [];
  const [open, setOpen] = useState<string>();
  const searchRef = useRef<HTMLInputElement>(null);
  // "/" jumps to the search from anywhere on the screen (not while typing in another field).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <Page
      title="Stock"
      purpose={`Pesquise artigos e veja o stock do armazém ${activeWh!.code}. Clique num artigo para abrir a ficha.`}
      steps={['Escreva ou leia uma referência', 'Filtre se precisar', 'Abra o artigo']}
    >
      <div className="space-y-3">
        <label className="group relative block">
          <span className="sr-only">Pesquisar referência, descrição ou código de barras</span>
          <Search
            aria-hidden="true"
            size={19}
            className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-soft transition-[color,scale] duration-200 group-focus-within:scale-110 group-focus-within:text-ink"
          />
          <kbd
            aria-hidden="true"
            className="absolute top-1/2 right-3 -translate-y-1/2 rounded border border-line bg-subtle px-1.5 font-mono text-[11px] text-ink-soft group-focus-within:opacity-0"
          >
            /
          </kbd>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={60}
            autoComplete="off"
            placeholder="Referência, descrição ou código de barras…"
            ref={searchRef}
            className="h-11 w-full rounded-lg border border-line-strong/70 bg-surface pr-12 pl-11 text-[15px] shadow-[var(--shadow-xs)] placeholder:text-ink-soft hover:border-line-strong"
          />
        </label>
        <div className="grid gap-2 md:grid-cols-3">
          <Select
            label="Marca"
            value={brand}
            onChange={setBrand}
            options={[{ value: '', label: 'Todas' }, ...(brands.data ?? []).map((b) => ({ value: b.brand, label: b.brand }))]}
          />
          <Select
            label="Família"
            value={familyId}
            onChange={setFamilyId}
            options={[{ value: '', label: 'Todas' }, ...fams.map((f) => ({ value: f.id, label: familyLabel(f, fams) }))]}
          />
          <Select
            label="Disponibilidade"
            value={availability}
            onChange={setAvailability}
            options={[
              { value: '', label: 'Todas' },
              { value: 'COM_STOCK', label: 'Com stock' },
              { value: 'EM_STOCK', label: 'Em stock' },
              { value: 'STOCK_BAIXO', label: 'Stock baixo' },
              { value: 'SEM_STOCK', label: 'Sem stock' },
            ]}
          />
        </div>
        {articles.data && (
          <p className="text-[13px] text-ink-soft" aria-live="polite">
            {articles.data.length === 1 ? '1 artigo' : `${articles.data.length} artigos`}
            {articles.data.length >= 100 && ' — os primeiros 100; refine a pesquisa para ver outros'}
          </p>
        )}
        {articles.loading && !articles.data ? (
          <Loading />
        ) : (
          <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-[var(--shadow-card)]">
            <Table<StockArticle>
              rows={articles.data ?? []}
              rowKey={(r) => r.id}
              onRowClick={(r) => setOpen(r.id)}
              empty="Nenhum artigo encontrado."
              cols={[
                {
                  h: 'Referência',
                  c: (r) => (
                    <div>
                      <button type="button" className="link-grow font-mono font-bold" onClick={() => setOpen(r.id)}>
                        {r.code}
                      </button>
                      <div className="text-xs text-ink-soft">{r.brand}</div>
                    </div>
                  ),
                },
                { h: 'Descrição', c: (r) => r.description },
                { h: 'Stock', c: (r) => <span className="text-lg font-bold">{fmtQty(r.available)}</span>, num: true },
                { h: 'Disponibilidade', c: (r) => <AvailabilityMark value={r.availability} /> },
              ]}
            />
          </div>
        )}
        <ErrorNotice error={articles.error} />
      </div>
      {(others.data ?? []).length > 0 && (
        <Panel title={`Outros resultados (${others.data!.length})`}>
          <Table
            rows={others.data!}
            rowKey={(h) => `${h.kind}:${h.id}`}
            cols={[
              { h: 'Tipo', c: (h) => <Pill>{KIND[h.kind].pt}</Pill> },
              { h: 'Identificação', c: (h) => <span className="font-mono">{h.label}</span> },
              { h: 'Detalhe', c: (h) => h.detail ?? '—' },
              { h: 'Estado', c: (h) => h.status ?? '—' },
              {
                h: 'Abrir',
                c: (h) => (
                  <a className="text-teal underline" href={KIND[h.kind].href}>
                    Ir para {KIND[h.kind].pt.toLowerCase()}
                  </a>
                ),
              },
            ]}
          />
        </Panel>
      )}
      {open && <ProductWindow key={open} skuId={open} onClose={() => (setOpen(undefined), articles.reload())} />}
    </Page>
  );
}

interface WarehouseStock {
  onHand: string;
  available: string;
  received: string;
  inspection: string;
  quarantine: string;
  damaged: string;
  picked: string;
  reserved: string;
  minQty: string | null;
  availability: Availability;
  lastEntry: { at: string; type: string; qty: string } | null;
  lastExit: { at: string; type: string; qty: string } | null;
  warehouses: Array<{ warehouseId: string; code: string; name: string; onHand: string; available: string }>;
  equivalents: Array<{ skuId: string; available: string }>;
}
type Article = SkuRow & {
  lastSupplierAt: string | null;
  lastCostAt?: string | null;
  equivalences: Array<{ id: string; brand: string; reference: string; skuId: string | null; description: string | null }>;
};

const MOVEMENT_PT: Record<string, string> = {
  RECEIPT: 'Receção',
  OPENING: 'Stock inicial',
  TRANSFER_IN: 'Transferência recebida',
  RETURN_RECEIPT: 'Devolução',
  DISPATCH: 'Expedição',
  TRANSFER_OUT: 'Transferência enviada',
};

/** Label / value pair in the product window. */
function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/** Product window: everything about one article, with stock actions for this warehouse. */
function ProductWindow({ skuId, onClose }: { skuId: string; onClose: () => void }) {
  const { activeWh, can, withStepUp, session } = useSession();
  const admin = session?.user.role === 'ADMIN';
  const wh = activeWh!.id;
  const art = useLoad(() => api<Article>('GET', `/api/wms/skus/${skuId}`), [skuId]);
  const stock = useLoad(() => api<WarehouseStock>('GET', `${wp(wh)}/stock/articles/${skuId}`), [wh, skuId]);
  const positions = useLoad(() => loadPositions(wh, skuId), [wh, skuId]);
  const nodes = useLoad(() => loadNodes(wh), [wh]);
  const containers = useLoad(() => loadContainers(wh), [wh]);
  const emptyMove = { positionId: '', qty: '', to: '', reason: '', scan: '' };
  const [move, setMove] = useState(emptyMove);
  const emptyStatus = { positionId: '', from: '', qty: '', toStatus: 'QUARANTINE', to: '', reason: '' };
  const [st, setSt] = useState(emptyStatus);
  const a = useAction();
  const d = art.data;
  const s = stock.data;
  const reload = () => (stock.reload(), positions.reload());
  const box = useRef<HTMLDivElement>(null);
  // Keyboard and screen-reader users land in the window, and return to what opened it on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => opener?.focus();
  }, []);
  /** Keeps Tab inside the window while it is open (WAI-ARIA modal dialog pattern). */
  const trapTab = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return onClose();
    if (e.key !== 'Tab' || !box.current) return;
    const items = [
      ...box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,textarea,summary,[tabindex="0"]'),
    ];
    const [first, last] = [items[0], items[items.length - 1]];
    if (!first || !last) return;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  const movement = (m: WarehouseStock['lastEntry']) =>
    m ? `${fmtDate(m.at)} · ${MOVEMENT_PT[m.type] ?? m.type} · ${fmtQty(m.qty.replace('-', ''))}` : '—';
  // Portal: the animated page wrapper (transform) would otherwise become the containing block of this fixed overlay.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-title"
      className="fixed inset-0 z-40 flex animate-fade items-start justify-center overflow-y-auto overscroll-contain bg-ink/40 p-4 backdrop-blur-[3px] sm:p-8"
      onKeyDown={trapTab}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={box}
        tabIndex={-1}
        className="w-full max-w-5xl animate-pop overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--shadow-pop)] outline-none"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <h2 id="product-title" className="font-mono text-lg font-semibold tracking-tight" translate="no">
              {d?.code ?? '…'}
            </h2>
            <p className="mt-0.5 truncate text-[13px] text-ink-soft">
              <span className="font-medium text-ink">{d?.brand}</span>
              {d && ` · ${d.description}`}
            </p>
          </div>
          <button
            type="button"
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] text-ink-soft hover:border-line-strong hover:text-ink"
            onClick={onClose}
          >
            <X aria-hidden="true" size={15} />
            Fechar
            <kbd className="ml-1 rounded border border-line px-1 font-mono text-[10px] text-ink-soft">Esc</kbd>
          </button>
        </header>
        {!d || !s ? (
          <div className="p-6">
            <Loading />
          </div>
        ) : (
          <div className="grid gap-6 p-6">
            <div className="grid divide-y divide-line rounded-lg border border-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="p-4">
                <p className="flex items-center gap-1.5 text-[13px] text-ink-soft">
                  <MapPin aria-hidden="true" size={15} /> Disponível em {activeWh!.code}
                </p>
                <p className="mt-1 text-[28px] leading-tight font-semibold tracking-tight tabular-nums">{fmtQty(s.available)}</p>
                <AvailabilityMark value={s.availability} />
                {s.minQty && <span className="ml-3 text-sm text-ink-soft">mínimo {fmtQty(s.minQty)}</span>}
              </div>
              <div className="p-4">
                <p className="flex items-center gap-1.5 text-[13px] text-ink-soft">
                  <Warehouse aria-hidden="true" size={15} /> Todos os armazéns
                </p>
                <p className="mt-1 text-[28px] leading-tight font-semibold tracking-tight tabular-nums">
                  {fmtQty(String(s.warehouses.reduce((t, w) => t + Number(w.available), 0)))}
                </p>
                <p className="text-sm text-ink-soft">livres em {s.warehouses.length} armazéns</p>
              </div>
              {admin && (
                <div className="p-4">
                  <p className="flex items-center gap-1.5 text-[13px] text-ink-soft">
                    <Euro aria-hidden="true" size={15} /> Preço de venda c/ IVA
                  </p>
                  <p className="mt-1 text-[28px] leading-tight font-semibold tracking-tight tabular-nums">{fmtMoney(d.salePriceWithVat)}</p>
                  <p className="text-sm text-ink-soft">{d.salePrice ? `${fmtMoney(d.salePrice)} s/ IVA` : 'Sem margem ou sem custo'}</p>
                </div>
              )}
            </div>
            <section aria-label="Dados do artigo">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Package aria-hidden="true" size={17} /> Artigo
              </h3>
              <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                <Item label="Família">{d.parentFamilyName ? `${d.parentFamilyName} › ${d.familyName}` : (d.familyName ?? '—')}</Item>
                <Item label="Referência 2">{d.ref2 ?? '—'}</Item>
                <Item label="Referência TecDoc">{d.tecdocRef ?? '—'}</Item>
                <Item label="Peso">{d.weightKg ? `${fmtQty(d.weightKg)} kg` : '—'}</Item>
                <Item label="Código de barras">{d.barcodes.map((b) => b.barcode).join(', ') || '—'}</Item>
                <Item label="Último fornecedor">{d.lastSupplier ?? '—'}</Item>
                <Item label="Última entrada">{movement(s.lastEntry)}</Item>
                <Item label="Última saída">{movement(s.lastExit)}</Item>
              </dl>
            </section>
            {admin && (
              <section aria-label="Custos e preços">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Euro aria-hidden="true" size={17} /> Custos e preços
                </h3>
                <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-5">
                  <Item label="Custo s/ IVA">{fmtMoney(d.lastCost, 4)}</Item>
                  <Item label="Custo c/ IVA">{fmtMoney(d.lastCostWithVat, 4)}</Item>
                  <Item label="Margem">{d.marginPct ? `${fmtQty(d.marginPct)} %` : '—'}</Item>
                  <Item label="PVP s/ IVA">{fmtMoney(d.salePrice)}</Item>
                  <Item label="PVP c/ IVA">{fmtMoney(d.salePriceWithVat)}</Item>
                </dl>
              </section>
            )}
            <section aria-label={`Stock em ${activeWh!.code}`}>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Boxes aria-hidden="true" size={17} /> Stock em {activeWh!.code}
              </h3>
              <dl className="mb-2 grid grid-cols-2 gap-3 text-sm md:grid-cols-6">
                <Item label="Quantidade total">{fmtQty(s.onHand)}</Item>
                <Item label="Stock mínimo">{fmtQty(s.minQty)}</Item>
                <Item label="Reservado">{fmtQty(s.reserved)}</Item>
                <Item label="Por arrumar">{fmtQty(s.received)}</Item>
                <Item label="Bloqueado">{fmtQty(String(Number(s.quarantine) + Number(s.damaged) + Number(s.inspection)))}</Item>
                <Item label="Separado">{fmtQty(s.picked)}</Item>
              </dl>
              <details>
                <summary className="cursor-pointer text-sm font-medium">Ver por localização ({(positions.data ?? []).length})</summary>
                <Table
                  rows={positions.data ?? []}
                  rowKey={(r) => r.id!}
                  empty="Sem stock neste armazém."
                  cols={[
                    { h: 'Localização', c: (r) => r.nodePath },
                    { h: 'Caixa', c: (r) => r.containerCode ?? '—' },
                    {
                      h: 'Estado',
                      c: (r) => (
                        <Pill
                          tone={r.status === 'AVAILABLE' ? 'ok' : r.status === 'DAMAGED' || r.status === 'QUARANTINE' ? 'danger' : 'warn'}
                        >
                          {STATUS_PT[r.status!] ?? r.status}
                        </Pill>
                      ),
                    },
                    { h: 'Lote', c: (r) => r.lot || '—' },
                    {
                      h: 'Validade',
                      c: (r) =>
                        r.expiresOn ? String(r.expired) === 'true' ? <Pill tone="danger">Expirado {r.expiresOn}</Pill> : r.expiresOn : '—',
                    },
                    { h: 'Existência', c: (r) => fmtQty(r.onHand), num: true },
                    { h: 'Reservado', c: (r) => fmtQty(r.reserved), num: true },
                    { h: 'Livre', c: (r) => fmtQty(r.free), num: true },
                    ...(can('wms.putaway') || can('wms.adjust')
                      ? [
                          {
                            h: 'Ação',
                            c: (r: Row) => (
                              <div className="flex gap-1">
                                {can('wms.putaway') && (
                                  <Button small variant="secondary" onClick={() => setMove({ ...emptyMove, positionId: r.id! })}>
                                    Mover
                                  </Button>
                                )}
                                {can('wms.adjust') && ['AVAILABLE', 'QUARANTINE', 'DAMAGED', 'INSPECTION'].includes(r.status!) && (
                                  <Button
                                    small
                                    variant="secondary"
                                    onClick={() =>
                                      setSt({
                                        ...emptyStatus,
                                        positionId: r.id!,
                                        from: r.status!,
                                        toStatus: r.status === 'AVAILABLE' ? 'QUARANTINE' : 'AVAILABLE',
                                      })
                                    }
                                  >
                                    Estado
                                  </Button>
                                )}
                              </div>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              </details>
            </section>
            {move.positionId && (
              <section aria-label="Mover stock livre" className="rounded border border-line p-3">
                <h3 className="mb-2 text-sm font-semibold">Mover stock livre</h3>
                <Form
                  className="grid grid-cols-1 gap-3 md:grid-cols-5"
                  onSubmit={() =>
                    void a.run(async () => {
                      await api('POST', `${wp(wh)}/stock/move`, {
                        positionId: move.positionId,
                        qty: move.qty,
                        to: holderRef(move.to),
                        scan: move.scan,
                        ...(move.reason ? { reason: move.reason } : {}),
                      });
                      setMove(emptyMove);
                      reload();
                    }, 'Movimento registado.')
                  }
                >
                  <Field label="Quantidade" value={move.qty} onChange={(v) => setMove({ ...move, qty: v })} required inputMode="decimal" />
                  <Select
                    label="Destino"
                    value={move.to}
                    onChange={(v) => setMove({ ...move, to: v })}
                    options={holderOptions(nodes.data, containers.data, ['SHELF', 'BIN', 'LOCATION', 'QUARANTINE', 'INSPECTION'])}
                    required
                  />
                  <Field label="Motivo" value={move.reason} onChange={(v) => setMove({ ...move, reason: v })} />
                  <Field
                    label="Ler etiqueta do destino"
                    value={move.scan}
                    onChange={(v) => setMove({ ...move, scan: v })}
                    required
                    autoComplete="off"
                    maxLength={64}
                  />
                  <div className="flex items-end gap-2">
                    <Button type="submit" disabled={a.busy}>
                      Mover
                    </Button>
                    <Button variant="secondary" onClick={() => setMove(emptyMove)}>
                      Cancelar
                    </Button>
                  </div>
                </Form>
              </section>
            )}
            {st.positionId && (
              <section aria-label="Alterar estado de qualidade" className="rounded border border-line p-3">
                <h3 className="mb-1 text-sm font-semibold">Alterar estado de qualidade (atual: {STATUS_PT[st.from] ?? st.from})</h3>
                <p className="mb-2 text-sm text-ink-soft">
                  Bloquear stock (quarentena, danificado, inspeção) ou libertá-lo para venda. Libertar exige confirmação de identidade e um
                  destino de armazenagem (prateleira, bin ou localização). Tudo fica no registo de auditoria.
                </p>
                <Form
                  className="grid grid-cols-1 gap-3 md:grid-cols-5"
                  onSubmit={() =>
                    void a.run(async () => {
                      await withStepUp(() =>
                        api('POST', `${wp(wh)}/stock/status`, {
                          positionId: st.positionId,
                          qty: st.qty,
                          toStatus: st.toStatus,
                          ...(st.to ? { to: holderRef(st.to) } : {}),
                          reason: st.reason,
                        }),
                      );
                      setSt(emptyStatus);
                      reload();
                    }, 'Estado alterado.')
                  }
                >
                  <Field label="Quantidade" value={st.qty} onChange={(v) => setSt({ ...st, qty: v })} required inputMode="decimal" />
                  <Select
                    label="Novo estado"
                    value={st.toStatus}
                    onChange={(v) => setSt({ ...st, toStatus: v })}
                    options={['AVAILABLE', 'QUARANTINE', 'DAMAGED', 'INSPECTION']
                      .filter((x) => x !== st.from)
                      .map((x) => ({ value: x, label: STATUS_PT[x] ?? x }))}
                    required
                  />
                  <Select
                    label="Destino (vazio = mesmo local)"
                    value={st.to}
                    onChange={(v) => setSt({ ...st, to: v })}
                    options={holderOptions(
                      nodes.data,
                      containers.data,
                      st.toStatus === 'AVAILABLE' ? ['SHELF', 'BIN', 'LOCATION'] : ['QUARANTINE', 'INSPECTION', 'SHELF', 'BIN', 'LOCATION'],
                    )}
                  />
                  <Field label="Motivo" value={st.reason} onChange={(v) => setSt({ ...st, reason: v })} required maxLength={500} />
                  <div className="flex items-end gap-2">
                    <Button type="submit" disabled={a.busy}>
                      Confirmar
                    </Button>
                    <Button variant="secondary" onClick={() => setSt(emptyStatus)}>
                      Cancelar
                    </Button>
                  </div>
                </Form>
              </section>
            )}
            <ErrorNotice error={a.error ?? art.error ?? stock.error} />
            {a.message && <Notice kind="ok">{a.message}</Notice>}
            <div className="grid gap-4 lg:grid-cols-2">
              <section aria-label="Outros armazéns">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Warehouse aria-hidden="true" size={17} /> Todos os armazéns
                </h3>
                <Table
                  rows={s.warehouses}
                  rowKey={(w) => w.warehouseId}
                  cols={[
                    { h: 'Armazém', c: (w) => `${w.code} · ${w.name}` },
                    { h: 'Livre', c: (w) => fmtQty(w.available), num: true },
                    { h: 'Total', c: (w) => fmtQty(w.onHand), num: true },
                  ]}
                />
              </section>
              <section aria-label="Equivalências">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Link2 aria-hidden="true" size={17} /> Equivalências
                </h3>
                <Table
                  rows={d.equivalences}
                  rowKey={(e) => e.id}
                  empty="Sem equivalências."
                  cols={[
                    { h: 'Marca', c: (e) => e.brand },
                    { h: 'Referência', c: (e) => <span className="font-mono">{e.reference}</span> },
                    { h: 'Artigo', c: (e) => e.description ?? 'Não existe em stock' },
                    {
                      h: `Livre ${activeWh!.code}`,
                      c: (e) => (e.skuId ? fmtQty(s.equivalents.find((x) => x.skuId === e.skuId)?.available ?? '0') : '—'),
                      num: true,
                    },
                  ]}
                />
              </section>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
