import type { Request } from "express";
import { audit, diff } from "./audit";
import type { Db } from "./db";
import { notFound } from "./http";

const IDENT = /^[a-z_]+$/;

/** Updates the given columns on one row, writes a compact audit entry, and returns the new row. */
export async function updateRow(
  db: Db,
  req: Request,
  table: string,
  entityType: string,
  id: string,
  changes: Record<string, unknown>,
) {
  const before = (await db.query(`select * from ${table} where id = $1 for update`, [id])).rows[0];
  if (!before) throw notFound(entityType);
  const keys = Object.keys(changes).filter((k) => changes[k] !== undefined);
  if (keys.length === 0) return before;
  for (const k of keys) if (!IDENT.test(k)) throw new Error(`bad column ${k}`);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
  const after = (
    await db.query(`update ${table} set ${sets}, updated_at = now() where id = $1 returning *`, [
      id,
      ...keys.map((k) => changes[k]),
    ])
  ).rows[0];
  const d = diff(before, after);
  if (Object.keys(d.after).length > 0) {
    await audit(db, req, "update", entityType, { id, ref: after.ref_no ?? after.email ?? null }, d.before, d.after);
  }
  return after;
}

/** Inserts a row from a plain object and returns it. Column names come from validated schemas only. */
export async function insertRow(db: Db, table: string, values: Record<string, unknown>) {
  const keys = Object.keys(values).filter((k) => values[k] !== undefined);
  for (const k of keys) if (!IDENT.test(k)) throw new Error(`bad column ${k}`);
  const cols = keys.join(", ");
  const params = keys.map((_, i) => `$${i + 1}`).join(", ");
  const { rows } = await db.query(`insert into ${table} (${cols}) values (${params}) returning *`, keys.map((k) => values[k]));
  return rows[0];
}
