import { describe, expect, it } from "vitest";
import {
  assessSource,
  availableActions,
  can,
  categoryFromRatio,
  checkTransition,
  decayedActivity,
  effectiveStatus,
  canDerive,
  isValidOn,
  aboveInvestigation,
  doseLevel,
  periodInvestigationLevel,
  effectiveCategory,
  fiveYearTotal,
  inspectionIntervalMonths,
  isOverdue,
  isRadioactive,
  riskIntervalMonths,
  securityLevel,
} from "./index";

describe("permissions", () => {
  it("grants only the permissions a role holds", () => {
    expect(can(["facility:write"], "facility:write")).toBe(true);
    expect(can(["facility:write"], "authorization:decide")).toBe(false);
  });
  it("denies a missing or empty permission list", () => {
    expect(can(null, "facility:write")).toBe(false);
    expect(can(undefined, "facility:write")).toBe(false);
    expect(can([], "audit:read")).toBe(false);
  });
});

describe("licence lifecycle", () => {
  const base = { createdBy: "alice", actorId: "bob", canWrite: true, canDecide: true };
  it("renews or amends only an approved licence with nothing already in progress", () => {
    expect(canDerive("renewal", "approved", false).ok).toBe(true);
    expect(canDerive("amendment", "approved", true).ok).toBe(false);
    expect(canDerive("renewal", "draft", false).ok).toBe(false);
    expect(canDerive("renewal", "superseded", false).ok).toBe(false);
  });
  it("treats withdrawing an issued licence as a decision that needs a reason", () => {
    expect(checkTransition("withdraw", { ...base, status: "approved" }).ok).toBe(false);
    expect(checkTransition("withdraw", { ...base, status: "approved", canDecide: false, comment: "Holder request" }).ok).toBe(false);
    expect(checkTransition("withdraw", { ...base, status: "approved", comment: "Holder request" })).toEqual({ ok: true, to: "withdrawn" });
    expect(checkTransition("withdraw", { ...base, status: "draft", canDecide: false })).toEqual({ ok: true, to: "withdrawn" });
  });
});

describe("licence validity", () => {
  const t = "2026-12-03";
  it("is valid only inside its period while approved", () => {
    expect(isValidOn({ status: "approved", validFrom: "2026-01-01", validUntil: "2027-01-01" }, t)).toBe(true);
    expect(isValidOn({ status: "approved", validFrom: "2026-01-01", validUntil: "2026-12-02" }, t)).toBe(false);
    expect(isValidOn({ status: "suspended", validFrom: "2026-01-01", validUntil: "2027-01-01" }, t)).toBe(false);
  });
  it("keeps a superseded licence valid until its replacement starts", () => {
    expect(isValidOn({ status: "superseded", validFrom: "2026-01-01", validUntil: "2027-01-01", replacementStarts: "2027-01-01" }, t)).toBe(true);
    expect(isValidOn({ status: "superseded", validFrom: "2026-01-01", validUntil: "2027-01-01", replacementStarts: "2026-11-01" }, t)).toBe(false);
  });
});

describe("devices and security", () => {
  it("lets a justified manual category replace the computed one", () => {
    expect(effectiveCategory(4, null)).toBe(4);
    expect(effectiveCategory(4, 2)).toBe(2);
    expect(effectiveCategory(null, 3)).toBe(3);
  });
  it("assigns security levels by category", () => {
    expect(securityLevel(1)).toBe("A");
    expect(securityLevel(2)).toBe("B");
    expect(securityLevel(3)).toBe("C");
    expect(securityLevel(5)).toBe("prudent");
    expect(securityLevel(null)).toBeNull();
  });
  it("only sealed and unsealed sources are radioactive", () => {
    expect(isRadioactive("sealed")).toBe(true);
    expect(isRadioactive("vehicle")).toBe(false);
    expect(isRadioactive("generator")).toBe(false);
  });
});

describe("occupational doses", () => {
  it("pro-rates the investigation level to the monitoring period", () => {
    expect(periodInvestigationLevel("2026-01-01", "2026-12-31")).toBeCloseTo(6, 5);
    expect(periodInvestigationLevel("2026-01-01", "2026-03-31")).toBeCloseTo(6 * 90 / 365, 5);
    expect(aboveInvestigation(1.6, "2026-01-01", "2026-03-31")).toBe(true);
    expect(aboveInvestigation(1.4, "2026-01-01", "2026-03-31")).toBe(false);
  });
  it("grades annual doses against the investigation level and limits", () => {
    expect(doseLevel({ effective: 2, skin: 0, lens: 0 })).toBe("normal");
    expect(doseLevel({ effective: 7, skin: 0, lens: 0 })).toBe("investigation");
    expect(doseLevel({ effective: 25, skin: 0, lens: 0 })).toBe("above_average_limit");
    expect(doseLevel({ effective: 3, skin: 0, lens: 21 })).toBe("above_average_limit");
    expect(doseLevel({ effective: 51, skin: 0, lens: 0 })).toBe("above_annual_limit");
    expect(doseLevel({ effective: 1, skin: 600, lens: 0 })).toBe("above_annual_limit");
  });
  it("sums the five years ending in the given year", () => {
    expect(fiveYearTotal({ 2020: 50, 2021: 10, 2025: 5, 2026: 1 }, 2026)).toBe(6);
  });
});

