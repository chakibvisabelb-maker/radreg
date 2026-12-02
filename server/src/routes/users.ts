import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { ROLES } from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { pool, tx, type Db } from "../db";
import { h, HttpError } from "../http";

export const usersRouter = Router();

const PUBLIC_COLS = "id, email, full_name, role, active, created_at, updated_at";

// Minimal directory for dropdowns (assign officer / lead inspector). Any signed-in user.
usersRouter.get(
  "/directory",
  requireUser,
  h(async (_req, res) => {
    const { rows } = await pool.query("select id, full_name, role from users where active order by full_name");
    res.json(rows);
  }),
);

usersRouter.get(
  "/",
  requirePermission("user:manage"),
  h(async (_req, res) => {
    const { rows } = await pool.query(`select ${PUBLIC_COLS} from users order by full_name`);
    res.json(rows);
  }),
);

const password = z.string().min(10, "at least 10 characters");

usersRouter.post(
  "/",
  requirePermission("user:manage"),
  h(async (req, res) => {
    const body = z
      .object({
        email: z.string().trim().toLowerCase().email(),
        full_name: z.string().trim().min(2),
        role: z.enum(ROLES),
        password,
      })
      .parse(req.body);
    const user = await tx(async (db) => {
      const row = await insertRow(db, "users", {
        email: body.email,
        full_name: body.full_name,
        role: body.role,
        password_hash: await bcrypt.hash(body.password, 10),
      });
      await audit(db, req, "create", "user", { id: row.id, ref: row.email }, undefined, row);
      return row;
    });
    const { password_hash: _ph, ...safe } = user;
    res.status(201).json(safe);
  }),
);

/** Refuses a change that would leave the system without an active administrator. */
async function assertAdminRemains(db: Db, userId: string, nextRole: string, nextActive: boolean) {
  if (nextRole === "admin" && nextActive) return;
  const { rows } = await db.query(
    "select count(*)::int as n from users where role = 'admin' and active and id <> $1",
    [userId],
  );
  if (rows[0].n === 0) throw new HttpError(409, "At least one active administrator must remain.");
}

usersRouter.patch(
  "/:id",
  requirePermission("user:manage"),
  h(async (req, res) => {
    const body = z
      .object({
        full_name: z.string().trim().min(2).optional(),
        role: z.enum(ROLES).optional(),
        active: z.boolean().optional(),
        password: password.optional(),
      })
      .parse(req.body);
    const updated = await tx(async (db) => {
      const current = (await db.query("select role, active from users where id = $1 for update", [req.params.id])).rows[0];
      if (!current) throw new HttpError(404, "User not found.");
      await assertAdminRemains(db, req.params.id, body.role ?? current.role, body.active ?? current.active);
      const changes: Record<string, unknown> = { full_name: body.full_name, role: body.role, active: body.active };
      if (body.password) changes.password_hash = await bcrypt.hash(body.password, 10);
      return updateRow(db, req, "users", "user", req.params.id, changes);
    });
    const { password_hash: _ph, ...safe } = updated;
    res.json(safe);
  }),
);
