/**
 * @file Article master: search with brand/family filters, create, edit, minimum stock,
 * equivalences, families, validated CSV import and printable labels.
 * @module web/pages
 */
import { useState } from 'react';
import { api, fmtMoney, fmtQty } from '../api';
import { Barcode } from '../components/Barcode';
import { Button, ErrorNotice, Field, Form, Loading, Notice, Page, Panel, Select, Table, useAction, useLoad } from '../components/ui';
import { useSession } from '../session';
import { type FamilyRow, familyLabel, loadContainers, loadFamilies, loadNodes, loadSkus, type SkuRow, skuLabel } from '../wms-data';

interface Equivalence {
  id: string;
  brand: string;
  reference: string;
  kind: 'OEM' | 'AFTERMARKET';
  skuId: string | null;
  description: string | null;
}
/** Old reference that now leads to the article (ADR-0041). */
interface Supersession {
  id: string;
  brand: string;
  reference: string;
  kind: 'SUPERSEDED' | 'OBSOLETE';
  note: string | null;
}
/** Technical attribute applicable to the article, with its value. */
interface AttributeValue {
  id: string;
  name: string;
  unit: string | null;
  dataType: 'NUMBER' | 'TEXT';
  source: string;
  numValue: string | null;
  textValue: string | null;
}
type ArticleDetail = SkuRow & { equivalences: Equivalence[]; supersessions: Supersession[]; attributes: AttributeValue[] };

/** Database decimal for an input field without trailing zeros ('2.000' → '2', '1.250' → '1.25'). */
const plain = (v: string | null | undefined) => (v ? String(Number(v)) : '');

const EMPTY = {
  code: '',
  brand: '',
  description: '',
  ref2: '',
  tecdocRef: '',
  familyId: '',
  weightKg: '',
  barcode: '',
  minQty: '',
  marginPct: '',
};

