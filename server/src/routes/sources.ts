import { Router } from "express";
import { z } from "zod";
import {
  assessSource, effectiveCategory, isRadioactive, KIND_PREFIX, NEEDS_FACILITY, OUT_OF_CONTROL, securityLevel, SOURCE_KINDS, SOURCE_STATUSES,
  TERMINAL_SOURCE, type SourceKind,
} from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx } from "../db";
import { h, HttpError, notFound, optDate, optNum, optText, optUuid, reqDate, today } from "../http";
import { moiNotifyLossTheft } from "../integrations";

export const sourcesRouter = Router();

export const SOURCE_SELECT = `
  select s.*, c.status as current_status, c.status_date as current_status_date,
         c.facility_id as current_facility_id, f.name as current_facility_name, f.ref_no as current_facility_ref
  from sources s
  left join source_current c on c.source_id = s.id
  left join facilities f on f.id = c.facility_id`;

/** Adds decay-corrected activity, computed and effective category, and security level (computed, never stored). */
export function withAssessment<T extends { kind: string; nuclide: string | null; activity_tbq: number | null; reference_date: string | null; category_override?: number | null }>(row: T) {
  const a = isRadioactive(row.kind) ? assessSource(row.nuclide, row.activity_tbq, row.reference_date, today()) : null;
  const category = isRadioactive(row.kind) ? effectiveCategory(a?.category, row.category_override) : null;
  return {
    ...row,
    current_activity_tbq: a?.currentActivityTBq ?? null,
    a_over_d: a?.aOverD ?? null,
    computed_category: a?.category ?? null,
    category,
    security_level: securityLevel(category),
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
  plate_no: optText,
  calibration_due: optDate,
  category_override: z.preprocess((v) => (v === "" || v === undefined ? null : Number(v)), z.number().int().min(1).max(5).nullable().optional()),
  category_override_reason: optText,
  description: optText,
};

const historyFields = {
  status: z.enum(SOURCE_STATUSES),
  facility_id: optUuid,
  status_date: reqDate,
  reference: optText,
  note: optText,
};

sourcesRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const kind = typeof req.query.kind === "string" ? req.query.kind : "";
    const { rows } = await pool.query(
      `${SOURCE_SELECT}
       where ($1 = '' or s.ref_no ilike '%' || $1 || '%' or s.serial_no ilike '%' || $1 || '%' or s.plate_no ilike '%' || $1 || '%'
              or s.nuclide ilike '%' || $1 || '%' or s.manufacturer ilike '%' || $1 || '%' or f.name ilike '%' || $1 || '%')
         and ($2 = '' or s.kind = $2)
       order by s.ref_no`,
      [q, kind],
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
    const [history, authorizations, events] = await Promise.all([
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
      pool.query("select id, ref_no, event_type, status, occurred_at from radiological_events where source_id = $1 order by occurred_at desc", [req.params.id]),
    ]);
    res.json({ ...withAssessment(row), history: history.rows, authorizations: authorizations.rows, events: events.rows });
  }),
);

function validateStatic(body: { kind?: string; nuclide?: string | null; activity_tbq?: number | null; reference_date?: string | null; category_override?: number | null; category_override_reason?: string | null }) {
  if (body.kind && isRadioactive(body.kind)) {
    if (!body.nuclide) throw new HttpError(400, "A radioactive source needs a nuclide.");
    if (body.activity_tbq == null || !body.reference_date) {
      throw new HttpError(400, "A radioactive source needs its activity and the activity reference date.");
    }
  }
  if (body.category_override != null && !body.category_override_reason?.trim()) {
    throw new HttpError(400, "Give the reason for setting the category manually.");
  }
}

function validateHistory(h: { status: string; facility_id?: string | null; reference?: string | null }) {
  if ((NEEDS_FACILITY as string[]).includes(h.status) && !h.facility_id) {
    throw new HttpError(400, `Status "${h.status.replace(/_/g, " ")}" requires the facility holding the item.`);
  }
  if ((h.status === "imported" || h.status === "exported") && !h.reference?.trim()) {
    throw new HttpError(400, "Record the customs declaration or permit number for an import or export.");
  }
}

async function notifyIfOutOfControl(db: Parameters<typeof moiNotifyLossTheft>[0]["db"], req: Parameters<typeof moiNotifyLossTheft>[0]["req"], source: { id: string; ref_no: string; nuclide: string | null }, hist: { status: string; status_date: string; note: string | null; facility_id: string | null }) {
  if (!(OUT_OF_CONTROL as string[]).includes(hist.status)) return null;
  const facility = hist.facility_id ? (await db.query("select name from facilities where id = $1", [hist.facility_id])).rows[0]?.name ?? null : null;
  return moiNotifyLossTheft(
    { db, req, entityType: "source", entityId: source.id },
    { source_ref: source.ref_no, status: hist.status, nuclide: source.nuclide, facility, date: hist.status_date, note: hist.note },
  );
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
      const source = await insertRow(db, "sources", { ...data, ref_no: await nextRef(db, KIND_PREFIX[data.kind as SourceKind]), created_by: req.user!.id });
      const hist = await insertRow(db, "source_history", { ...initial, source_id: source.id, recorded_by: req.user!.id });
      await audit(db, req, "create", "source", { id: source.id, ref: source.ref_no }, undefined, { ...source, initial_status: hist });
      const moi = await notifyIfOutOfControl(db, req, source, hist);
      return { ...source, moi_notification: moi };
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
      if (body.kind && body.kind !== current.kind) throw new HttpError(400, "The type of a registered item cannot be changed.");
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
      const source = (await db.query("select id, ref_no, nuclide from sources where id = $1 for update", [req.params.id])).rows[0];
      if (!source) throw notFound("Source");
      const current = (await db.query("select * from source_current where source_id = $1", [source.id])).rows[0];
      if (current && (TERMINAL_SOURCE as string[]).includes(current.status) && body.status !== "recovered" && body.status !== "imported") {
        throw new HttpError(409, `This item has left service (${current.status}); it can only be re-entered as imported or recovered.`);
      }
      if (current && body.status_date < current.status_date) {
        throw new HttpError(400, `The status date cannot be earlier than the current status date (${current.status_date}).`);
      }
      const hist = await insertRow(db, "source_history", { ...body, source_id: source.id, recorded_by: req.user!.id });
      await audit(db, req, "status_change", "source", { id: source.id, ref: source.ref_no }, current ?? null, hist);
      const moi = await notifyIfOutOfControl(db, req, source, hist);
      return { ...hist, moi_notification: moi };
    });
    res.status(201).json(row);
  }),
);
