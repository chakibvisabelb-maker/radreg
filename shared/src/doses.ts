// Occupational dose limits (mSv), following the internationally accepted occupational limits.
// A regulator can tighten these; they are constants here so the API and UI agree.

export const DOSE_LIMITS = {
  /** Effective dose, any single year. */
  effectiveYear: 50,
  /** Effective dose, averaged over 5 consecutive years (100 mSv in 5 years). */
  effectiveFiveYearAverage: 20,
  /** Equivalent dose to the lens of the eye, per year (averaged over 5 years). */
  lensYear: 20,
  /** Equivalent dose to the skin, per year. */
  skinYear: 500,
  /** Investigation level for annual effective dose: above this the regulator follows up. */
  investigationYear: 6,
} as const;

export type DoseLevel = "normal" | "investigation" | "above_average_limit" | "above_annual_limit";

export interface AnnualDose {
  effective: number;
  skin: number;
  lens: number;
}

/** Classifies one worker's total for one calendar year. */
export function doseLevel(year: AnnualDose): DoseLevel {
  if (year.effective > DOSE_LIMITS.effectiveYear || year.skin > DOSE_LIMITS.skinYear) return "above_annual_limit";
  if (year.effective > DOSE_LIMITS.effectiveFiveYearAverage || year.lens > DOSE_LIMITS.lensYear) return "above_average_limit";
  if (year.effective > DOSE_LIMITS.investigationYear) return "investigation";
  return "normal";
}

export const DOSE_LEVEL_LABELS: Record<DoseLevel, string> = {
  normal: "Within limits",
  investigation: "Above investigation level",
  above_average_limit: "Above 20 mSv (average limit)",
  above_annual_limit: "Above annual limit",
};

/** Investigation level for one monitoring period: the annual investigation level pro-rated to the period's length. */
export function periodInvestigationLevel(periodStart: string, periodEnd: string): number {
  const days = Math.round((Date.parse(periodEnd) - Date.parse(periodStart)) / 86_400_000) + 1;
  return (DOSE_LIMITS.investigationYear * Math.max(1, Math.min(days, 366))) / 365;
}

/** Whether a single dose record is above the investigation level for its period. */
export function aboveInvestigation(effectiveMsv: number, periodStart: string, periodEnd: string): boolean {
  return effectiveMsv > periodInvestigationLevel(periodStart, periodEnd);
}

/** Sums the five-year window ending with `year`, to check the 100 mSv / 5 years limit. */
export function fiveYearTotal(byYear: Record<number, number>, year: number): number {
  let total = 0;
  for (let y = year - 4; y <= year; y++) total += byYear[y] ?? 0;
  return total;
}

export const EVENT_TYPES = [
  "lost_source",
  "stolen_source",
  "found_source",
  "overexposure",
  "contamination",
  "transport",
  "equipment_failure",
  "unauthorized_possession",
  "other",
] as const;
export const EVENT_SEVERITIES = ["low", "medium", "high"] as const;
export const EVENT_STATUSES = ["open", "under_investigation", "closed"] as const;

/** Event types that typically matter for the international trafficking database. */
export const ITDB_TYPICAL: readonly string[] = ["lost_source", "stolen_source", "found_source", "unauthorized_possession"];