describe("authorization workflow", () => {
  const base = { createdBy: "alice", actorId: "bob", canWrite: true, canDecide: true };

  it("follows draft → submitted → under review → approved", () => {
    expect(checkTransition("submit", { ...base, status: "draft" })).toEqual({ ok: true, to: "submitted" });
    expect(checkTransition("start_review", { ...base, status: "submitted" })).toEqual({ ok: true, to: "under_review" });
    expect(
      checkTransition("approve", { ...base, status: "under_review", validFrom: "2026-01-01", validUntil: "2031-01-01" }),
    ).toEqual({ ok: true, to: "approved" });
  });

  it("refuses approval by the officer who prepared it (four-eyes)", () => {
    const r = checkTransition("approve", { ...base, actorId: "alice", status: "under_review", validFrom: "2026-01-01", validUntil: "2031-01-01" });
    expect(r.ok).toBe(false);
  });

  it("requires a validity period that ends after it starts", () => {
    expect(checkTransition("approve", { ...base, status: "under_review" }).ok).toBe(false);
    expect(checkTransition("approve", { ...base, status: "under_review", validFrom: "2026-01-01", validUntil: "2025-01-01" }).ok).toBe(false);
  });

  it("requires a reason to reject, suspend or revoke", () => {
    expect(checkTransition("reject", { ...base, status: "under_review" }).ok).toBe(false);
    expect(checkTransition("reject", { ...base, status: "under_review", comment: "Shielding inadequate" })).toEqual({ ok: true, to: "rejected" });
    expect(checkTransition("revoke", { ...base, status: "approved", comment: " " }).ok).toBe(false);
  });

  it("refuses decisions without decision rights and transitions from the wrong state", () => {
    expect(checkTransition("suspend", { ...base, canDecide: false, status: "approved", comment: "x" }).ok).toBe(false);
    expect(checkTransition("submit", { ...base, status: "approved" }).ok).toBe(false);
    expect(checkTransition("submit", { ...base, canWrite: false, status: "draft" }).ok).toBe(false);
  });

  it("offers only the actions valid for a state", () => {
    expect(availableActions("draft").sort()).toEqual(["submit", "withdraw"]);
    expect(availableActions("rejected")).toEqual([]);
    expect(availableActions("suspended").sort()).toEqual(["reinstate", "revoke", "withdraw"]);
  });

  it("shows approved authorizations past their end date as expired", () => {
    expect(effectiveStatus("approved", "2026-01-01", "2026-06-01")).toBe("expired");
    expect(effectiveStatus("approved", "2027-01-01", "2026-06-01")).toBe("approved");
    expect(effectiveStatus("revoked", "2026-01-01", "2026-06-01")).toBe("revoked");
  });
});

describe("source physics", () => {
  it("halves activity after one half-life", () => {
    expect(decayedActivity(100, 10, "2026-01-01", "2026-01-11")).toBeCloseTo(50, 6);
  });
  it("does not grow activity for a future reference date", () => {
    expect(decayedActivity(100, 10, "2026-02-01", "2026-01-01")).toBe(100);
  });
  it("maps A/D ratios to categories at the band edges", () => {
    expect(categoryFromRatio(1000)).toBe(1);
    expect(categoryFromRatio(999.9)).toBe(2);
    expect(categoryFromRatio(10)).toBe(2);
    expect(categoryFromRatio(1)).toBe(3);
    expect(categoryFromRatio(0.01)).toBe(4);
    expect(categoryFromRatio(0.0099)).toBe(5);
  });
  it("categorizes typical sources", () => {
    // Teletherapy Co-60, ~100 TBq → category 1
    expect(assessSource("Co-60", 100, "2026-01-01", "2026-01-01")?.category).toBe(1);
    // Industrial radiography Ir-192, 3.7 TBq → category 2
    expect(assessSource("Ir-192", 3.7, "2026-01-01", "2026-01-01")?.category).toBe(2);
    // Fixed level gauge Cs-137, 7.4 GBq → category 4
    expect(assessSource("Cs-137", 0.0074, "2026-01-01", "2026-01-01")?.category).toBe(4);
  });
  it("returns null for unknown nuclides or missing data instead of guessing", () => {
    expect(assessSource("Xx-999", 1, "2026-01-01", "2026-01-01")).toBeNull();
    expect(assessSource("Co-60", null, "2026-01-01", "2026-01-01")).toBeNull();
    expect(assessSource("Co-60", 1, null, "2026-01-01")).toBeNull();
  });
});

describe("inspections", () => {
  it("inspects higher-risk facilities more often", () => {
    expect(inspectionIntervalMonths(1)).toBeLessThan(inspectionIntervalMonths(3));
    expect(inspectionIntervalMonths(null)).toBe(60);
  });
  it("shortens the interval for high-risk practices even with low-category sources", () => {
    expect(riskIntervalMonths(4, "Industrial radiography")).toBe(24);
    expect(riskIntervalMonths(1, "Industrial radiography")).toBe(12);
    expect(riskIntervalMonths(5, "Dental radiology")).toBe(60);
  });
  it("flags open findings past their due date", () => {
    expect(isOverdue("open", "2026-01-01", "2026-02-01")).toBe(true);
    expect(isOverdue("closed", "2026-01-01", "2026-02-01")).toBe(false);
    expect(isOverdue("open", null, "2026-02-01")).toBe(false);
  });
});
