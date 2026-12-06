// Regulatory process catalogue rules shared by the API and the UI: workflow steps, required documents,
// follow-up actions, notifications, qualifications and reference lists.

export const REQUEST_GROUPS = ["authorization", "registration", "service"] as const;
export type RequestGroup = (typeof REQUEST_GROUPS)[number];
export const REQUEST_GROUP_LABELS: Record<RequestGroup, string> = {
  authorization: "Authorizations",
  registration: "Registrations",
  service: "Services",
};

/** Items an application can cover. Workers are separate records; the rest are register items by kind. */
export const REQUEST_ITEMS = ["sealed", "unsealed", "generator", "equipment", "instrument", "vehicle", "worker"] as const;
export type RequestItem = (typeof REQUEST_ITEMS)[number];

export interface RequiredDocument {
  key: string;
  label: string;
  required: boolean;
}

export interface RequestTypeDef {
  key: string;
  grp: RequestGroup;
  name: string;
  prefix: string;
  items: string[];
  validity_months: number | null;
  required_documents: RequiredDocument[];
  default_terms: string | null;
  follow_up: "import" | "export" | "transfer" | null;
  active: boolean;
}

// ---------- Workflow steps ----------
export const WORKFLOW_STEPS = [
  "application_details",
  "authorization_terms",
  "workflow_assignment",
  "verification",
  "decision",
  "generate_document",
  "authorization_certificate",
] as const;
export type WorkflowStep = (typeof WORKFLOW_STEPS)[number];
export const WORKFLOW_STEP_LABELS: Record<WorkflowStep, string> = {
  application_details: "Application details",
  authorization_terms: "Authorization terms",
  workflow_assignment: "Workflow assignment",
  verification: "Verification",
  decision: "Decision",
  generate_document: "Generate document",
  authorization_certificate: "Authorization certificate",
};

export interface UploadedRequirement {
  requirement_key: string | null;
  review_status: "pending" | "verified" | "rejected";
}

/** Required documents not yet uploaded (a rejected upload counts as missing). */
export function missingDocuments(required: RequiredDocument[], docs: UploadedRequirement[]): RequiredDocument[] {
  return required.filter((r) => r.required && !docs.some((d) => d.requirement_key === r.key && d.review_status !== "rejected"));
}

/** Required documents that are uploaded but not yet verified by the reviewer. */
export function unverifiedDocuments(required: RequiredDocument[], docs: UploadedRequirement[]): RequiredDocument[] {
  return required.filter((r) => r.required && !docs.some((d) => d.requirement_key === r.key && d.review_status === "verified"));
}

export interface StepInput {
  status: string;
  hasPractice: boolean;
  needsItems: boolean;
  itemCount: number;
  missingDocs: number;
  unverifiedDocs: number;
  hasTerms: boolean;
  hasVerifier: boolean;
  hasDecider: boolean;
  generatedCount: number;
}

const DECIDED = ["approved", "rejected", "suspended", "revoked", "superseded"];

/** Which of the seven steps are complete; the current step is the first one that is not. */
export function stepProgress(i: StepInput): Record<WorkflowStep, boolean> {
  const submitted = i.status !== "draft";
  return {
    application_details: submitted || (i.hasPractice && (!i.needsItems || i.itemCount > 0) && i.missingDocs === 0),
    authorization_terms: submitted || i.hasTerms,
    workflow_assignment: submitted || (i.hasVerifier && i.hasDecider),
    verification: DECIDED.includes(i.status) || (i.status === "under_review" && i.unverifiedDocs === 0),
    decision: DECIDED.includes(i.status),
    generate_document: i.generatedCount > 0,
    authorization_certificate: ["approved", "superseded"].includes(i.status) && i.generatedCount > 0,
  };
}

export function currentStep(i: StepInput): WorkflowStep {
  if (i.status === "withdrawn") return "application_details";
  const p = stepProgress(i);
  return WORKFLOW_STEPS.find((s) => !p[s]) ?? "authorization_certificate";
}

