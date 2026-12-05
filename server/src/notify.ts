import type { Request } from "express";
import type { NotificationCategory } from "@radreg/shared";
import type { Db } from "./db";

/** Adds one entry to the dashboard inbox. recipient null = everyone. Call inside the change's transaction. */
export async function notify(
  db: Db,
  req: Request | null,
  n: { category: NotificationCategory; title: string; body?: string | null; entity_type?: string; entity_id?: string; ref?: string | null; recipient?: string | null },
) {
  await db.query(
    `insert into notifications (category, title, body, entity_type, entity_id, ref, recipient, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [n.category, n.title, n.body ?? null, n.entity_type ?? null, n.entity_id ?? null, n.ref ?? null, n.recipient ?? null, req?.user?.id ?? null],
  );
}
