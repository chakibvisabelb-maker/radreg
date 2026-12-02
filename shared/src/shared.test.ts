import { describe, expect, it } from "vitest";
import {
  assessSource,
  availableActions,
  can,
  categoryFromRatio,
  checkTransition,
  decayedActivity,
  effectiveStatus,
  inspectionIntervalMonths,
  isOverdue,
} from "./index";

describe("permissions", () => {
  it("gives viewers no write rights", () => {
    expect(can("viewer", "facility:write")).toBe(false);
    expect(can("viewer", "audit:read")).toBe(false);
  });
  it("separates inspection and licensing duties", () => {
    expect(can("inspector", "authorization:decide")).toBe(false);
    expect(can("licensing_officer", "inspection:write")).toBe(false);
    expect(can("licensing_officer", "authorization:decide")).toBe(true);
  });
  it("lets only admins manage users and read the audit log", () => {
    expect(can("admin", "user:manage")).toBe(true);
    expect(can("registry_officer", "user:manage")).toBe(false);
    expect(can("admin", "audit:read")).toBe(true);
  });
  it("denies a missing role", () => expect(can(null, "facility:write")).toBe(false));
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
    expect(availableActions("suspended").sort()).toEqual(["reinstate", "revoke"]);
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
  it("flags open findings past their due date", () => {
    expect(isOverdue("open", "2026-01-01", "2026-02-01")).toBe(true);
    expect(isOverdue("closed", "2026-01-01", "2026-02-01")).toBe(false);
    expect(isOverdue("open", null, "2026-02-01")).toBe(false);
  });
});