/** Article master screen. */
export function SkusPage() {
  const { can, activeWh, session } = useSession();
  const manage = can('wms.sku.manage');
  const admin = session?.user.role === 'ADMIN';
  const [q, setQ] = useState('');
  const [brand, setBrand] = useState('');
  const [familyId, setFamilyId] = useState('');
  const skus = useLoad(() => loadSkus(q, { brand, familyId }), [q, brand, familyId]);
  const brands = useLoad(() => api<Array<{ brand: string }>>('GET', '/api/wms/brands'), []);
  const families = useLoad(loadFamilies, []);
  const fams = families.data ?? [];
  const familyOptions = fams.map((f) => ({ value: f.id, label: familyLabel(f, fams) }));
  const [editing, setEditing] = useState<string>();
  const [f, setF] = useState(EMPTY);
  const a = useAction();
  const [csvName, setCsvName] = useState('');
  const minHere = (r: SkuRow) => r.minStock.find((m) => m.warehouseId === activeWh?.id)?.minQty;
  const reloadAll = () => (skus.reload(), brands.reload(), families.reload());
  return (
    <Page
      title="Artigos"
      purpose="Ficha de artigo da empresa. Um artigo é identificado por Marca + Referência; a Referência 2 é a referência interna."
      steps={['Pesquise', 'Crie ou importe CSV', 'Edite, defina stock mínimo e equivalências']}
    >
      <Panel>
        <div className="grid gap-2 md:grid-cols-3">
          <Field label="Pesquisar referência, descrição ou código de barras" value={q} onChange={setQ} maxLength={60} />
          <Select
            label="Marca"
            value={brand}
            onChange={setBrand}
            options={[{ value: '', label: 'Todas' }, ...(brands.data ?? []).map((b) => ({ value: b.brand, label: b.brand }))]}
          />
          <Select label="Família" value={familyId} onChange={setFamilyId} options={[{ value: '', label: 'Todas' }, ...familyOptions]} />
        </div>
        {skus.loading ? (
          <Loading />
        ) : (
          <Table<SkuRow>
            rows={skus.data ?? []}
            rowKey={(r) => r.id}
            cols={[
              { h: 'Referência', c: (r) => <span className="font-mono">{r.code}</span> },
              { h: 'Marca', c: (r) => r.brand },
              { h: 'Descrição', c: (r) => r.description },
              { h: 'Família', c: (r) => (r.parentFamilyName ? `${r.parentFamilyName} › ${r.familyName}` : (r.familyName ?? '—')) },
              { h: 'Ref. 2', c: (r) => (r.ref2 ? <span className="font-mono">{r.ref2}</span> : '—') },
              { h: 'Peso (kg)', c: (r) => fmtQty(r.weightKg), num: true },
              { h: 'Stock mín.', c: (r) => fmtQty(minHere(r)), num: true },
              { h: 'Últ. fornecedor', c: (r) => r.lastSupplier ?? '—' },
              ...(admin
                ? [
                    { h: 'Custo', c: (r: SkuRow) => fmtMoney(r.lastCost, 4), num: true },
                    { h: 'Margem', c: (r: SkuRow) => (r.marginPct ? `${fmtQty(r.marginPct)} %` : '—'), num: true },
                    { h: 'PVP s/ IVA', c: (r: SkuRow) => fmtMoney(r.salePrice), num: true },
                    { h: 'PVP c/ IVA', c: (r: SkuRow) => fmtMoney(r.salePriceWithVat), num: true },
                  ]
                : []),
              ...(manage
                ? [
                    {
                      h: 'Ações',
                      c: (r: SkuRow) => (
                        <Button variant="secondary" onClick={() => setEditing(r.id)}>
                          Editar
                        </Button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
        <ErrorNotice error={skus.error} />
      </Panel>
      {manage && editing && (
        <ArticleEditor key={editing} id={editing} familyOptions={familyOptions} onClose={() => setEditing(undefined)} onSaved={reloadAll} />
      )}
      {manage && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Novo artigo">
            <Form
              className="grid grid-cols-2 gap-2"
              onSubmit={() =>
                void a.run(async () => {
                  await api('POST', '/api/wms/skus', {
                    code: f.code,
                    brand: f.brand,
                    description: f.description,
                    ...(f.ref2 ? { ref2: f.ref2 } : {}),
                    ...(f.tecdocRef ? { tecdocRef: f.tecdocRef } : {}),
                    ...(f.familyId ? { familyId: f.familyId } : {}),
                    ...(f.weightKg ? { weightKg: f.weightKg } : {}),
                    ...(admin && f.marginPct ? { marginPct: f.marginPct } : {}),
                    barcodes: f.barcode ? [{ barcode: f.barcode, uom: 'UN', qtyPerUom: 1 }] : [],
                    minStock: f.minQty && activeWh ? [{ warehouseId: activeWh.id, minQty: f.minQty }] : [],
                  });
                  setF(EMPTY);
                  reloadAll();
                }, 'Artigo criado.')
              }
            >
              <Field label="Referência" value={f.code} onChange={(v) => setF({ ...f, code: v })} required maxLength={40} />
              <Field label="Marca" value={f.brand} onChange={(v) => setF({ ...f, brand: v })} required maxLength={80} />
              <div className="col-span-2">
                <Field label="Descrição" value={f.description} onChange={(v) => setF({ ...f, description: v })} required maxLength={200} />
              </div>
              <Field label="Referência 2 (interna)" value={f.ref2} onChange={(v) => setF({ ...f, ref2: v })} maxLength={40} />
              <Field label="Referência TecDoc" value={f.tecdocRef} onChange={(v) => setF({ ...f, tecdocRef: v })} maxLength={40} />
              <Select
                label="Família"
                value={f.familyId}
                onChange={(v) => setF({ ...f, familyId: v })}
                options={[{ value: '', label: '— sem família —' }, ...familyOptions]}
              />
              <Field
                label="Peso (kg)"
                value={f.weightKg}
                onChange={(v) => setF({ ...f, weightKg: v })}
                inputMode="decimal"
                maxLength={12}
              />
              <Field label="Código de barras (EAN)" value={f.barcode} onChange={(v) => setF({ ...f, barcode: v })} maxLength={64} />
              {admin && (
                <Field
                  label="Margem (%)"
                  value={f.marginPct}
                  onChange={(v) => setF({ ...f, marginPct: v })}
                  inputMode="decimal"
                  maxLength={8}
                  hint="Sobre o custo: PVP s/ IVA = custo × (1 + margem). Vazio = sem preço."
                />
              )}
              <Field
                label={`Stock mínimo (${activeWh?.code ?? 'armazém'})`}
                value={f.minQty}
                onChange={(v) => setF({ ...f, minQty: v })}
                inputMode="decimal"
                maxLength={14}
                hint="Opcional. Igual ou abaixo = stock baixo."
              />
              <div className="col-span-2">
                <Button type="submit" disabled={a.busy}>
                  Criar
                </Button>
              </div>
            </Form>
          </Panel>
          <div className="grid gap-4">
            <FamiliesPanel families={fams} onChanged={reloadAll} />
            {manage && <AttributesPanel familyOptions={familyOptions} />}
            <Panel title="Importar CSV">
              <p className="mb-2 text-sm text-ink-soft">
                Colunas: code, brand, description (obrigatórias), base_uom, ref2, tecdoc_ref, weight_kg, barcode. Máx. 1 MB / 2000 linhas.
                Tudo ou nada: uma linha inválida rejeita o ficheiro.
              </p>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Ficheiro .csv</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setCsvName(file.name);
                    if (file.size > 1_000_000) {
                      void a.run(async () => Promise.reject(new Error('Ficheiro demasiado grande')));
                      return;
                    }
                    void file.text().then((text) =>
                      a.run(async () => {
                        const r = await api<{ imported: number }>('POST', '/api/wms/skus/import', undefined, { text });
                        reloadAll();
                        return r;
                      }, `Importação concluída (${file.name}).`),
                    );
                  }}
                />
              </label>
              {csvName && <p className="mt-1 text-xs text-ink-soft">Último ficheiro: {csvName}</p>}
            </Panel>
          </div>
        </div>
      )}
      <ErrorNotice error={a.error} />
      {a.message && <Notice kind="ok">{a.message}</Notice>}
    </Page>
  );
}

/** Edits one article: data, minimum stock in the active warehouse, equivalences. */
function ArticleEditor({
  id,
  familyOptions,
  onClose,
  onSaved,
}: {
  id: string;
  familyOptions: Array<{ value: string; label: string }>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { activeWh, session } = useSession();
  const admin = session?.user.role === 'ADMIN';
  const art = useLoad(() => api<ArticleDetail>('GET', `/api/wms/skus/${id}`), [id]);
  const [f, setF] = useState<typeof EMPTY>();
  const [eq, setEq] = useState({ brand: '', reference: '', kind: 'AFTERMARKET' });
  const a = useAction();
  const d = art.data;
  const v =
    f ??
    (d && {
      ...EMPTY,
      code: d.code,
      brand: d.brand,
      description: d.description,
      ref2: d.ref2 ?? '',
      tecdocRef: d.tecdocRef ?? '',
      familyId: d.familyId ?? '',
      weightKg: plain(d.weightKg),
      minQty: plain(d.minStock.find((m) => m.warehouseId === activeWh?.id)?.minQty),
      marginPct: plain(d.marginPct),
    });
  const set = (patch: Partial<typeof EMPTY>) => v && setF({ ...v, ...patch });
  const done = () => (art.reload(), onSaved());
  return (
    <section aria-label="Editar artigo">
      <Panel title={d ? `Editar ${skuLabel(d)}` : 'Editar artigo'}>
        {!v ? (
          <Loading />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <Form
              className="grid grid-cols-2 gap-2"
              onSubmit={() =>
                void a.run(async () => {
                  await api('PUT', `/api/wms/skus/${id}`, {
                    code: v.code,
                    brand: v.brand,
                    description: v.description,
                    ref2: v.ref2 || null,
                    tecdocRef: v.tecdocRef || null,
                    familyId: v.familyId || null,
                    weightKg: v.weightKg || null,
                    ...(admin ? { marginPct: v.marginPct || null } : {}),
                  });
                  if (activeWh) await api('PUT', `/api/wms/skus/${id}/min-stock`, { warehouseId: activeWh.id, minQty: v.minQty || null });
                  setF(undefined);
                  done();
                }, 'Artigo guardado.')
              }
            >
              <Field label="Referência" value={v.code} onChange={(x) => set({ code: x })} required maxLength={40} />
              <Field label="Marca" value={v.brand} onChange={(x) => set({ brand: x })} required maxLength={80} />
              <div className="col-span-2">
                <Field label="Descrição" value={v.description} onChange={(x) => set({ description: x })} required maxLength={200} />
              </div>
              <Field label="Referência 2 (interna)" value={v.ref2} onChange={(x) => set({ ref2: x })} maxLength={40} />
              <Field label="Referência TecDoc" value={v.tecdocRef} onChange={(x) => set({ tecdocRef: x })} maxLength={40} />
              <Select
                label="Família"
                value={v.familyId}
                onChange={(x) => set({ familyId: x })}
                options={[{ value: '', label: '— sem família —' }, ...familyOptions]}
              />
              <Field label="Peso (kg)" value={v.weightKg} onChange={(x) => set({ weightKg: x })} inputMode="decimal" maxLength={12} />
              <Field
                label={`Stock mínimo (${activeWh?.code ?? 'armazém'})`}
                value={v.minQty}
                onChange={(x) => set({ minQty: x })}
                inputMode="decimal"
                maxLength={14}
                hint="Vazio = sem mínimo."
              />
              {admin && (
                <Field
                  label="Margem (%)"
                  value={v.marginPct}
                  onChange={(x) => set({ marginPct: x })}
                  inputMode="decimal"
                  maxLength={8}
                  hint={d?.lastCost ? `Último custo ${fmtMoney(d.lastCost, 4)} s/ IVA` : 'Ainda sem custo registado.'}
                />
              )}
              <div className="col-span-2 flex gap-2">
                <Button type="submit" disabled={a.busy}>
                  Guardar
                </Button>
                <Button variant="secondary" onClick={onClose}>
                  Fechar
                </Button>
              </div>
            </Form>
            <div>
              <h3 className="mb-1 text-sm font-semibold">Equivalências</h3>
              <p className="mb-2 text-xs text-ink-soft">
                Referências de origem (OEM) e de outras marcas, em stock ou não. Equivalente de equivalente também é equivalente.
              </p>
              <Table<Equivalence>
                rows={d?.equivalences ?? []}
                rowKey={(r) => r.id}
                empty="Sem equivalências."
                cols={[
                  { h: 'Tipo', c: (r) => (r.kind === 'OEM' ? 'Origem (OEM)' : 'Aftermarket') },
                  { h: 'Marca', c: (r) => r.brand },
                  { h: 'Referência', c: (r) => <span className="font-mono">{r.reference}</span> },
                  { h: 'Artigo', c: (r) => r.description ?? 'Não existe em stock' },
                  {
                    h: 'Ações',
                    c: (r) => (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void a.run(
                            async () => (await api('POST', `/api/wms/skus/${id}/equivalences/${r.id}/remove`), done()),
                            'Equivalência removida.',
                          )
                        }
                      >
                        Remover
                      </Button>
                    ),
                  },
                ]}
              />
              <Form
                className="mt-2 grid grid-cols-3 items-end gap-2"
                onSubmit={() =>
                  void a.run(async () => {
                    await api('POST', `/api/wms/skus/${id}/equivalences`, eq);
                    setEq({ brand: '', reference: '', kind: 'AFTERMARKET' });
                    done();
                  }, 'Equivalência adicionada.')
                }
              >
                <Select
                  label="Tipo"
                  value={eq.kind}
                  onChange={(x) => setEq({ ...eq, kind: x })}
                  options={[
                    { value: 'AFTERMARKET', label: 'Aftermarket' },
                    { value: 'OEM', label: 'Origem (OEM)' },
                  ]}
                />
                <Field label="Marca equivalente" value={eq.brand} onChange={(x) => setEq({ ...eq, brand: x })} required maxLength={80} />
                <Field
                  label="Referência equivalente"
                  value={eq.reference}
                  onChange={(x) => setEq({ ...eq, reference: x })}
                  required
                  maxLength={40}
                />
                <div className="col-span-3">
                  <Button type="submit" disabled={a.busy}>
                    Adicionar
                  </Button>
                </div>
              </Form>
              {d && <OldReferences key={`o${id}`} id={id} rows={d.supersessions} onChanged={done} />}
              {d && <AttributeValues key={`a${id}`} id={id} rows={d.attributes} onChanged={done} />}
            </div>
          </div>
        )}
        <ErrorNotice error={art.error ?? a.error} />
        {a.message && <Notice kind="ok">{a.message}</Notice>}
      </Panel>
    </section>
  );
}

/** Old references (replaced or obsolete) that lead to this article. */
function OldReferences({ id, rows, onChanged }: { id: string; rows: Supersession[]; onChanged: () => void }) {
  const [v, setV] = useState({ brand: '', reference: '', kind: 'SUPERSEDED' });
  const a = useAction();
  return (
    <div className="mt-5">
      <h3 className="mb-1 text-sm font-semibold">Referências antigas</h3>
      <p className="mb-2 text-xs text-ink-soft">
        Referências substituídas por este artigo ou descontinuadas (obsoletas) com este artigo como alternativa. Quem pesquisar a referência
        antiga chega aqui.
      </p>
      <Table<Supersession>
        rows={rows}
        rowKey={(r) => r.id}
        empty="Sem referências antigas."
        cols={[
          { h: 'Situação', c: (r) => (r.kind === 'SUPERSEDED' ? 'Substituída' : 'Obsoleta') },
          { h: 'Marca', c: (r) => r.brand },
          { h: 'Referência', c: (r) => <span className="font-mono">{r.reference}</span> },
          {
            h: 'Ações',
            c: (r) => (
              <Button
                variant="secondary"
                onClick={() =>
                  void a.run(
                    async () => (await api('POST', `/api/wms/skus/${id}/supersessions/${r.id}/remove`), onChanged()),
                    'Referência antiga removida.',
                  )
                }
              >
                Remover
              </Button>
            ),
          },
        ]}
      />
      <Form
        className="mt-2 grid grid-cols-3 items-end gap-2"
        onSubmit={() =>
          void a.run(async () => {
            await api('POST', `/api/wms/skus/${id}/supersessions`, v);
            setV({ brand: '', reference: '', kind: 'SUPERSEDED' });
            onChanged();
          }, 'Referência antiga guardada.')
        }
      >
        <Select
          label="Situação"
          value={v.kind}
          onChange={(x) => setV({ ...v, kind: x })}
          options={[
            { value: 'SUPERSEDED', label: 'Substituída' },
            { value: 'OBSOLETE', label: 'Obsoleta' },
          ]}
        />
        <Field label="Marca antiga" value={v.brand} onChange={(x) => setV({ ...v, brand: x })} required maxLength={80} />
        <Field label="Referência antiga" value={v.reference} onChange={(x) => setV({ ...v, reference: x })} required maxLength={40} />
        <div className="col-span-3">
          <Button type="submit" disabled={a.busy}>
            Registar referência
          </Button>
        </div>
      </Form>
      <ErrorNotice error={a.error} />
      {a.message && <Notice kind="ok">{a.message}</Notice>}
    </div>
  );
}

/** Technical attribute values of the article (those of its family, parent family and global ones). */
function AttributeValues({ id, rows, onChanged }: { id: string; rows: AttributeValue[]; onChanged: () => void }) {
  const initial = Object.fromEntries(
    rows.map((r) => [r.id, r.numValue !== null ? plain(r.numValue).replace('.', ',') : (r.textValue ?? '')]),
  );
  const [v, setV] = useState<Record<string, string>>();
  const a = useAction();
  const cur = v ?? initial;
  return (
    <div className="mt-5">
      <h3 className="mb-1 text-sm font-semibold">Atributos técnicos</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-ink-soft">Sem atributos para a família deste artigo. Crie-os no painel «Atributos técnicos».</p>
      ) : (
        <Form
          className="grid grid-cols-2 items-end gap-2"
          onSubmit={() =>
            void a.run(async () => {
              await api('PUT', `/api/wms/skus/${id}/attributes`, {
                values: rows.map((r) => ({ attributeId: r.id, value: cur[r.id]?.trim() || null })),
              });
              setV(undefined);
              onChanged();
            }, 'Atributos guardados.')
          }
        >
          {rows.map((r) => (
            <Field
              key={r.id}
              label={`${r.name}${r.unit ? ` (${r.unit})` : ''}`}
              value={cur[r.id] ?? ''}
              onChange={(x) => setV({ ...cur, [r.id]: x })}
              inputMode={r.dataType === 'NUMBER' ? 'decimal' : 'text'}
              maxLength={80}
            />
          ))}
          <div className="col-span-2">
            <Button type="submit" disabled={a.busy}>
              Atualizar atributos
            </Button>
          </div>
        </Form>
      )}
      <ErrorNotice error={a.error} />
      {a.message && <Notice kind="ok">{a.message}</Notice>}
    </div>
  );
}

/** Technical attribute definitions: name, unit, number or text, for one family or all articles. */
function AttributesPanel({ familyOptions }: { familyOptions: Array<{ value: string; label: string }> }) {
  const list = useLoad(
    () =>
      api<Array<{ id: string; name: string; unit: string | null; dataType: string; familyName: string | null; active: boolean }>>(
        'GET',
        '/api/wms/attributes?includeInactive=true',
      ),
    [],
  );
  const [v, setV] = useState({ name: '', unit: '', dataType: 'NUMBER', familyId: '' });
  const a = useAction();
  return (
    <Panel title="Atributos técnicos">
      <p className="mb-2 text-sm text-ink-soft">
        Medidas e características para filtrar a pesquisa (altura, largura, amperagem…). Um atributo de uma família vale também para as suas
        subfamílias.
      </p>
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        empty="Sem atributos."
        cols={[
          { h: 'Atributo', c: (r) => `${r.name}${r.unit ? ` (${r.unit})` : ''}` },
          { h: 'Tipo', c: (r) => (r.dataType === 'NUMBER' ? 'Número' : 'Texto') },
          { h: 'Família', c: (r) => r.familyName ?? 'Todas' },
          {
            h: 'Estado',
            c: (r) => (
              <Button
                small
                variant="secondary"
                onClick={() =>
                  void a.run(async () => (await api('PUT', `/api/wms/attributes/${r.id}`, { active: !r.active }), list.reload()))
                }
              >
                {r.active ? 'Desativar' : 'Ativar'}
              </Button>
            ),
          },
        ]}
      />
      <Form
        className="mt-2 grid grid-cols-2 items-end gap-2"
        onSubmit={() =>
          void a.run(async () => {
            await api('POST', '/api/wms/attributes', {
              name: v.name,
              dataType: v.dataType,
              ...(v.unit.trim() ? { unit: v.unit } : {}),
              ...(v.familyId ? { familyId: v.familyId } : {}),
            });
            setV({ name: '', unit: '', dataType: 'NUMBER', familyId: '' });
            list.reload();
          }, 'Atributo criado.')
        }
      >
        <Field label="Nome do atributo" value={v.name} onChange={(x) => setV({ ...v, name: x })} required maxLength={60} />
        <Field label="Unidade" value={v.unit} onChange={(x) => setV({ ...v, unit: x })} maxLength={12} placeholder="mm, A, Ah, V…" />
        <Select
          label="Tipo de valor"
          value={v.dataType}
          onChange={(x) => setV({ ...v, dataType: x })}
          options={[
            { value: 'NUMBER', label: 'Número' },
            { value: 'TEXT', label: 'Texto' },
          ]}
        />
        <Select
          label="Família do atributo"
          value={v.familyId}
          onChange={(x) => setV({ ...v, familyId: x })}
          options={[{ value: '', label: 'Todas as famílias' }, ...familyOptions]}
        />
        <div className="col-span-2">
          <Button type="submit" disabled={a.busy}>
            Criar atributo
          </Button>
        </div>
      </Form>
      <ErrorNotice error={list.error ?? a.error} />
      {a.message && <Notice kind="ok">{a.message}</Notice>}
    </Panel>
  );
}

/** Families and sub-families (two levels). */
function FamiliesPanel({ families, onChanged }: { families: FamilyRow[]; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string }>();
  const a = useAction();
  return (
    <Panel title="Famílias">
      <Table<FamilyRow>
        rows={families}
        rowKey={(r) => r.id}
        empty="Sem famílias."
        cols={[
          { h: 'Família', c: (r) => (r.parentId ? <span className="pl-4">› {r.name}</span> : <strong>{r.name}</strong>) },
          { h: 'Artigos', c: (r) => r.articles, num: true },
          {
            h: 'Ações',
            c: (r) => (
              <div className="flex gap-1">
                <Button variant="secondary" onClick={() => setRenaming({ id: r.id, name: r.name })}>
                  Renomear
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void a.run(async () => (await api('POST', `/api/wms/families/${r.id}/remove`), onChanged()), 'Família removida.')
                  }
                >
                  Remover
                </Button>
              </div>
            ),
          },
        ]}
      />
      {renaming && (
        <Form
          className="mt-2 grid grid-cols-[1fr_auto_auto] items-end gap-2"
          onSubmit={() =>
            void a.run(async () => {
              await api('PUT', `/api/wms/families/${renaming.id}`, { name: renaming.name });
              setRenaming(undefined);
              onChanged();
            }, 'Família renomeada.')
          }
        >
          <Field label="Novo nome" value={renaming.name} onChange={(x) => setRenaming({ ...renaming, name: x })} required maxLength={80} />
          <Button type="submit" disabled={a.busy}>
            Guardar
          </Button>
          <Button variant="secondary" onClick={() => setRenaming(undefined)}>
            Cancelar
          </Button>
        </Form>
      )}
      <Form
        className="mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2"
        onSubmit={() =>
          void a.run(async () => {
            await api('POST', '/api/wms/families', { name, ...(parentId ? { parentId } : {}) });
            setName('');
            onChanged();
          }, 'Família criada.')
        }
      >
        <Field label="Nova família" value={name} onChange={setName} required maxLength={80} />
        <Select
          label="Dentro de"
          value={parentId}
          onChange={setParentId}
          options={[
            { value: '', label: '— família principal —' },
            ...families.filter((x) => !x.parentId).map((x) => ({ value: x.id, label: x.name })),
          ]}
        />
        <Button type="submit" disabled={a.busy}>
          Criar família
        </Button>
      </Form>
      <ErrorNotice error={a.error} />
      {a.message && <Notice kind="ok">{a.message}</Notice>}
    </Panel>
  );
}

/** Printable labels for SKUs, locations and boxes. */
export function LabelsPage() {
  const { activeWh } = useSession();
  const wh = activeWh!.id;
  const skus = useLoad(() => loadSkus(), []);
  const nodes = useLoad(() => loadNodes(wh), [wh]);
  const boxes = useLoad(() => loadContainers(wh), [wh]);
  const [kind, setKind] = useState<'sku' | 'node' | 'box'>('node');
  const items =
    kind === 'sku'
      ? (skus.data ?? []).map((s) => ({ id: s.id, value: s.barcodes[0]?.barcode ?? s.code, caption: skuLabel(s) }))
      : kind === 'node'
        ? (nodes.data ?? []).filter((n) => n.holdsStock).map((n) => ({ id: n.id, value: n.code, caption: n.name }))
        : (boxes.data ?? [])
            .filter((b) => b.kind !== 'PACKAGE')
            .map((b) => ({ id: b.id, value: b.code, caption: `Caixa @ ${b.nodePath}` }));
  return (
    <Page
      title="Etiquetas"
      purpose="Etiquetas Code 128 imprimíveis para artigos, localizações e caixas."
      actions={<Button onClick={() => window.print()}>Imprimir</Button>}
    >
      <div className="no-print flex gap-2">
        <Button variant={kind === 'node' ? 'primary' : 'secondary'} onClick={() => setKind('node')}>
          Localizações
        </Button>
        <Button variant={kind === 'box' ? 'primary' : 'secondary'} onClick={() => setKind('box')}>
          Caixas
        </Button>
        <Button variant={kind === 'sku' ? 'primary' : 'secondary'} onClick={() => setKind('sku')}>
          Artigos
        </Button>
      </div>
      <div className="flex flex-wrap gap-3">
        {items.map((i) => (
          <Barcode key={i.id} value={i.value} caption={i.caption} />
        ))}
      </div>
    </Page>
  );
}
