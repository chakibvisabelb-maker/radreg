export const FACILITY_STATUSES = ["planned", "in_operation", "suspended", "closed"] as const;
export type FacilityStatus = (typeof FACILITY_STATUSES)[number];

export const PRACTICES = [
  "Industrial radiography",
  "Industrial gauging",
  "Well logging",
  "Radiotherapy",
  "Nuclear medicine",
  "Diagnostic radiology",
  "Dental radiology",
  "Research and education",
  "Irradiator",
  "Veterinary",
  "Import / distribution",
  "Waste management",
] as const;

export const INSPECTION_TYPES = ["routine", "pre_licensing", "reactive", "follow_up"] as const;
export const INSPECTION_STATUSES = ["planned", "in_progress", "completed", "cancelled"] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export const FINDING_SEVERITIES = ["observation", "minor", "major", "critical"] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
export const FINDING_STATUSES = ["open", "closed"] as const;

export const ENFORCEMENT_TYPES = [
  "warning",
  "notice_of_violation",
  "directive",
  "fine",
  "suspension_order",
  "revocation",
] as const;
export const ENFORCEMENT_STATUSES = ["open", "complied", "escalated", "closed"] as const;

/** Inspection frequency in months by highest source category on site (a sensible starting point, configurable later). */
export function inspectionIntervalMonths(highestCategory: number | null): number {
  if (highestCategory == null) return 60;
  if (highestCategory <= 1) return 12;
  if (highestCategory === 2) return 24;
  if (highestCategory === 3) return 36;
  return 60;
}

/** A finding is overdue when still open after its due date. */
export function isOverdue(status: string, dueDate: string | null, today: string): boolean {
  return status === "open" && !!dueDate && dueDate < today;
}
