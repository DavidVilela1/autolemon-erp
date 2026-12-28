/**
 * @file Vehicle identification contracts (Sales, ADR-0041): Portuguese plates, VINs, an offline
 * VIN decode and the vehicle record. Shared by the API and the web app (form pre-fill).
 * @module contracts/vehicle
 *
 * The offline decode reads only what the VIN itself says: the maker (WMI, positions 1-3), a
 * model-year code (position 10) and the check digit (position 9). Model, engine and version
 * need a data provider (TecDoc or a plate service); none is connected by default.
 */
import { z } from 'zod';
import { SafeLine, Uuid } from './common.js';

const PLATE_PAIRS = [/^[A-Z]{2}\d{4}$/, /^\d{4}[A-Z]{2}$/, /^\d{2}[A-Z]{2}\d{2}$/, /^[A-Z]{2}\d{2}[A-Z]{2}$/];

/**
 * Portuguese plate in "AA-00-00" form, or null. Accepts the four national formats (AA-00-00,
 * 00-00-AA, 00-AA-00, AA-00-AA) written with or without dashes or spaces.
 */
export function normalisePlate(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, '');
  if (!PLATE_PAIRS.some((p) => p.test(s))) return null;
  return `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
}

/** VIN: 17 characters, digits and capital letters except I, O and Q. */
export const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

const TRANSLIT: Record<string, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  E: 5,
  F: 6,
  G: 7,
  H: 8,
  J: 1,
  K: 2,
  L: 3,
  M: 4,
  N: 5,
  P: 7,
  R: 9,
  S: 2,
  T: 3,
  U: 4,
  V: 5,
  W: 6,
  X: 7,
  Y: 8,
  Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

/** The check digit (position 9) the VIN should carry: "0"-"9" or "X". */
export function vinCheckDigit(vin: string): string {
  const sum = [...vin].reduce((acc, ch, i) => acc + (/\d/.test(ch) ? Number(ch) : (TRANSLIT[ch] ?? 0)) * WEIGHTS[i]!, 0);
  const r = sum % 11;
  return r === 10 ? 'X' : String(r);
}

/** Manufacturer by World Manufacturer Identifier (positions 1-3). Not exhaustive. */
const WMI: Record<string, string> = {
  VF1: 'Renault',
  VF3: 'Peugeot',
  VF7: 'Citroën',
  VR3: 'Peugeot',
  VR7: 'Citroën',
  VR1: 'DS',
  VXK: 'Opel',
  UU1: 'Dacia',
  VNK: 'Toyota',
  W0L: 'Opel',
  W0V: 'Opel',
  WVW: 'Volkswagen',
  WV1: 'Volkswagen',
  WV2: 'Volkswagen',
  WAU: 'Audi',
  WUA: 'Audi',
  WBA: 'BMW',
  WBS: 'BMW',
  WBY: 'BMW',
  WMW: 'MINI',
  WDB: 'Mercedes-Benz',
  WDD: 'Mercedes-Benz',
  WDC: 'Mercedes-Benz',
  WDF: 'Mercedes-Benz',
  W1K: 'Mercedes-Benz',
  W1N: 'Mercedes-Benz',
  W1V: 'Mercedes-Benz',
  WME: 'smart',
  WP0: 'Porsche',
  WP1: 'Porsche',
  WF0: 'Ford',
  VS6: 'Ford',
  TMB: 'Škoda',
  VSS: 'SEAT',
  VSK: 'Nissan',
  ZFA: 'Fiat',
  ZAR: 'Alfa Romeo',
  ZLA: 'Lancia',
  ZFF: 'Ferrari',
  ZCF: 'Iveco',
  SAL: 'Land Rover',
  SAJ: 'Jaguar',
  SB1: 'Toyota',
  JTD: 'Toyota',
  JTE: 'Toyota',
  JT2: 'Toyota',
  NMT: 'Toyota',
  JHM: 'Honda',
  SHH: 'Honda',
  JN1: 'Nissan',
  SJN: 'Nissan',
  JMZ: 'Mazda',
  JMB: 'Mitsubishi',
  JSA: 'Suzuki',
  TSM: 'Suzuki',
  KMH: 'Hyundai',
  TMA: 'Hyundai',
  NLH: 'Hyundai',
  KNA: 'Kia',
  KNE: 'Kia',
  U5Y: 'Kia',
  YV1: 'Volvo',
  YS3: 'Saab',
  XP7: 'Tesla',
  '5YJ': 'Tesla',
  LRW: 'Tesla',
  WMA: 'MAN',
};

/** Model-year codes in their 30-year cycle (position 10): A = 1980/2010 … 9 = 2009/2039. */
const YEAR_CODES = 'ABCDEFGHJKLMNPRSTVWXY123456789';

/** What a VIN says by itself. `modelYear` is indicative: European makers need not encode it. */
export interface VinDecode {
  vin: string;
  wmi: string;
  make: string | null;
  modelYear: number | null;
  /** Position 9 matches the computed check digit (mandatory in North America only). */
  checkDigitOk: boolean;
}

/** Offline VIN decode, or null when the text is not a well-formed VIN. */
export function decodeVin(input: string, now = new Date()): VinDecode | null {
  const vin = input.toUpperCase().replace(/\s/g, '');
  if (!VIN_PATTERN.test(vin)) return null;
  const idx = YEAR_CODES.indexOf(vin[9]!);
  let modelYear: number | null = null;
  if (idx >= 0) {
    const latest = now.getFullYear() + 1;
    const base = 1980 + idx;
    modelYear = base + Math.floor((latest - base) / 30) * 30;
  }
  return { vin, wmi: vin.slice(0, 3), make: WMI[vin.slice(0, 3)] ?? null, modelYear, checkDigitOk: vinCheckDigit(vin) === vin[8] };
}

/** Plate or VIN typed in the identification form, with the customer being served (optional). */
export const IdentifyVehicleInput = z
  .object({ query: SafeLine(25).refine((s) => s.trim().length > 0, 'Indique a matrícula ou o VIN'), customerId: Uuid.optional() })
  .strict();

/** Fuel types of a vehicle record. */
export const FUELS = ['GASOLINA', 'GASOLEO', 'GPL', 'GNV', 'ELETRICO', 'HIBRIDO', 'HIBRIDO_PLUGIN', 'OUTRO'] as const;

const thisYear = () => new Date().getFullYear();
/** A vehicle typed in by hand (after a search found nothing) or corrected. */
export const VehicleInput = z
  .object({
    plate: z
      .string()
      .max(10)
      .transform((s, ctx) => {
        const p = normalisePlate(s);
        if (!p) ctx.addIssue({ code: 'custom', message: 'Matrícula portuguesa inválida' });
        return p ?? z.NEVER;
      })
      .optional(),
    vin: z
      .string()
      .max(20)
      .transform((s) => s.toUpperCase().replace(/\s/g, ''))
      .refine((s) => VIN_PATTERN.test(s), 'VIN inválido (17 caracteres, sem I, O, Q)')
      .optional(),
    make: SafeLine(40).refine((s) => s.trim().length > 0, 'Marca obrigatória'),
    model: SafeLine(60).optional(),
    version: SafeLine(80).optional(),
    year: z.coerce
      .number()
      .int()
      .min(1900)
      .refine((y) => y <= thisYear() + 1, 'Ano no futuro')
      .optional(),
    engineCode: SafeLine(30).optional(),
    engineCc: z.coerce.number().int().min(1).max(20000).optional(),
    powerKw: z.coerce.number().int().min(1).max(2000).optional(),
    fuel: z.enum(FUELS).optional(),
    /** The search (NOT_FOUND) this entry completes; it is marked ADDED. */
    searchId: Uuid.optional(),
  })
  .strict()
  .refine((v) => v.plate || v.vin, 'Indique a matrícula ou o VIN');

/** Identification history filters. */
export const VehicleSearchQuery = z
  .object({ customerId: Uuid.optional(), limit: z.coerce.number().int().min(1).max(200).default(50) })
  .strict();
