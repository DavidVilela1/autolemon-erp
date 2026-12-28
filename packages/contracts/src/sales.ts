/**
 * @file Sales module contracts (ADR-0038): customers and internal sales orders. No invoicing.
 * @module contracts (owning module: sales)
 */
import { z } from 'zod';
import { Qty, SafeLine, SafeText, Uuid } from './common.js';
import { AttrFilters, UnitCost } from './wms.js';

/** True for a valid Portuguese NIF/NIPC (9 digits, mod-11 check digit). */
export function isValidNif(nif: string): boolean {
  if (!/^[0-9]{9}$/.test(nif)) return false;
  const sum = [...nif.slice(0, 8)].reduce((s, d, i) => s + Number(d) * (9 - i), 0);
  const check = 11 - (sum % 11);
  return (check >= 10 ? 0 : check) === Number(nif[8]);
}

/**
 * Tax id: a Portuguese NIF (spaces allowed, check digit verified) or an EU VAT number with its
 * country prefix (e.g. "ESB12345678"). Stored upper-case without spaces; "PT" before a NIF is dropped.
 */
export const TaxId = z
  .string()
  .max(30)
  .transform((s) =>
    s
      .toUpperCase()
      .replace(/[\s.-]/g, '')
      .replace(/^PT(?=[0-9]{9}$)/, ''),
  )
  .refine((s) => /^([0-9]{9}|[A-Z]{2}[A-Z0-9]{2,18})$/.test(s), 'NIF inválido (9 dígitos, ou NIF estrangeiro com o prefixo do país)')
  .refine((s) => !/^[0-9]{9}$/.test(s) || isValidNif(s), 'NIF inválido (dígito de controlo)');

/** Discount in percent, 0–100 with up to 2 decimals (decimal comma accepted). */
export const DiscountPct = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim().replace(',', '.')))
  .refine((s) => /^\d{1,3}(\.\d{1,2})?$/.test(s) && Number(s) <= 100, 'Desconto inválido (0 a 100 %, máx. 2 casas decimais)');

/** Phone, e-mail and street address of a customer (stored encrypted as one value). */
export const CustomerContact = z
  .object({
    phone: SafeLine(40).optional(),
    email: z.string().trim().max(120).email('E-mail inválido').optional().or(z.literal('')),
    address: SafeText(300).optional(),
  })
  .strict();

/** Amount in EUR, ≥ 0, up to 2 decimals (decimal comma accepted). */
export const Money = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim().replace(',', '.')))
  .refine((s) => /^\d{1,12}(\.\d{1,2})?$/.test(s), 'Valor inválido (euros, máx. 2 casas decimais)');

/** ISO 3166-1 alpha-2 country code, e.g. PT, ES. */
export const CountryCode = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{2}$/.test(s), 'País inválido (código de 2 letras, ex.: PT)');

/** Fields shared by customer creation and change. `null` clears an optional link or value. */
const customerFields = {
  kind: z.enum(['BUSINESS', 'PRIVATE']),
  name: SafeLine(120).refine((s) => s.length > 0, 'Nome obrigatório'),
  taxId: TaxId.nullable(),
  contact: CustomerContact,
  country: CountryCode,
  region: SafeLine(80),
  city: SafeLine(80),
  priceTableId: Uuid.nullable(),
  salespersonId: Uuid.nullable(),
  creditLimit: Money.nullable(),
  /** FATURA: paid within `paymentDays` (default 30); FATURA_RECIBO: paid when issued. */
  invoiceType: z.enum(['FATURA', 'FATURA_RECIBO']),
  paymentDays: z.coerce.number().int().min(1).max(365),
  note: SafeText(500),
};
const noDaysWithReceipt = (c: { invoiceType?: string; paymentDays?: number }) =>
  !(c.invoiceType === 'FATURA_RECIBO' && c.paymentDays !== undefined);
const daysMsg = { message: 'Fatura-Recibo é paga no ato: não tem prazo de pagamento', path: ['paymentDays'] };

/** New customer (country defaults to PT, invoicing to Fatura-Recibo). */
export const CreateCustomerInput = z
  .object({ ...customerFields })
  .partial()
  .required({ kind: true, name: true })
  .strict()
  .refine(noDaysWithReceipt, daysMsg);

/** Customer change: omitted fields stay as they are. */
export const UpdateCustomerInput = z
  .object({ ...customerFields, active: z.boolean() })
  .partial()
  .strict()
  .refine(noDaysWithReceipt, daysMsg);

/** New price table: a name and the discount it gives over the articles' sale price. */
export const CreatePriceTableInput = z
  .object({ name: SafeLine(80).refine((s) => s.length > 0, 'Nome obrigatório'), discountPct: DiscountPct })
  .strict();

/** Price table change. */
export const UpdatePriceTableInput = z
  .object({
    name: SafeLine(80)
      .refine((s) => s.length > 0, 'Nome obrigatório')
      .optional(),
    discountPct: DiscountPct.optional(),
    active: z.boolean().optional(),
  })
  .strict();

