import { Router } from "express";
import { z } from "zod";
import { EVENT_SEVERITIES, EVENT_STATUSES, EVENT_TYPES } from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx } from "../db";
import { h, HttpError, notFound, optDate, optText, optUuid, reqDate, today } from "../http";

export const eventsRouter = Router();

const SELECT = `
  select e.*, f.name as facility_name, f.ref_no as facility_ref, s.ref_no as source_ref, s.nuclide as source_nuclide
  from radiological_events e
  left join facilities f on f.id = e.facility_id
  left join sources s on s.id = e.source_id`;

const fields = {
  event_type: z.enum(EVENT_TYPES),
  severity: z.enum(EVENT_SEVERITIES),
  status: z.enum(EVENT_STATUSES),
  occurred_at: reqDate,
  reported_at: reqDate,
  facility_id: optUuid,
  source_id: optUuid,
  location: optText,
  description: z.string().trim().min(3),
  actions_taken: optText,
  persons_exposed: z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().int().min(0).nullable().optional()),
  itdb_relevant: z.boolean().optional(),
  itdb_reference: optText,
  closed_at: optDate,
};

function check(body: { occurred_at?: string; reported_at?: string; status?: string; closed_at?: string | null }) {
  if (body.occurred_at && body.reported_at && body.reported_at < body.occurred_at) throw new HttpError(400, "An event cannot be reported before it occurred.");
  if (body.occurred_at && body.occurred_at > today()) throw new HttpError(400, "The event date cannot be in the future.");
}

eventsRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => {
    res.json((await pool.query(`${SELECT} order by e.occurred_at desc, e.created_at desc`)).rows);
  }),
);

eventsRouter.get(
  "/:id",
  requireUser,
  h(async (req, res) => {
    const row = (await pool.query(`${SELECT} where e.id = $1`, [req.params.id])).rows[0];
    if (!row) throw notFound("Event");
    res.json(row);
  }),
);

eventsRouter.post(
  "/",
  requirePermission("event:write"),
  h(async (req, res) => {
    const body = z.object(fields).parse(req.body);
    check(body);
    const row = await tx(async (db) => {
      const created = await insertRow(db, "radiological_events", {
        ...body,
        closed_at: body.status === "closed" ? body.closed_at ?? today() : null,
        ref_no: await nextRef(db, "EVT", true),
        created_by: req.user!.id,
      });
      await audit(db, req, "create", "event", { id: created.id, ref: created.ref_no }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

eventsRouter.patch(
  "/:id",
  requirePermission("event:write"),
  h(async (req, res) => {
    const body = z.object(fields).partial().parse(req.body);
    const row = await tx(async (db) => {
      const current = (await db.query("select * from radiological_events where id = $1", [req.params.id])).rows[0];
      if (!current) throw notFound("Event");
      const merged = { ...current, ...body };
      check(merged);
      const changes: Record<string, unknown> = { ...body };
      if (body.status === "closed" && current.status !== "closed") {
        if (!merged.actions_taken?.trim()) throw new HttpError(400, "Describe the actions taken before closing the event.");
        changes.closed_at = body.closed_at ?? today();
      }
      if (body.status && body.status !== "closed") changes.closed_at = null;
      return updateRow(db, req, "radiological_events", "event", req.params.id, changes);
    });
    res.json(row);
  }),
);
