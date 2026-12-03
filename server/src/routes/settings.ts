import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { pool, tx } from "../db";
import { h, HttpError, optText } from "../http";
import { crLookup, customsCheck, itdbFetch, mojRefer, SYSTEMS } from "../integrations";
import { FILE_TYPES, uploadRules } from "./documents";

export const settingsRouter = Router();
export const checklistsRouter = Router();
export const integrationsRouter = Router();

// ---- Upload rules ----
settingsRouter.get(
  "/uploads",
  requireUser,
  h(async (_req, res) => res.json({ ...(await uploadRules()), supported_types: Object.keys(FILE_TYPES) })),
);

settingsRouter.put(
  "/uploads",
  requirePermission("settings:manage"),
  h(async (req, res) => {
    const body = z
      .object({
        allowed_types: z.array(z.enum(Object.keys(FILE_TYPES) as [string, ...string[]])).min(1),
        max_mb: z.number().int().min(1).max(100),
      })
      .parse(req.body);
    const value = await tx(async (db) => {
      const before = await uploadRules();
      await db.query("update settings set value = $1, updated_by = $2, updated_at = now() where key = 'uploads'", [JSON.stringify(body), req.user!.id]);
      await audit(db, req, "update", "settings", { ref: "uploads" }, before, body);
      return body;
    });
    res.json(value);
  }),
);

// ---- Inspection checklist templates ----
const itemSchema = z.object({ id: z.string().min(1).max(40), section: z.string().trim().min(1), text: z.string().trim().min(3) });
const checklistFields = {
  name: z.string().trim().min(2),
  practice: optText,
  items: z.array(itemSchema).min(1).max(200),
  active: z.boolean().optional(),
};

checklistsRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => res.json((await pool.query("select * from checklist_templates order by active desc, name")).rows)),
);

checklistsRouter.post(
  "/",
  requirePermission("settings:manage"),
  h(async (req, res) => {
    const body = z.object(checklistFields).parse(req.body);
    const ids = body.items.map((i) => i.id);
    if (new Set(ids).size !== ids.length) throw new HttpError(400, "Checklist item IDs must be unique.");
    const row = await tx(async (db) => {
      const created = await insertRow(db, "checklist_templates", { ...body, items: JSON.stringify(body.items) });
      await audit(db, req, "create", "checklist", { id: created.id, ref: created.name }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

checklistsRouter.patch(
  "/:id",
  requirePermission("settings:manage"),
  h(async (req, res) => {
    const body = z.object(checklistFields).partial().parse(req.body);
    const changes: Record<string, unknown> = { ...body };
    if (body.items) changes.items = JSON.stringify(body.items);
    res.json(await tx((db) => updateRow(db, req, "checklist_templates", "checklist", req.params.id, changes)));
  }),
);

// ---- Integrations ----
integrationsRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => {
    const [config, last] = await Promise.all([
      pool.query("select value from settings where key = 'integrations'"),
      pool.query("select distinct on (system) system, at, ok from integration_log order by system, at desc"),
    ]);
    const lastBy = Object.fromEntries(last.rows.map((r) => [r.system, r]));
    res.json({
      mode: config.rows[0]?.value?.mode ?? "simulated",
      config: config.rows[0]?.value ?? {},
      systems: Object.entries(SYSTEMS).map(([key, s]) => ({ key, ...s, last_call: lastBy[key] ?? null })),
    });
  }),
);

integrationsRouter.get(
  "/log",
  requirePermission("integration:use"),
  h(async (req, res) => {
    const system = typeof req.query.system === "string" ? req.query.system : "";
    const { rows } = await pool.query(
      `select l.*, u.full_name as user_name from integration_log l left join users u on u.id = l.user_id
       where ($1 = '' or l.system = $1) order by l.at desc limit 200`,
      [system],
    );
    res.json(rows);
  }),
);

integrationsRouter.put(
  "/config",
  requirePermission("settings:manage"),
  h(async (req, res) => {
    const body = z
      .object({
        nas: z.object({ enabled: z.boolean(), issuer: z.string().trim().max(300), client_id: z.string().trim().max(200) }),
        ldap: z.object({ enabled: z.boolean(), url: z.string().trim().max(300), base_dn: z.string().trim().max(300) }),
      })
      .parse(req.body);
    const value = await tx(async (db) => {
      const before = (await db.query("select value from settings where key = 'integrations'")).rows[0]?.value;
      // Real sign-in through NAS / LDAP needs production credentials; the switch is stored but stays simulated.
      const next = { ...before, ...body, mode: "simulated" };
      await db.query("update settings set value = $1, updated_by = $2, updated_at = now() where key = 'integrations'", [JSON.stringify(next), req.user!.id]);
      await audit(db, req, "update", "settings", { ref: "integrations" }, before, next);
      return next;
    });
    res.json(value);
  }),
);

integrationsRouter.post(
  "/cr-lookup",
  requirePermission("integration:use"),
  h(async (req, res) => {
    const { cr_number, facility_id } = z.object({ cr_number: z.string().trim().min(1).max(20), facility_id: z.string().uuid().optional() }).parse(req.body);
    const result = await tx(async (db) => {
      const r = await crLookup({ db, req, entityType: "facility", entityId: facility_id }, cr_number);
      if (facility_id && r.found) {
        await db.query("update facilities set cr_number = $2, cr_verified_at = now(), updated_at = now() where id = $1", [facility_id, cr_number]);
        await audit(db, req, "update", "facility", { id: facility_id }, undefined, { cr_number, cr_verified: true, cr_status: (r as any).status });
      }
      return r;
    });
    res.json(result);
  }),
);

integrationsRouter.post(
  "/customs-check",
  requirePermission("integration:use"),
  h(async (req, res) => {
    const { declaration_no } = z.object({ declaration_no: z.string().trim().min(1).max(40) }).parse(req.body);
    res.json(await tx((db) => customsCheck({ db, req }, declaration_no)));
  }),
);

integrationsRouter.post(
  "/moj-referral",
  requirePermission("enforcement:write"),
  h(async (req, res) => {
    const { enforcement_id } = z.object({ enforcement_id: z.string().uuid() }).parse(req.body);
    const result = await tx(async (db) => {
      const e = (await db.query(
        "select e.*, f.name as facility_name from enforcement_actions e join facilities f on f.id = e.facility_id where e.id = $1",
        [enforcement_id],
      )).rows[0];
      if (!e) throw new HttpError(404, "Enforcement action not found.");
      const r = await mojRefer({ db, req, entityType: "enforcement", entityId: e.id }, { enforcement_ref: e.ref_no, facility: e.facility_name, action_type: e.action_type, description: e.description });
      if (e.status === "open") await db.query("update enforcement_actions set status = 'escalated', updated_at = now() where id = $1", [e.id]);
      await audit(db, req, "transition", "enforcement", { id: e.id, ref: e.ref_no }, { status: e.status }, { status: "escalated", referred_to: "Ministry of Justice", file: r.file_number });
      return r;
    });
    res.json(result);
  }),
);

integrationsRouter.post(
  "/itdb/fetch",
  requirePermission("integration:use"),
  h(async (req, res) => res.json(await tx((db) => itdbFetch({ db, req })))),
);
