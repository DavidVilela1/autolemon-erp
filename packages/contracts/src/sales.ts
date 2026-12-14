/**
 * @file Sales module contracts (ADR-0038): customers and internal sales orders. No invoicing.
 * @module contracts (owning module: sales)
 */
import { z } from 'zod';
import { Qty, SafeLine, SafeText, Uuid } from './common.js';
import { UnitCost } from './wms.js';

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

/** Contact details of a customer (stored encrypted as one value). */
export const CustomerContact = z
  .object({
    phone: SafeLine(40).optional(),
    email: z.string().trim().max(120).email('E-mail inválido').optional().or(z.literal('')),
    address: SafeText(300).optional(),
  })
  .strict();

/** New customer. */
export const CreateCustomerInput = z
  .object({
    kind: z.enum(['BUSINESS', 'PRIVATE']),
    name: SafeLine(120).refine((s) => s.length > 0, 'Nome obrigatório'),
    taxId: TaxId.optional(),
    contact: CustomerContact.optional(),
    discountPct: DiscountPct.optional(),
    note: SafeText(500).optional(),
  })
  .strict();

/** Customer change (fields omitted stay; `taxId: null` removes it). */
export const UpdateCustomerInput = z
  .object({
    kind: z.enum(['BUSINESS', 'PRIVATE']).optional(),
    name: SafeLine(120)
      .refine((s) => s.length > 0, 'Nome obrigatório')
      .optional(),
    taxId: TaxId.nullable().optional(),
    contact: CustomerContact.optional(),
    discountPct: DiscountPct.optional(),
    note: SafeText(500).optional(),
    active: z.boolean().optional(),
  })
  .strict();

/** Customer search: name, number or tax id. */
export const CustomerQuery = z
  .object({
    q: SafeLine(80).optional(),
    includeInactive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  })
  .strict();

/**
 * Sales order line. `unitPrice` (€ without IVA) defaults to the article's sale price; an
 * article without one needs it typed in. `discountPct` defaults to the customer's discount.
 */
export const SalesLineInput = z
  .object({ skuId: Uuid, qty: Qty, unitPrice: UnitCost.optional(), discountPct: DiscountPct.optional() })
  .strict();

/** New internal sales order (DRAFT) in the warehouse of the route. */
export const CreateSalesOrderInput = z
  .object({ customerId: Uuid, lines: z.array(SalesLineInput).min(1).max(200), note: SafeText(500).optional() })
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

/** Article lookup for a sales order: reference, description or barcode. */
export const SalesArticleQuery = z.object({ q: SafeLine(80), limit: z.coerce.number().int().min(1).max(50).default(20) }).strict();
