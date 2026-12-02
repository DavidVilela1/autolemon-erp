/**
 * @file Unit tests: shared validation contracts (strictness, normalisation, rejection).
 * @module contracts
 */
import { describe, expect, it } from 'vitest';
import { ArticleRef, Barcode, Code, CreateSkuInput, HolderRef, MarginPct, normaliseRef, Qty, SafeLine, UnitCost, Uuid } from './index.js';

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
