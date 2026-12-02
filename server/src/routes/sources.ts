import { Router } from "express";
import { z } from "zod";
import { assessSource, SOURCE_KINDS, SOURCE_STATUSES, TERMINAL_SOURCE } from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx } from "../db";
import { h, HttpError, notFound, optDate, optNum, optText, optUuid, reqDate, today } from "../http";

export const sourcesRouter = Router();

export const SOURCE_SELECT = `
  select s.*, c.status as current_status, c.status_date as current_status_date,
         c.facility_id as current_facility_id, f.name as current_facility_name, f.ref_no as current_facility_ref
  from sources s
  left join source_current c on c.source_id = s.id
  left join facilities f on f.id = c.facility_id`;

/** Adds decay-corrected activity and category (computed, never stored). */
export function withAssessment<T extends { nuclide: string | null; activity_tbq: number | null; reference_date: string | null }>(row: T) {
  const a = assessSource(row.nuclide, row.activity_tbq, row.reference_date, today());
  return {
    ...row,
    current_activity_tbq: a?.currentActivityTBq ?? null,
    a_over_d: a?.aOverD ?? null,
    category: a?.category ?? null,
  };
}

const staticFields = {
  kind: z.enum(SOURCE_KINDS),
  nuclide: optText,
  activity_tbq: optNum,
  reference_date: optDate,
  serial_no: optText,
  manufacturer: optText,
  model: optText,
  max_kv: optNum,
  max_ma: optNum,
  description: optText,
};

const historyFields = {
  status: z.enum(SOURCE_STATUSES),
  facility_id: optUuid,
  status_date: reqDate,
  note: optText,
};

sourcesRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const { rows } = await pool.query(
      `${SOURCE_SELECT}
       where ($1 = '' or s.ref_no ilike '%' || $1 || '%' or s.serial_no ilike '%' || $1 || '%'
              or s.nuclide ilike '%' || $1 || '%' or s.manufacturer ilike '%' || $1 || '%' or f.name ilike '%' || $1 || '%')
       order by s.ref_no`,
      [q],
    );
    res.json(rows.map(withAssessment));
  }),
);

sourcesRouter.get(
  "/:id",
  requireUser,
  h(async (req, res) => {
    const row = (await pool.query(`${SOURCE_SELECT} where s.id = $1`, [req.params.id])).rows[0];
    if (!row) throw notFound("Source");
    const [history, authorizations] = await Promise.all([
      pool.query(
        `select h.*, f.name as facility_name, f.ref_no as facility_ref, u.full_name as recorded_by_name
         from source_history h
         left join facilities f on f.id = h.facility_id
         left join users u on u.id = h.recorded_by
         where h.source_id = $1 order by h.status_date desc, h.created_at desc`,
        [req.params.id],
      ),
      pool.query(
        `select a.id, a.ref_no, a.auth_type, a.status, a.valid_until
         from authorization_sources x join authorizations a on a.id = x.authorization_id
         where x.source_id = $1 order by a.created_at desc`,
        [req.params.id],
      ),
    ]);
    res.json({ ...withAssessment(row), history: history.rows, authorizations: authorizations.rows });
  }),
);

function validateStatic(body: { kind?: string; nuclide?: string | null; activity_tbq?: number | null; reference_date?: string | null }) {
  if (body.kind && body.kind !== "generator") {
    if (!body.nuclide) throw new HttpError(400, "A radioactive source needs a nuclide.");
    if (body.activity_tbq == null || !body.reference_date) {
      throw new HttpError(400, "A radioactive source needs its activity and the activity reference date.");
    }
  }
}

function validateHistory(h: { status: string; facility_id?: string | null }) {
  const needsFacility = ["in_use", "in_storage", "disused", "recovered"].includes(h.status);
  if (needsFacility && !h.facility_id) throw new HttpError(400, `Status "${h.status}" requires the facility holding the source.`);
}

sourcesRouter.post(
  "/",
  requirePermission("source:write"),
  h(async (req, res) => {
    const body = z.object({ ...staticFields, initial: z.object(historyFields) }).parse(req.body);
    validateStatic(body);
    validateHistory(body.initial);
    const { initial, ...data } = body;
    const created = await tx(async (db) => {
      const prefix = data.kind === "generator" ? "GEN" : data.kind === "unsealed" ? "USS" : "SRC";
      const source = await insertRow(db, "sources", { ...data, ref_no: await nextRef(db, prefix), created_by: req.user!.id });
      const hist = await insertRow(db, "source_history", { ...initial, source_id: source.id, recorded_by: req.user!.id });
      await audit(db, req, "create", "source", { id: source.id, ref: source.ref_no }, undefined, { ...source, initial_status: hist });
      return source;
    });
    res.status(201).json(created);
  }),
);

sourcesRouter.patch(
  "/:id",
  requirePermission("source:write"),
  h(async (req, res) => {
    const body = z.object(staticFields).partial().parse(req.body);
    const updated = await tx(async (db) => {
      const current = (await db.query("select * from sources where id = $1", [req.params.id])).rows[0];
      if (!current) throw notFound("Source");
      validateStatic({ ...current, ...body });
      return updateRow(db, req, "sources", "source", req.params.id, body);
    });
    res.json(updated);
  }),
);

// New status record (the history is append-only; corrections are made by adding a new record).
sourcesRouter.post(
  "/:id/history",
  requirePermission("source:write"),
  h(async (req, res) => {
    const body = z.object(historyFields).parse(req.body);
    validateHistory(body);
    const row = await tx(async (db) => {
      const source = (await db.query("select id, ref_no from sources where id = $1 for update", [req.params.id])).rows[0];
      if (!source) throw notFound("Source");
      const current = (await db.query("select * from source_current where source_id = $1", [source.id])).rows[0];
      if (current && TERMINAL_SOURCE.includes(current.status) && body.status !== "recovered") {
        throw new HttpError(409, `This source is ${current.status}; it can only be re-entered as recovered.`);
      }
      if (current && body.status_date < current.status_date) {
        throw new HttpError(400, `The status date cannot be earlier than the current status date (${current.status_date}).`);
      }
      const hist = await insertRow(db, "source_history", { ...body, source_id: source.id, recorded_by: req.user!.id });
      await audit(db, req, "status_change", "source", { id: source.id, ref: source.ref_no }, current ?? null, hist);
      return hist;
    });
    res.status(201).json(row);
  }),
);
