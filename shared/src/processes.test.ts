import { describe, expect, it } from "vitest";
import { currentStep, isLookupList, isSecurityEvent, missingDocuments, stepProgress, submitBlocker, unverifiedDocuments, type StepInput } from "./processes";

const required = [
  { key: "training_course", label: "Training course", required: true },
  { key: "medical_fitness", label: "Medical fitness", required: true },
  { key: "cv", label: "CV", required: false },
];

const base: StepInput = {
  status: "draft",
  hasPractice: true,
  needsItems: true,
  itemCount: 1,
  missingDocs: 0,
  unverifiedDocs: 0,
  hasTerms: true,
  hasVerifier: true,
  hasDecider: true,
  generatedCount: 0,
};

describe("required documents", () => {
  it("lists required documents not uploaded, ignoring optional ones and rejected uploads", () => {
    const docs = [
      { requirement_key: "training_course", review_status: "pending" as const },
      { requirement_key: "medical_fitness", review_status: "rejected" as const },
    ];
    expect(missingDocuments(required, docs).map((d) => d.key)).toEqual(["medical_fitness"]);
  });
  it("counts a document as verified only after review", () => {
    const docs = [
      { requirement_key: "training_course", review_status: "verified" as const },
      { requirement_key: "medical_fitness", review_status: "pending" as const },
    ];
    expect(unverifiedDocuments(required, docs).map((d) => d.key)).toEqual(["medical_fitness"]);
  });
});

describe("seven-step workflow", () => {
  it("blocks submission until practice, items, documents and assignments are complete", () => {
    expect(submitBlocker({ ...base, hasPractice: false })).toMatch(/practice/);
    expect(submitBlocker({ ...base, itemCount: 0 })).toMatch(/at least one item/);
    expect(submitBlocker({ ...base, itemCount: 0, needsItems: false })).toBeNull();
    expect(submitBlocker({ ...base, missingDocs: 1 }, ["Medical fitness"])).toMatch(/Medical fitness/);
    expect(submitBlocker({ ...base, hasDecider: false })).toMatch(/deciding officer/);
    expect(submitBlocker(base)).toBeNull();
  });
  it("moves through the steps as the application progresses", () => {
    expect(currentStep({ ...base, hasPractice: false })).toBe("application_details");
    expect(currentStep({ ...base, hasTerms: false })).toBe("authorization_terms");
    expect(currentStep({ ...base, hasVerifier: false })).toBe("workflow_assignment");
    expect(currentStep({ ...base, status: "submitted" })).toBe("verification");
    expect(currentStep({ ...base, status: "under_review", unverifiedDocs: 1 })).toBe("verification");
    expect(currentStep({ ...base, status: "under_review" })).toBe("decision");
    expect(currentStep({ ...base, status: "approved" })).toBe("generate_document");
    expect(currentStep({ ...base, status: "approved", generatedCount: 1 })).toBe("authorization_certificate");
    expect(stepProgress({ ...base, status: "approved", generatedCount: 1 }).authorization_certificate).toBe(true);
  });
  it("a rejected application gets a letter but no certificate", () => {
    const p = stepProgress({ ...base, status: "rejected", generatedCount: 1 });
    expect(p.generate_document).toBe(true);
    expect(p.authorization_certificate).toBe(false);
  });
});

describe("reference data", () => {
  it("knows its lists and security event types", () => {
    expect(isLookupList("practices")).toBe(true);
    expect(isLookupList("users")).toBe(false);
    expect(isSecurityEvent("sabotage")).toBe(true);
    expect(isSecurityEvent("overexposure")).toBe(false);
  });
});