/** Why an application cannot be submitted yet, or null when it can. */
export function submitBlocker(i: Pick<StepInput, "hasPractice" | "needsItems" | "itemCount" | "missingDocs" | "hasVerifier" | "hasDecider">, missingLabels: string[] = []): string | null {
  if (!i.hasPractice) return "Select the practice in the application details.";
  if (i.needsItems && i.itemCount === 0) return "Select at least one item (source, generator, equipment, vehicle or worker) covered by this application.";
  if (i.missingDocs > 0) return `Upload the required documents first: ${missingLabels.join(", ")}.`;
  if (!i.hasVerifier || !i.hasDecider) return "Assign a verifying officer and a deciding officer in the workflow assignment step.";
  return null;
}

// ---------- Follow-up actions ----------
export const FOLLOW_UP_KINDS = ["import", "export", "permanent_transfer", "temporary_transfer"] as const;
export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];
export const FOLLOW_UP_LABELS: Record<FollowUpKind, string> = {
  import: "Import authorization follow up action",
  export: "Export authorization follow up action",
  permanent_transfer: "Permanent transfer authorization follow up action",
  temporary_transfer: "Temporary transfer authorization follow up action",
};
/** Which request type a follow-up belongs to. */
export const FOLLOW_UP_REQUEST: Record<FollowUpKind, string> = {
  import: "import",
  export: "export",
  permanent_transfer: "transfer",
  temporary_transfer: "transfer",
};

