import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { PERMISSIONS } from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { pool, tx, type Db } from "../db";
import { h, HttpError, optText } from "../http";

export const usersRouter = Router();
export const rolesRouter = Router();

const PUBLIC_COLS = "u.id, u.email, u.full_name, u.role, r.name as role_name, u.national_id, u.active, u.created_at, u.updated_at";

// Minimal directory for dropdowns (assign officer / lead inspector). Any signed-in user.
usersRouter.get(
  "/directory",
  requireUser,
  h(async (_req, res) => {
    const { rows } = await pool.query(
      "select u.id, u.full_name, u.role, r.permissions from users u join roles r on r.key = u.role where u.active order by u.full_name",
    );
    res.json(rows);
  }),
);

usersRouter.get(
  "/",
  requirePermission("user:manage"),
  h(async (_req, res) => {
    const { rows } = await pool.query(`select ${PUBLIC_COLS} from users u join roles r on r.key = u.role order by u.full_name`);
    res.json(rows);
  }),
);

const password = z.string().min(10, "at least 10 characters");
const roleKey = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/);

async function assertRoleExists(db: Db, key: string) {
  const { rowCount } = await db.query("select 1 from roles where key = $1", [key]);
  if (!rowCount) throw new HttpError(400, `Unknown role "${key}".`);
}

/** Refuses any change that would leave nobody able to manage users. */
async function assertManagerRemains(db: Db) {
  const { rows } = await db.query(
    "select count(*)::int as n from users u join roles r on r.key = u.role where u.active and 'user:manage' = any(r.permissions)",
  );
  if (rows[0].n === 0) throw new HttpError(409, "At least one active user must keep the right to manage users.");
}

usersRouter.post(
  "/",
  requirePermission("user:manage"),
  h(async (req, res) => {
    const body = z
      .object({
        email: z.string().trim().toLowerCase().email(),
        full_name: z.string().trim().min(2),
        role: roleKey,
        national_id: optText,
        password,
      })
      .parse(req.body);
    const user = await tx(async (db) => {
      await assertRoleExists(db, body.role);
      const row = await insertRow(db, "users", {
        email: body.email,
        full_name: body.full_name,
        role: body.role,
        national_id: body.national_id ?? null,
        password_hash: await bcrypt.hash(body.password, 10),
      });
      await audit(db, req, "create", "user", { id: row.id, ref: row.email }, undefined, row);
      return row;
    });
    const { password_hash: _ph, ...safe } = user;
    res.status(201).json(safe);
  }),
);

usersRouter.patch(
  "/:id",
  requirePermission("user:manage"),
  h(async (req, res) => {
    const body = z
      .object({
        full_name: z.string().trim().min(2).optional(),
        role: roleKey.optional(),
        national_id: optText,
        active: z.boolean().optional(),
        password: password.optional(),
      })
      .parse(req.body);
    const updated = await tx(async (db) => {
      if (body.role) await assertRoleExists(db, body.role);
      const changes: Record<string, unknown> = { full_name: body.full_name, role: body.role, active: body.active, national_id: body.national_id };
      if (body.password) changes.password_hash = await bcrypt.hash(body.password, 10);
      const row = await updateRow(db, req, "users", "user", req.params.id, changes);
      await assertManagerRemains(db);
      return row;
    });
    const { password_hash: _ph, ...safe } = updated;
    res.json(safe);
  }),
);

// ---- Roles ----

rolesRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => {
    const { rows } = await pool.query(
      `select r.*, (select count(*)::int from users u where u.role = r.key) as user_count
       from roles r order by r.built_in desc, r.name`,
    );
    res.json(rows);
  }),
);

const roleFields = {
  name: z.string().trim().min(2).max(80),
  description: optText,
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length),
};

rolesRouter.post(
  "/",
  requirePermission("user:manage"),
  h(async (req, res) => {
    const body = z.object({ key: roleKey, ...roleFields }).parse(req.body);
    const row = await tx(async (db) => {
      const created = await insertRow(db, "roles", { ...body, permissions: [...new Set(body.permissions)], built_in: false });
      await audit(db, req, "create", "role", { id: created.key, ref: created.key }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

rolesRouter.patch(
  "/:key",
  requirePermission("user:manage"),
  h(async (req, res) => {
    const body = z.object(roleFields).partial().parse(req.body);
    const row = await tx(async (db) => {
      const before = (await db.query("select * from roles where key = $1 for update", [req.params.key])).rows[0];
      if (!before) throw new HttpError(404, "Role not found.");
      if (before.key === "admin" && body.permissions) {
        throw new HttpError(409, "The Administrator role always has every permission.");
      }
      const after = (
        await db.query(
          `update roles set name = coalesce($2, name), description = case when $3 then $4 else description end,
             permissions = coalesce($5, permissions), updated_at = now() where key = $1 returning *`,
          [req.params.key, body.name ?? null, body.description !== undefined, body.description ?? null, body.permissions ? [...new Set(body.permissions)] : null],
        )
      ).rows[0];
      await assertManagerRemains(db);
      await audit(db, req, "update", "role", { id: after.key, ref: after.key }, before, after);
      return after;
    });
    res.json(row);
  }),
);

rolesRouter.delete(
  "/:key",
  requirePermission("user:manage"),
  h(async (req, res) => {
    await tx(async (db) => {
      const role = (await db.query("select * from roles where key = $1 for update", [req.params.key])).rows[0];
      if (!role) throw new HttpError(404, "Role not found.");
      if (role.built_in) throw new HttpError(409, "Built-in roles cannot be deleted.");
      const users = await db.query("select count(*)::int as n from users where role = $1", [role.key]);
      if (users.rows[0].n > 0) throw new HttpError(409, "Move this role's users to another role before deleting it.");
      await db.query("delete from roles where key = $1", [role.key]);
      await audit(db, req, "delete", "role", { id: role.key, ref: role.key }, role, undefined);
    });
    res.json({ ok: true });
  }),
);
