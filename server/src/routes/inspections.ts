import { Router } from "express";
import { z } from "zod";
import {
  ENFORCEMENT_STATUSES,
  ENFORCEMENT_TYPES,
  FINDING_SEVERITIES,
  INSPECTION_STATUSES,
  INSPECTION_TYPES,
  isOverdue,
} from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx } from "../db";
import { h, HttpError, notFound, optDate, optNum, optText, optUuid, reqDate, today } from "../http";

export const inspectionsRouter = Router();
export const findingsRouter = Router();
export const enforcementRouter = Router();

const SELECT = `
  select i.*, f.name as facility_name, f.ref_no as facility_ref, u.full_name as lead_inspector_name,
    (select count(*)::int from findings x where x.inspection_id = i.id) as finding_count,
    (select count(*)::int from findings x where x.inspection_id = i.id and x.status = 'open') as open_findings
  from inspections i
  join facilities f on f.id = i.facility_id
  left join users u on u.id = i.lead_inspector`;

const fields = {
  facility_id: z.string().uuid(),
  inspection_type: z.enum(INSPECTION_TYPES),
  status: z.enum(INSPECTION_STATUSES),
  scheduled_date: reqDate,
  conducted_date: optDate,
  lead_inspector: optUuid,
  summary: optText,
};

function checkCompletion(status: string | undefined, conducted: string | null | undefined) {
  if (status === "completed" && !conducted) throw new HttpError(400, "Record the date the inspection was conducted before completing it.");
  if (conducted && conducted > today()) throw new HttpError(400, "The conducted date cannot be in the future.");
}

inspectionsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const { rows } = await pool.query(
      `${SELECT} where ($1 = '' or i.ref_no ilike '%' || $1 || '%' or f.name ilike '%' || $1 || '%')
       order by i.scheduled_date desc`,
      [q],
    );
    res.json(rows);
  }),
);

inspectionsRouter.get(
  "/:id",
  requireUser,
  h(async (req, res) => {
    const row = (await pool.query(`${SELECT} where i.id = $1`, [req.params.id])).rows[0];
    if (!row) throw notFound("Inspection");
    const [findings, enforcement] = await Promise.all([
      pool.query("select * from findings where inspection_id = $1 order by created_at", [req.params.id]),
      pool.query(
        `select e.* from enforcement_actions e join findings f on f.id = e.finding_id
         where f.inspection_id = $1 order by e.issued_date`,
        [req.params.id],
      ),
    ]);
    const t = today();
    res.json({
      ...row,
      findings: findings.rows.map((f) => ({ ...f, overdue: isOverdue(f.status, f.due_date, t) })),
      enforcement: enforcement.rows,
    });
  }),
);

inspectionsRouter.post(
  "/",
  requirePermission("inspection:write"),
  h(async (req, res) => {
    const body = z.object(fields).parse(req.body);
    checkCompletion(body.status, body.conducted_date);
    const row = await tx(async (db) => {
      const created = await insertRow(db, "inspections", { ...body, ref_no: await nextRef(db, "INS", true), created_by: req.user!.id });
      await audit(db, req, "create", "inspection", { id: created.id, ref: created.ref_no }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

inspectionsRouter.patch(
  "/:id",
  requirePermission("inspection:write"),
  h(async (req, res) => {
    const body = z.object(fields).partial().parse(req.body);
    const row = await tx(async (db) => {
      const current = (await db.query("select * from inspections where id = $1", [req.params.id])).rows[0];
      if (!current) throw notFound("Inspection");
      checkCompletion(body.status ?? current.status, body.conducted_date !== undefined ? body.conducted_date : current.conducted_date);
      return updateRow(db, req, "inspections", "inspection", req.params.id, body);
    });
    res.json(row);
  }),
);

const findingFields = {
  severity: z.enum(FINDING_SEVERITIES),
  requirement: optText,
  description: z.string().trim().min(3),
  due_date: optDate,
};

inspectionsRouter.post(
  "/:id/findings",
  requirePermission("inspection:write"),
  h(async (req, res) => {
    const body = z.object(findingFields).parse(req.body);
    const row = await tx(async (db) => {
      const insp = (await db.query("select id, ref_no from inspections where id = $1", [req.params.id])).rows[0];
      if (!insp) throw notFound("Inspection");
      const created = await insertRow(db, "findings", { ...body, inspection_id: insp.id, created_by: req.user!.id });
      await audit(db, req, "create", "finding", { id: created.id, ref: insp.ref_no }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

findingsRouter.patch(
  "/:id",
  requirePermission("inspection:write"),
  h(async (req, res) => {
    const body = z
      .object({ ...findingFields, status: z.enum(["open", "closed"]), closure_note: optText })
      .partial()
      .parse(req.body);
    const row = await tx(async (db) => {
      const current = (await db.query("select * from findings where id = $1", [req.params.id])).rows[0];
      if (!current) throw notFound("Finding");
      const changes: Record<string, unknown> = { ...body };
      if (body.status === "closed" && current.status !== "closed") {
        if (!body.closure_note?.trim()) throw new HttpError(400, "Describe how the finding was resolved before closing it.");
        changes.closed_at = today();
      }
      if (body.status === "open") changes.closed_at = null;
      return updateRow(db, req, "findings", "finding", req.params.id, changes);
    });
    res.json(row);
  }),
);

// ---- Enforcement ----

const enfFields = {
  facility_id: z.string().uuid(),
  finding_id: optUuid,
  action_type: z.enum(ENFORCEMENT_TYPES),
  status: z.enum(ENFORCEMENT_STATUSES),
  issued_date: reqDate,
  due_date: optDate,
  amount: optNum,
  description: z.string().trim().min(3),
};

enforcementRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => {
    const { rows } = await pool.query(
      `select e.*, f.name as facility_name, f.ref_no as facility_ref, i.ref_no as inspection_ref, i.id as inspection_id
       from enforcement_actions e
       join facilities f on f.id = e.facility_id
       left join findings x on x.id = e.finding_id
       left join inspections i on i.id = x.inspection_id
       order by e.issued_date desc`,
    );
    const t = today();
    res.json(rows.map((r) => ({ ...r, overdue: isOverdue(r.status, r.due_date, t) })));
  }),
);

enforcementRouter.post(
  "/",
  requirePermission("enforcement:write"),
  h(async (req, res) => {
    const body = z.object(enfFields).parse(req.body);
    const row = await tx(async (db) => {
      if (body.finding_id) {
        const link = await db.query(
          "select 1 from findings f join inspections i on i.id = f.inspection_id where f.id = $1 and i.facility_id = $2",
          [body.finding_id, body.facility_id],
        );
        if (!link.rowCount) throw new HttpError(400, "The finding does not belong to an inspection of this facility.");
      }
      const created = await insertRow(db, "enforcement_actions", { ...body, ref_no: await nextRef(db, "ENF", true), created_by: req.user!.id });
      await audit(db, req, "create", "enforcement", { id: created.id, ref: created.ref_no }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

enforcementRouter.patch(
  "/:id",
  requirePermission("enforcement:write"),
  h(async (req, res) => {
    const body = z.object(enfFields).omit({ facility_id: true, finding_id: true }).partial().parse(req.body);
    res.json(await tx((db) => updateRow(db, req, "enforcement_actions", "enforcement", req.params.id, body)));
  }),
);
