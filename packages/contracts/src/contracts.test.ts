/**
 * @file Unit tests: shared validation contracts (strictness, normalisation, rejection).
 * @module contracts
 */
import { describe, expect, it } from 'vitest';
import {
  ArticleRef,
  Barcode,
  Code,
  CreateCustomerInput,
  CreateSalesOrderInput,
  CustomerVisitInput,
  CreateSkuInput,
  DiscountPct,
  HolderRef,
  isValidNif,
  MarginPct,
  Money,
  normaliseRef,
  Qty,
  SafeLine,
  TaxId,
  UnitCost,
  Uuid,
} from './index.js';

describe('contracts', () => {
  it('normalises and bounds quantities', () => {
    expect(Qty.parse('007.500')).toBe('7.5');
    expect(Qty.parse(12)).toBe('12');
    for (const bad of [0, -1, '1.2345', 'abc', '1e5', 2e9, Number.NaN]) expect(Qty.safeParse(bad).success).toBe(false);
  });
  it('codes are upper-cased and formula-safe', () => {
    expect(Code.parse(' brk-001 ')).toBe('BRK-001');
    for (const bad of ['=1', '+A', '-A', '@A', 'A B', '', 'x'.repeat(41)]) expect(Code.safeParse(bad).success).toBe(false);
  });
  it('article references keep single inner spaces, compare by letters and digits only, stay formula-safe', () => {
    expect(ArticleRef.parse(' 0  986 494 123 ')).toBe('0 986 494 123');
    expect(normaliseRef('0 986-494.123')).toBe('0986494123');
    for (const bad of ['=1', '-A', ' ', 'A\u0000B', 'x'.repeat(41)]) expect(ArticleRef.safeParse(bad).success).toBe(false);
    expect(ArticleRef.parse('a\tb')).toBe('A B'); // pasted whitespace becomes one space
    expect(Barcode.parse(' SC 77 1 ')).toBe('SC 77 1');
    expect(Barcode.safeParse('A\tB').success).toBe(false);
  });
  it('costs and margins accept a decimal comma and stay within bounds', () => {
    expect(UnitCost.parse('12,5')).toBe('12.5');
    expect(UnitCost.parse(0)).toBe('0');
    for (const bad of ['-1', '1.23456', 'abc', '1e3']) expect(UnitCost.safeParse(bad).success).toBe(false);
    expect(MarginPct.parse('33,33')).toBe('33.33');
    for (const bad of ['-5', '10000.01', '1.234']) expect(MarginPct.safeParse(bad).success).toBe(false);
  });
  it('rejects control characters but keeps markup as literal text', () => {
    expect(SafeLine(50).safeParse('a\nb').success).toBe(false);
    expect(SafeLine(50).parse('<b>x</b>')).toBe('<b>x</b>');
  });
  it('requires canonical UUIDs and exactly one holder', () => {
    expect(Uuid.safeParse('A0000000-0000-0000-0000-000000000000').success).toBe(false);
    expect(HolderRef.safeParse({}).success).toBe(false);
    expect(
      HolderRef.safeParse({ nodeId: '00000000-0000-4000-8000-000000000000', containerId: '00000000-0000-4000-8000-000000000001' }).success,
    ).toBe(false);
  });
  it('strict DTOs reject unknown fields (mass assignment)', () => {
    expect(CreateSkuInput.safeParse({ code: 'A', brand: 'B', description: 'x', companyId: 'evil' }).success).toBe(false);
  });
});

describe('sales contracts', () => {
  it('accepts Portuguese NIFs with a valid check digit and EU VAT numbers with their prefix', () => {
    expect(isValidNif('123456789')).toBe(true);
    expect(isValidNif('123456780')).toBe(false);
    expect(TaxId.parse(' 123 456 789 ')).toBe('123456789');
    expect(TaxId.parse('pt123456789')).toBe('123456789'); // the PT prefix is dropped
    expect(TaxId.parse('ESB12345678')).toBe('ESB12345678');
    for (const bad of ['123456780', 'PT123456780', '12345', 'X1', '=123456789']) expect(TaxId.safeParse(bad).success).toBe(false);
  });

  it('bounds discounts and requires a customer and at least one line', () => {
    expect(DiscountPct.parse('12,5')).toBe('12.5');
    for (const bad of ['101', '-1', '1.234', 'x']) expect(DiscountPct.safeParse(bad).success).toBe(false);
    const sku = '00000000-0000-4000-8000-000000000001';
    expect(CreateSalesOrderInput.safeParse({ customerId: sku, lines: [] }).success).toBe(false);
    expect(CreateSalesOrderInput.parse({ customerId: sku, lines: [{ skuId: sku, qty: 2, unitPrice: '9,90' }] }).lines[0]).toEqual({
      skuId: sku,
      qty: '2',
      unitPrice: '9.90',
    });
  });

  it('checks customer terms: Fatura has payment days, Fatura-Recibo none; plafond in euros; visits not in the future', () => {
    expect(
      CreateCustomerInput.parse({ kind: 'BUSINESS', name: 'A', invoiceType: 'FATURA', paymentDays: '60', country: 'es' }),
    ).toMatchObject({
      paymentDays: 60,
      country: 'ES',
    });
    expect(CreateCustomerInput.safeParse({ kind: 'BUSINESS', name: 'A', invoiceType: 'FATURA_RECIBO', paymentDays: 30 }).success).toBe(
      false,
    );
    expect(CreateCustomerInput.safeParse({ kind: 'BUSINESS', name: 'A', discountPct: '10' }).success).toBe(false); // price tables now
    expect(Money.parse('1500,5')).toBe('1500.5');
    for (const bad of ['-1', '1.234', 'abc']) expect(Money.safeParse(bad).success).toBe(false);
    expect(CustomerVisitInput.safeParse({ visitedOn: '2026-01-10', note: 'Apresentação de catálogo' }).success).toBe(true);
    expect(CustomerVisitInput.safeParse({ visitedOn: '2999-01-01', note: 'x' }).success).toBe(false);
    expect(CustomerVisitInput.safeParse({ visitedOn: '2026-01-10', note: '  ' }).success).toBe(false);
  });
});