// ---------- Notifications ----------
export const NOTIFICATION_CATEGORIES = ["amendment", "update", "renewal", "validation", "withdrawal"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export const NOTIFICATION_LABELS: Record<NotificationCategory, string> = {
  amendment: "Amendment notifications",
  update: "Notifications and updates",
  renewal: "Renewal requests",
  validation: "Data approval/validation requests",
  withdrawal: "Withdrawal notifications",
};
export const NOTIFICATION_DURATIONS = ["all", "today", "7d", "30d", "older"] as const;
export type NotificationDuration = (typeof NOTIFICATION_DURATIONS)[number];
export const NOTIFICATION_DURATION_LABELS: Record<NotificationDuration, string> = {
  all: "All",
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  older: "Older than 30 days",
};

// ---------- Worker qualifications (inventory toolkit) ----------
export const QUALIFICATION_KINDS = ["academic_degree", "training_course", "professional_degree", "medical_fitness"] as const;
export type QualificationKind = (typeof QUALIFICATION_KINDS)[number];
export const QUALIFICATION_LABELS: Record<QualificationKind, string> = {
  academic_degree: "Academic degree",
  training_course: "Attended course",
  professional_degree: "Professional degree",
  medical_fitness: "Medical fitness certificate",
};

// ---------- Events ----------
/** Event types handled as nuclear security events (as opposed to radiation safety events). */
export const SECURITY_EVENT_TYPES: readonly string[] = [
  "lost_source",
  "stolen_source",
  "found_source",
  "unauthorized_possession",
  "security_breach",
  "sabotage",
  "unauthorized_access",
];
export const isSecurityEvent = (type: string) => SECURITY_EVENT_TYPES.includes(type);

// ---------- Reference lists (Regulatory System Settings) ----------
export interface LookupListDef {
  key: string;
  label: string;
  section: string;
}
export const LOOKUP_SECTIONS = [
  "Regulatory systems and documents",
  "Infrastructure information",
  "Regulatory processes",
  "Events",
  "Sources and associated equipments",
  "Manufacturers and models",
] as const;
export const LOOKUP_LISTS: LookupListDef[] = [
  { key: "regulatory_reference_statuses", label: "Regulatory reference statuses", section: "Regulatory systems and documents" },
  { key: "regulatory_reference_types", label: "Regulatory reference types", section: "Regulatory systems and documents" },
  { key: "authorities_and_organizations", label: "Authorities and organizations", section: "Infrastructure information" },
  { key: "dosimetry_services", label: "Approved dosimetry services", section: "Infrastructure information" },
  { key: "districts", label: "Districts", section: "Infrastructure information" },
  { key: "partner_agencies", label: "Partner agencies", section: "Infrastructure information" },
  { key: "practice_categories", label: "Practice categories", section: "Infrastructure information" },
  { key: "practices", label: "Practices", section: "Infrastructure information" },
  { key: "regions", label: "Regions", section: "Infrastructure information" },
  { key: "vehicle_models", label: "Vehicle models", section: "Infrastructure information" },
  { key: "vehicle_statuses", label: "Vehicle statuses", section: "Infrastructure information" },
  { key: "vehicle_types", label: "Vehicle types", section: "Infrastructure information" },
  { key: "officers_and_experts", label: "Officers and experts", section: "Infrastructure information" },
  { key: "action_types", label: "Action types", section: "Regulatory processes" },
  { key: "inspection_categories", label: "Inspection categories", section: "Regulatory processes" },
  { key: "inspection_scope", label: "Inspection scope", section: "Regulatory processes" },
  { key: "inspection_types", label: "Inspection types", section: "Regulatory processes" },
  { key: "non_compliance_categories", label: "Non-compliance categories", section: "Regulatory processes" },
  { key: "non_compliance_major_categories", label: "Non-compliance major categories", section: "Regulatory processes" },
  { key: "non_compliances", label: "Non-compliances", section: "Regulatory processes" },
  { key: "transfer_types", label: "Transfer types", section: "Regulatory processes" },
  { key: "transport_modes", label: "Transport modes", section: "Regulatory processes" },
  { key: "transporters", label: "Transporters (carriers)", section: "Regulatory processes" },
  { key: "deterministic_effects", label: "Deterministic effects", section: "Events" },
  { key: "dose_extremity_organs", label: "Dose extremity organ list", section: "Events" },
  { key: "emergency_response_levels", label: "Emergency response levels", section: "Events" },
  { key: "associated_equipment_types", label: "Associated equipment types", section: "Sources and associated equipments" },
  { key: "contaminated_material_types", label: "Contaminated other material types", section: "Sources and associated equipments" },
  { key: "dosimeter_types", label: "Dosimeter types", section: "Sources and associated equipments" },
  { key: "package_categories", label: "Package categories", section: "Sources and associated equipments" },
  { key: "package_types", label: "Package types", section: "Sources and associated equipments" },
  { key: "physical_barriers", label: "Physical barriers", section: "Sources and associated equipments" },
  { key: "physical_forms", label: "Physical forms", section: "Sources and associated equipments" },
  { key: "containment_areas", label: "Radiation containment area", section: "Sources and associated equipments" },
  { key: "radiation_generator_types", label: "Radiation generator types", section: "Sources and associated equipments" },
  { key: "radmeter_types", label: "RadMeter types", section: "Sources and associated equipments" },
  { key: "security_groups", label: "Security groups", section: "Sources and associated equipments" },
  { key: "wave_forms", label: "Wave forms", section: "Sources and associated equipments" },
  { key: "manufacturers", label: "Manufacturers", section: "Manufacturers and models" },
  { key: "associated_equipment_models", label: "Associated equipment models", section: "Manufacturers and models" },
  { key: "radiation_generator_models", label: "Radiation generator models", section: "Manufacturers and models" },
  { key: "radmeter_models", label: "RadMeter models", section: "Manufacturers and models" },
  { key: "sealed_source_models", label: "Sealed source models", section: "Manufacturers and models" },
];
export const isLookupList = (key: string) => LOOKUP_LISTS.some((l) => l.key === key);

/** Type lookup list for each register item kind (used for the "type" field of devices). */
export const DEVICE_TYPE_LIST: Partial<Record<string, string>> = {
  equipment: "associated_equipment_types",
  generator: "radiation_generator_types",
  instrument: "radmeter_types",
  vehicle: "vehicle_types",
};
