// Authorization (licence) lifecycle. Every status change goes through `checkTransition`,
// so the API and UI agree on what is allowed and why something is refused.

export const AUTH_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "approved",
  "rejected",
  "withdrawn",
  "suspended",
  "revoked",
  "superseded",
] as const;
export type AuthStatus = (typeof AUTH_STATUSES)[number];

/** Built-in process types. The full catalogue (with services) lives in the request_types table. */
export const AUTH_TYPES = ["registration", "use_licence", "import", "export", "transfer", "disposal"] as const;
export type AuthType = string;

export const AUTH_TYPE_LABELS: Record<string, string> = {
  registration: "Registration",
  use_licence: "Institutional authorization",
  import: "Authorization of import",
  export: "Authorization of export",
  transfer: "Authorization of transfer",
  transport: "Authorization of transport",
  vehicle: "Authorization of vehicle",
  worker: "Authorization of worker",
  disposal: "Authorization of disposal",
  service_calibration: "Service - Calibration",
  service_consultancy: "Service - Consultancy",
  service_import_export: "Service - Import Export",
  service_maintenance_qc: "Service - Maintenance and Quality Control",
  service_dose_monitoring: "Service - Personal Dose Monitoring",
  service_waste_management: "Service - Radioactive Waste Management",
  service_worker_training: "Service - Worker Training in Radiation",
};

/** Renewal and amendment are new applications linked to the licence they replace. */
export const REQUEST_KINDS = ["new", "renewal", "amendment"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_KIND_LABELS: Record<RequestKind, string> = {
  new: "New application",
  renewal: "Renewal",
  amendment: "Amendment",
};

/** A licence can be renewed or amended while it is approved; renewal is also allowed after expiry. */
export function canDerive(kind: "renewal" | "amendment", status: AuthStatus, hasOpenChild: boolean): { ok: true } | { ok: false; reason: string } {
  if (hasOpenChild) return { ok: false, reason: "A renewal or amendment for this licence is already in progress." };
  if (status !== "approved") return { ok: false, reason: `Only an approved licence can be ${kind === "renewal" ? "renewed" : "amended"}.` };
  return { ok: true };
}

export type AuthAction =
  | "submit"
  | "start_review"
  | "return_to_applicant"
  | "approve"
  | "reject"
  | "withdraw"
  | "suspend"
  | "reinstate"
  | "revoke";

export const ACTION_LABELS: Record<AuthAction, string> = {
  submit: "Submit application",
  start_review: "Start review",
  return_to_applicant: "Return for more information",
  approve: "Approve",
  reject: "Reject",
  withdraw: "Withdraw",
  suspend: "Suspend",
  reinstate: "Reinstate",
  revoke: "Cancel licence",
};

interface TransitionRule {
  from: AuthStatus[];
  to: AuthStatus;
  /** Decisions need authorization:decide and the four-eyes check. */
  decision: boolean;
  commentRequired: boolean;
}

export const TRANSITIONS: Record<AuthAction, TransitionRule> = {
  submit: { from: ["draft"], to: "submitted", decision: false, commentRequired: false },
  start_review: { from: ["submitted"], to: "under_review", decision: false, commentRequired: false },
  return_to_applicant: { from: ["submitted", "under_review"], to: "draft", decision: false, commentRequired: true },
  approve: { from: ["under_review"], to: "approved", decision: true, commentRequired: false },
  reject: { from: ["under_review"], to: "rejected", decision: true, commentRequired: true },
  withdraw: { from: ["draft", "submitted", "under_review", "approved", "suspended"], to: "withdrawn", decision: false, commentRequired: false },
  suspend: { from: ["approved"], to: "suspended", decision: true, commentRequired: true },
  reinstate: { from: ["suspended"], to: "approved", decision: true, commentRequired: true },
  revoke: { from: ["approved", "suspended"], to: "revoked", decision: true, commentRequired: true },
};

export interface TransitionContext {
  status: AuthStatus;
  createdBy: string | null;
  actorId: string;
  canWrite: boolean;
  canDecide: boolean;
  validFrom?: string | null;
  validUntil?: string | null;
  comment?: string | null;
}

export type TransitionResult = { ok: true; to: AuthStatus } | { ok: false; reason: string };

export function checkTransition(action: AuthAction, ctx: TransitionContext): TransitionResult {
  const rule = TRANSITIONS[action];
  if (!rule) return { ok: false, reason: `Unknown action "${action}".` };
  if (!ctx.canWrite) return { ok: false, reason: "Your role cannot change authorizations." };
  if (!rule.from.includes(ctx.status)) {
    return { ok: false, reason: `Cannot ${ACTION_LABELS[action].toLowerCase()} an authorization that is ${ctx.status.replace("_", " ")}.` };
  }
  const decision = rule.decision || (action === "withdraw" && (ctx.status === "approved" || ctx.status === "suspended"));
  const commentRequired = rule.commentRequired || decision && action === "withdraw";
  if (decision) {
    if (!ctx.canDecide) return { ok: false, reason: "Your role cannot take regulatory decisions." };
    // Four-eyes principle: the person who prepared an application may not decide on it.
    if (ctx.createdBy && ctx.createdBy === ctx.actorId) {
      return { ok: false, reason: "The officer who prepared this application cannot also decide on it (four-eyes rule)." };
    }
  }
  if (commentRequired && !ctx.comment?.trim()) {
    return { ok: false, reason: "A comment explaining the reason is required for this action." };
  }
  if (action === "approve") {
    if (!ctx.validFrom || !ctx.validUntil) return { ok: false, reason: "Set the validity period (from and until) before approving." };
    if (ctx.validUntil <= ctx.validFrom) return { ok: false, reason: "The validity end date must be after the start date." };
  }
  return { ok: true, to: rule.to };
}

/** Actions to offer in the UI for a given status (permission checks happen separately). */
export function availableActions(status: AuthStatus): AuthAction[] {
  return (Object.keys(TRANSITIONS) as AuthAction[]).filter((a) => TRANSITIONS[a].from.includes(status));
}

/** Approved authorizations past their end date are shown as expired; nothing is stored. */
export function effectiveStatus(status: AuthStatus, validUntil: string | null, today: string): AuthStatus | "expired" {
  if (status === "approved" && validUntil && validUntil < today) return "expired";
  return status;
}

export function isEditable(status: AuthStatus): boolean {
  return status === "draft";
}

/**
 * Whether a licence is valid on a given day. A licence replaced by an approved renewal or amendment
 * stays valid until its replacement takes effect, so an early renewal never leaves a gap.
 */
export function isValidOn(
  a: { status: string; validFrom: string | null; validUntil: string | null; replacementStarts?: string | null },
  today: string,
): boolean {
  const inPeriod = (!a.validFrom || a.validFrom <= today) && (!a.validUntil || a.validUntil >= today);
  if (a.status === "approved") return inPeriod;
  if (a.status === "superseded") return inPeriod && !!a.replacementStarts && a.replacementStarts > today;
  return false;
}
