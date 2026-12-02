// Radioactive source physics helpers: decay correction and A/D categorization.
//
// Category bands (A/D ratio) follow the publicly documented 5-category scheme for sealed sources:
//   Cat 1: A/D >= 1000, Cat 2: 10 <= A/D < 1000, Cat 3: 1 <= A/D < 10,
//   Cat 4: 0.01 <= A/D < 1, Cat 5: A/D < 0.01.
// The D-values and half-lives below are a starter reference table. A regulator must verify them
// against its official reference data before relying on the computed category.

export interface NuclideRef {
  symbol: string;
  halfLifeDays: number;
  /** D-value in TBq (activity above which a source is considered dangerous). */
  dValueTBq: number;
}

const Y = 365.25;

export const NUCLIDES: NuclideRef[] = [
  { symbol: "Am-241", halfLifeDays: 432.2 * Y, dValueTBq: 0.06 },
  { symbol: "Am-241/Be", halfLifeDays: 432.2 * Y, dValueTBq: 0.06 },
  { symbol: "Cd-109", halfLifeDays: 461.4, dValueTBq: 20 },
  { symbol: "Cf-252", halfLifeDays: 2.645 * Y, dValueTBq: 0.02 },
  { symbol: "Cm-244", halfLifeDays: 18.1 * Y, dValueTBq: 0.05 },
  { symbol: "Co-57", halfLifeDays: 271.7, dValueTBq: 0.7 },
  { symbol: "Co-60", halfLifeDays: 5.271 * Y, dValueTBq: 0.03 },
  { symbol: "Cs-137", halfLifeDays: 30.17 * Y, dValueTBq: 0.1 },
  { symbol: "Fe-55", halfLifeDays: 2.737 * Y, dValueTBq: 800 },
  { symbol: "Ge-68", halfLifeDays: 270.9, dValueTBq: 0.7 },
  { symbol: "H-3", halfLifeDays: 12.32 * Y, dValueTBq: 2000 },
  { symbol: "I-125", halfLifeDays: 59.4, dValueTBq: 0.2 },
  { symbol: "Ir-192", halfLifeDays: 73.83, dValueTBq: 0.08 },
  { symbol: "Kr-85", halfLifeDays: 10.76 * Y, dValueTBq: 30 },
  { symbol: "Ni-63", halfLifeDays: 101.2 * Y, dValueTBq: 60 },
  { symbol: "Pm-147", halfLifeDays: 2.62 * Y, dValueTBq: 40 },
  { symbol: "Po-210", halfLifeDays: 138.4, dValueTBq: 0.06 },
  { symbol: "Ra-226", halfLifeDays: 1600 * Y, dValueTBq: 0.04 },
  { symbol: "Se-75", halfLifeDays: 119.8, dValueTBq: 0.2 },
  { symbol: "Sr-90", halfLifeDays: 28.79 * Y, dValueTBq: 1 },
  { symbol: "Tl-204", halfLifeDays: 3.78 * Y, dValueTBq: 20 },
  { symbol: "Yb-169", halfLifeDays: 32.0, dValueTBq: 0.3 },
];

export function findNuclide(symbol: string | null | undefined): NuclideRef | undefined {
  return NUCLIDES.find((n) => n.symbol === symbol);
}

const DAY_MS = 86_400_000;

/** Activity (same unit as input) decayed from referenceDate to atDate. Never increases for future-dated references. */
export function decayedActivity(activity: number, halfLifeDays: number, referenceDate: string, atDate: string): number {
  const elapsedDays = Math.max(0, (Date.parse(atDate) - Date.parse(referenceDate)) / DAY_MS);
  return activity * Math.pow(0.5, elapsedDays / halfLifeDays);
}

export type SourceCategory = 1 | 2 | 3 | 4 | 5;

export function categoryFromRatio(aOverD: number): SourceCategory {
  if (aOverD >= 1000) return 1;
  if (aOverD >= 10) return 2;
  if (aOverD >= 1) return 3;
  if (aOverD >= 0.01) return 4;
  return 5;
}

export interface SourceAssessment {
  currentActivityTBq: number;
  aOverD: number;
  category: SourceCategory;
}

/** Null when the nuclide is not in the reference table or data is missing; the UI then shows "not assessed". */
export function assessSource(
  nuclide: string | null | undefined,
  activityTBq: number | null | undefined,
  referenceDate: string | null | undefined,
  atDate: string,
): SourceAssessment | null {
  const ref = findNuclide(nuclide);
  if (!ref || activityTBq == null || !referenceDate || !(activityTBq >= 0)) return null;
  const current = decayedActivity(activityTBq, ref.halfLifeDays, referenceDate, atDate);
  const ratio = current / ref.dValueTBq;
  return { currentActivityTBq: current, aOverD: ratio, category: categoryFromRatio(ratio) };
}

export const SOURCE_KINDS = ["sealed", "unsealed", "generator"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  sealed: "Sealed source",
  unsealed: "Unsealed source",
  generator: "Radiation generator (X-ray, accelerator)",
};

export const SOURCE_STATUSES = [
  "in_use",
  "in_storage",
  "disused",
  "transferred",
  "exported",
  "disposed",
  "lost",
  "stolen",
  "recovered",
] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

/** Statuses that mean the source is out of regulatory control and needs urgent attention. */
export const OUT_OF_CONTROL: SourceStatus[] = ["lost", "stolen"];
/** Statuses that end the source's life in this register. */
export const TERMINAL_SOURCE: SourceStatus[] = ["exported", "disposed"];
