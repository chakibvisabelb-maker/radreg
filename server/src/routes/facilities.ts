import { Router } from "express";
import { z } from "zod";
import { FACILITY_STATUSES } from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx } from "../db";
import { h, notFound, optText } from "../http";
import { SOURCE_SELECT, withAssessment } from "./sources";

export const facilitiesRouter = Router();

const fields = {
  name: z.string().trim().min(2),
  legal_person: optText,
  practice: z.string().trim().min(2),
  status: z.enum(FACILITY_STATUSES),
  region: optText,
  address: optText,
  contact_name: optText,
  contact_email: z.preprocess((v) => (v === "" ? null : v), z.string().email().nullable().optional()),
  contact_phone: optText,
  notes: optText,
  cr_number: optText,
};

facilitiesRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const { rows } = await pool.query(
      `select f.*,
         (select count(*)::int from source_current c where c.facility_id = f.id and c.status not in ('exported','disposed','transferred','decommissioned')) as source_count,
         (select max(a.valid_until) from authorizations a where a.facility_id = f.id and a.status = 'approved') as licensed_until,
         (select max(i.conducted_date) from inspections i where i.facility_id = f.id and i.status = 'completed') as last_inspected
       from facilities f
       where ($1 = '' or f.name ilike '%' || $1 || '%' or f.ref_no ilike '%' || $1 || '%' or f.region ilike '%' || $1 || '%' or f.cr_number ilike '%' || $1 || '%')
       order by f.ref_no`,
      [q],
    );
    res.json(rows);
  }),
);

facilitiesRouter.get(
  "/:id",
  requireUser,
  h(async (req, res) => {
    const id = req.params.id;
    const facility = (await pool.query("select * from facilities where id = $1", [id])).rows[0];
    if (!facility) throw notFound("Facility");
    const [sources, authorizations, inspections, enforcement, workers, events] = await Promise.all([
      pool.query(`${SOURCE_SELECT} where c.facility_id = $1 order by s.ref_no`, [id]),
      pool.query("select * from authorizations where facility_id = $1 order by created_at desc", [id]),
      pool.query(
        `select i.*, u.full_name as lead_inspector_name,
           (select count(*)::int from findings f where f.inspection_id = i.id and f.status = 'open') as open_findings
         from inspections i left join users u on u.id = i.lead_inspector
         where i.facility_id = $1 order by i.scheduled_date desc`,
        [id],
      ),
      pool.query("select * from enforcement_actions where facility_id = $1 order by issued_date desc", [id]),
      pool.query("select id, ref_no, full_name, occupation, classification, active from workers where facility_id = $1 order by full_name", [id]),
      pool.query("select id, ref_no, event_type, severity, status, occurred_at from radiological_events where facility_id = $1 order by occurred_at desc", [id]),
    ]);
    res.json({
      ...facility,
      sources: sources.rows.map(withAssessment),
      authorizations: authorizations.rows,
      inspections: inspections.rows,
      enforcement: enforcement.rows,
      workers: workers.rows,
      events: events.rows,
    });
  }),
);

facilitiesRouter.post(
  "/",
  requirePermission("facility:write"),
  h(async (req, res) => {
    const body = z.object(fields).parse(req.body);
    const row = await tx(async (db) => {
      const created = await insertRow(db, "facilities", { ...body, ref_no: await nextRef(db, "FAC"), created_by: req.user!.id });
      await audit(db, req, "create", "facility", { id: created.id, ref: created.ref_no }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

facilitiesRouter.patch(
  "/:id",
  requirePermission("facility:write"),
  h(async (req, res) => {
    const body = z.object(fields).partial().parse(req.body);
    res.json(
      await tx(async (db) => {
        const current = (await db.query("select cr_number from facilities where id = $1", [req.params.id])).rows[0];
        if (!current) throw notFound("Facility");
        // A changed CR number is no longer verified against the Commercial Registry.
        const changes: Record<string, unknown> = { ...body };
        if (body.cr_number !== undefined && body.cr_number !== current.cr_number) changes.cr_verified_at = null;
        return updateRow(db, req, "facilities", "facility", req.params.id, changes);
      }),
    );
  }),
);