/** A commercial visit to a customer (date, not in the future, and what happened). */
export const CustomerVisitInput = z
  .object({
    visitedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD)')
      // One day of slack: "today" in Lisbon can still be yesterday in UTC around midnight.
      .refine(
        (d) => !Number.isNaN(Date.parse(d)) && d <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
        'A data não pode ser futura',
      ),
    note: SafeText(1000).refine((s) => s.trim().length > 0, 'Descreva a visita'),
  })
  .strict();

/** Customer search: name, number or tax id. */
export const CustomerQuery = z
  .object({
    q: SafeLine(80).optional(),
    salespersonId: Uuid.optional(),
    includeInactive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  })
  .strict();

/**
 * Sales order line. `unitPrice` (€ without IVA) defaults to the article's sale price; an
 * article without one needs it typed in. `discountPct` defaults to the discount of the
 * customer's price table (0 without one).
 */
export const SalesLineInput = z
  .object({ skuId: Uuid, qty: Qty, unitPrice: UnitCost.optional(), discountPct: DiscountPct.optional() })
  .strict();

/** New internal sales order (DRAFT) in the warehouse of the route. */
export const CreateSalesOrderInput = z
  .object({
    customerId: Uuid,
    /** The vehicle the parts are for (from the identification form). */
    vehicleId: Uuid.optional(),
    lines: z.array(SalesLineInput).min(1).max(200),
    note: SafeText(500).optional(),
  })
  .strict();

/** Replaces the lines (and note) of a DRAFT order. */
export const ReplaceSalesLinesInput = z.object({ lines: z.array(SalesLineInput).min(1).max(200), note: SafeText(500).optional() }).strict();

/** Sales order list filters. */
export const SalesOrderQuery = z
  .object({
    status: z.enum(['DRAFT', 'CONFIRMED', 'CANCELLED']).optional(),
    customerId: Uuid.optional(),
    q: SafeLine(80).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  })
  .strict();

/**
 * Article lookup for a sales order or the parts search: reference (also equivalent, OEM or
 * replaced references), description or barcode, and/or family and technical-attribute filters.
 */
export const SalesArticleQuery = z
  .object({
    q: SafeLine(80).optional(),
    familyId: Uuid.optional(),
    attr: AttrFilters,
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()
  .refine((f) => f.q?.trim() || f.familyId || f.attr?.length, 'Indique uma referência ou um filtro');

// ---------------------------------------------------------------- cores (cascos), ADR-0041

/**
 * Core options of the company. The base rule (deposit charged on sale, credit due when the
 * core comes back) is always on. Changing an option affects only deposits created afterwards.
 */
export const SalesSettingsInput = z
  .object({
    coreSupplierReturns: z.boolean(),
    corePartialCredit: z.boolean(),
    /** Days the vehicle search history is kept; null = kept; omitted = unchanged (ADR-0042). */
    vehicleSearchDays: z.number().int().min(30).max(3650).nullable().optional(),
  })
  .strict();

/** Goods a customer brings back from a dispatched order (units go to a WMS inspection node). */
export const SalesReturnInput = z
  .object({
    inspectionNodeId: Uuid,
    lines: z
      .array(z.object({ lineNo: z.number().int().min(1), qty: Qty }).strict())
      .min(1)
      .max(200),
    note: SafeLine(300).optional(),
  })
  .strict();

/** Deposit per unit (EUR without IVA) of an article sold with a core; null removes it. */
export const CoreValueInput = z.object({ value: Money.refine((s) => Number(s) > 0, 'Valor tem de ser positivo').nullable() }).strict();

/** Possible results of a core inspection. */
export const CORE_RESULTS = ['ACCEPTED', 'PARTIAL', 'REJECTED'] as const;
/** Cores handed back for one deposit; `credit` only for PARTIAL (ACCEPTED = full, REJECTED = 0). */
export const CoreReturnInput = z
  .object({ qty: Qty, result: z.enum(CORE_RESULTS), credit: Money.optional(), note: SafeLine(300).optional() })
  .strict()
  .refine((v) => (v.result === 'PARTIAL') === (v.credit !== undefined), 'Indique o crédito só numa aceitação parcial');

/** Accepted cores sent back to a supplier (reconstructor), with the credit expected from it. */
export const CoreSupplierReturnInput = z.object({ supplierId: Uuid, qty: Qty, expectedCredit: Money }).strict();
/** The supplier's credit actually received. */
export const CoreSupplierCreditInput = z.object({ amount: Money }).strict();

/** Core deposit list filters. */
export const CoreDepositQuery = z
  .object({
    status: z.enum(['OPEN', 'CLOSED', 'CANCELLED', 'ALL']).default('OPEN'),
    customerId: Uuid.optional(),
    limit: z.coerce.number().int().min(1).max(500).default(200),
  })
  .strict();
