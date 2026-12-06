// External-system connectors. Each one has a single function per operation, so a real government
// API (over GOVNET / GDX) can replace the simulated body without touching routes or UI.
// Until real access exists every connector runs in "simulated" mode: responses are generated
// locally, clearly marked `simulated: true`, and every call is written to integration_log.
import { createHash } from "node:crypto";
import type { Request } from "express";
import type { Db } from "./db";

export const SYSTEMS = {
  cr: { name: "Commercial Registry (MOCI)", direction: "two-way", protocol: "CR lookup", purpose: "Verify facility (company) data automatically" },
  customs: { name: "Customs", direction: "two-way", protocol: "GDX / REST", purpose: "Import and export declarations for sources and devices" },
  moi: { name: "Ministry of Interior", direction: "two-way", protocol: "GDX / REST", purpose: "Security, loss and theft of sources" },
  moj: { name: "Ministry of Justice", direction: "two-way", protocol: "GDX / REST", purpose: "Legal proceedings from enforcement" },
  ndr: { name: "National Dose Registry (NDR)", direction: "two-way", protocol: "Bidirectional dose exchange", purpose: "Send and receive occupational dose records" },
  itdb: { name: "IAEA ITDB", direction: "receive only (optional)", protocol: "Receive only", purpose: "Receive incident and trafficking information; nothing is sent" },
  nas: { name: "Tawtheeq / NAS", direction: "sign-in", protocol: "OIDC", purpose: "National ID single sign-on" },
  ldap: { name: "Active Directory / LDAP", direction: "sign-in", protocol: "SSO / LDAP", purpose: "Central identity and user management" },
} as const;
export type SystemKey = keyof typeof SYSTEMS;

interface CallContext {
  db: Db;
  req: Request;
  entityType?: string;
  entityId?: string;
}

async function record(ctx: CallContext, system: SystemKey, direction: "outbound" | "inbound", operation: string, request: unknown, response: unknown, ok: boolean) {
  await ctx.db.query(
    `insert into integration_log (system, direction, operation, entity_type, entity_id, request, response, ok, simulated, user_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,true,$9)`,
    [system, direction, operation, ctx.entityType ?? null, ctx.entityId ?? null, JSON.stringify(request ?? null), JSON.stringify(response ?? null), ok, ctx.req.user?.id ?? null],
  );
}

/** Deterministic pseudo-random numbers from a string, so simulated answers stay stable. */
function seeded(input: string) {
  const hash = createHash("sha256").update(input).digest();
  return (i: number) => hash[i % hash.length];
}

// ---- Commercial Registry ----
export async function crLookup(ctx: CallContext, crNumber: string) {
  const request = { cr_number: crNumber };
  // Simulation rule: numbers starting with 0 are "not found"; others return a stable company record.
  if (!/^\d{4,12}$/.test(crNumber) || crNumber.startsWith("0")) {
    const response = { found: false };
    await record(ctx, "cr", "outbound", "lookup", request, response, false);
    return { ...response, simulated: true };
  }
  const r = seeded(crNumber);
  const statuses = ["active", "active", "active", "suspended"];
  const response = {
    found: true,
    cr_number: crNumber,
    legal_name: `Registered Company ${crNumber}`,
    status: statuses[r(1) % statuses.length],
    expiry_date: `${2027 + (r(2) % 3)}-0${1 + (r(3) % 9)}-15`,
    activities: ["Industrial services", "Medical services", "Trading"][r(4) % 3],
  };
  await record(ctx, "cr", "outbound", "lookup", request, response, true);
  return { ...response, simulated: true };
}

// ---- Customs ----
export async function customsCheck(ctx: CallContext, declarationNo: string) {
  const request = { declaration_no: declarationNo };
  if (!/^[A-Z0-9-]{5,30}$/i.test(declarationNo)) {
    const response = { found: false };
    await record(ctx, "customs", "outbound", "declaration_check", request, response, false);
    return { ...response, simulated: true };
  }
  const r = seeded(declarationNo);
  const response = {
    found: true,
    declaration_no: declarationNo.toUpperCase(),
    direction: r(1) % 4 === 0 ? "export" : "import",
    port: ["Hamad Port", "Hamad International Airport", "Abu Samra land border"][r(2) % 3],
    hs_code: "2844.40",
    cleared: r(3) % 5 !== 0,
  };
  await record(ctx, "customs", "outbound", "declaration_check", request, response, true);
  return { ...response, simulated: true };
}

// ---- Ministry of Interior: loss / theft notification ----
export async function moiNotifyLossTheft(ctx: CallContext, payload: { source_ref: string; status: string; nuclide: string | null; facility: string | null; date: string; note: string | null }) {
  const response = { accepted: true, case_reference: `MOI-${payload.date.replace(/-/g, "")}-${seeded(payload.source_ref)(0)}` };
  await record(ctx, "moi", "outbound", "loss_theft_notification", payload, response, true);
  return { ...response, simulated: true };
}

// ---- Ministry of Justice: refer enforcement for legal proceedings ----
export async function mojRefer(ctx: CallContext, payload: { enforcement_ref: string; facility: string; action_type: string; description: string }) {
  const response = { accepted: true, file_number: `MOJ-${seeded(payload.enforcement_ref)(1)}${seeded(payload.enforcement_ref)(2)}` };
  await record(ctx, "moj", "outbound", "legal_referral", payload, response, true);
  return { ...response, simulated: true };
}

// ---- National Dose Registry ----
export interface DoseExchangeRecord {
  national_id: string;
  period_start: string;
  period_end: string;
  effective_msv: number;
  skin_msv?: number | null;
  lens_msv?: number | null;
  dosimetry_service?: string | null;
  dosimeter_type?: string | null;
}

export async function ndrSend(ctx: CallContext, records: DoseExchangeRecord[]) {
  const response = { accepted: records.length, rejected: 0, batch: `NDR-${Date.now()}` };
  await record(ctx, "ndr", "outbound", "send_doses", { count: records.length, records }, response, true);
  return { ...response, simulated: true };
}

/** Simulated: returns doses each worker received at other employers, recorded elsewhere in the national registry. */
export async function ndrReceive(ctx: CallContext, nationalIds: string[], year: number) {
  const records: DoseExchangeRecord[] = nationalIds
    .filter((id) => seeded(`${id}-${year}`)(0) % 3 === 0)
    .map((id) => ({
      national_id: id,
      period_start: `${year}-01-01`,
      period_end: `${year}-03-31`,
      effective_msv: Number(((seeded(`${id}-${year}`)(1) % 30) / 10).toFixed(2)),
      dosimetry_service: "Other employer (via NDR)",
      dosimeter_type: "TLD",
    }));
  await record(ctx, "ndr", "inbound", "receive_doses", { national_ids: nationalIds.length, year }, { count: records.length, records }, true);
  return { records, simulated: true };
}

// ---- IAEA ITDB (receive only) ----
export async function itdbFetch(ctx: CallContext) {
  const today = new Date().toISOString().slice(0, 10);
  const items = [
    { reference: "ITDB-SIM-0001", date: today, region: "Region A", summary: "Reported theft of a Cs-137 density gauge from a construction site.", category: "Theft" },
    { reference: "ITDB-SIM-0002", date: today, region: "Region B", summary: "Orphan Co-60 source recovered at a scrap metal yard.", category: "Found / recovered" },
  ];
  await record(ctx, "itdb", "inbound", "fetch_notifications", null, { count: items.length, items }, true);
  return { items, simulated: true };
}
