/**
 * @file Plate and VIN helpers and attribute filters (ADR-0041).
 * @module contracts/vehicle
 */
import { describe, expect, it } from 'vitest';
import { decodeVin, normalisePlate, vinCheckDigit } from './vehicle.js';
import { AttrFilters } from './wms.js';

describe('Portuguese plates', () => {
  it('accepts the four national formats with or without separators', () => {
    expect(['aa-12-34', '12 34 AB', '12AB34', 'AB-12-CD'].map(normalisePlate)).toEqual(['AA-12-34', '12-34-AB', '12-AB-34', 'AB-12-CD']);
  });
  it('refuses anything else', () => {
    expect(['A1-23-45', '123456', 'ABCDEF', 'AB-12-3', 'AB-12-345'].map(normalisePlate)).toEqual([null, null, null, null, null]);
  });
});

describe('VIN', () => {
  it('computes the check digit (ISO 3779 / North American rule)', () => {
    expect(vinCheckDigit('1M8GDM9AXKP042788')).toBe('X');
    expect(decodeVin('1M8GDM9AXKP042788')?.checkDigitOk).toBe(true);
  });
  it('reads maker and an indicative model year, and refuses I, O, Q and wrong lengths', () => {
    expect(decodeVin('vf1rfb00x56789012', new Date('2026-12-28'))).toMatchObject({ make: 'Renault', modelYear: 2005, wmi: 'VF1' });
    expect(decodeVin('WVWZZZ1KZAW000001', new Date('2026-12-28'))?.modelYear).toBe(2010);
    // Codes cycle every 30 years: "A" read in 2026 is 2010, never 2040.
    expect(decodeVin('XXXZZZ1KZAW000001', new Date('2026-12-28'))).toMatchObject({ make: null, modelYear: 2010 });
    expect(['WVWZZZ1KZAW00000I', 'WVWZZZ1KZAW0000', 'WVWZZZ1KZAW00000Q1'].map((v) => decodeVin(v))).toEqual([null, null, null]);
  });
});

describe('Attribute filters', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  it('parses ranges (decimal comma) and text, one or several', () => {
    expect(AttrFilters.parse(`${id}:10,5:`)).toEqual([{ attributeId: id, min: '10.5', max: null, text: null }]);
    expect(AttrFilters.parse([`${id}::20`, `${id}=h4 `])).toEqual([
      { attributeId: id, min: null, max: '20', text: null },
      { attributeId: id, min: null, max: null, text: 'H4' },
    ]);
  });
  it('refuses malformed filters and more than five', () => {
    expect(AttrFilters.safeParse(`${id}::`).success).toBe(false);
    expect(AttrFilters.safeParse('x:1:2').success).toBe(false);
    expect(AttrFilters.safeParse(Array(6).fill(`${id}:1:`)).success).toBe(false);
  });
});
