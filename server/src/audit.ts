import type { Request } from "express";
import type { Db } from "./db";

export type AuditAction = "create" | "update" | "delete" | "transition" | "status_change" | "login" | "login_failed";

const SECRET_FIELDS = new Set(["password", "password_hash"]);

function scrub(value: unknown): unknown {
  if (!value || typeof value !== "object") return value ?? null;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([k]) => !SECRET_FIELDS.has(k)));
}

/** Writes one audit row. Call it with the same client as the change, inside the transaction. */
export async function audit(
  db: Db,
  req: Request,
  action: AuditAction,
  entityType: string,
  entity: { id?: string | null; ref?: string | null },
  before?: unknown,
  after?: unknown,
) {
  await db.query(
    `insert into audit_log (user_id, user_email, action, entity_type, entity_id, entity_ref, before, after, ip)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      req.user?.id ?? null,
      req.user?.email ?? null,
      action,
      entityType,
      entity.id ?? null,
      entity.ref ?? null,
      before === undefined ? null : JSON.stringify(scrub(before)),
      after === undefined ? null : JSON.stringify(scrub(after)),
      req.ip ?? null,
    ],
  );
}

/** Returns only the fields that changed, for compact update entries. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    if (key === "updated_at") continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return { before: b, after: a };
}
