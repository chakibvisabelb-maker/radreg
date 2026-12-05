import { Router } from "express";
import { z } from "zod";
import {
  FOLLOW_UP_KINDS,
  FOLLOW_UP_LABELS,
  FOLLOW_UP_REQUEST,
  isLookupList,
  isValidOn,
  NOTIFICATION_CATEGORIES,
  QUALIFICATION_KINDS,
  SECURITY_EVENT_TYPES,
  type FollowUpKind,
} from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx } from "../db";
import { h, HttpError, notFound, optDate, optNum, optText, reqDate, today } from "../http";
import { notify } from "../notify";

// ================= Request types (process catalogue) =================
export const requestTypesRouter = Router();

requestTypesRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => res.json((await pool.query("select * from request_types order by sort, name")).rows)),
);

const requiredDoc = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/, "use lowercase letters, digits and _"),
  label: z.string().trim().min(2).max(200),
  required: z.boolean(),
});
const requestTypeFields = {
  name: z.string().trim().min(2).max(200),
  validity_months: z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().int().min(1).max(120).nullable()).optional(),
  items: z.array(z.enum(["sealed", "unsealed", "generator", "equipment", "instrument", "vehicle", "worker"])).optional(),
  required_documents: z.array(requiredDoc).max(30).optional(),
  default_terms: optText,
  active: z.boolean().optional(),
};

requestTypesRouter.put(
  "/:key",
  requirePermission("settings:manage"),
  h(async (req, res) => {
    const body = z.object(requestTypeFields).partial().parse(req.body);
    const keys = body.required_documents?.map((d) => d.key) ?? [];
    if (new Set(keys).size !== keys.length) throw new HttpError(400, "Each required document needs its own key.");
    const row = await tx(async (db) => {
      const before = (await db.query("select * from request_types where key = $1 for update", [req.params.key])).rows[0];
      if (!before) throw notFound("Request type");
      const next = { ...before, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) };
      const after = (
        await db.query(
          `update request_types set name=$2, validity_months=$3, items=$4, required_documents=$5, default_terms=$6, active=$7
           where key=$1 returning *`,
          [before.key, next.name, next.validity_months, next.items, JSON.stringify(next.required_documents), next.default_terms, next.active],
        )
      ).rows[0];
      await audit(db, req, "update", "request_type", { ref: before.key }, before, after);
      return after;
    });
    res.json(row);
  }),
);

// ================= Lookups (regulatory system settings) =================
export const lookupsRouter = Router();

lookupsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const list = typeof req.query.list === "string" ? req.query.list : "";
    if (list) {
      if (!isLookupList(list)) throw new HttpError(400, "Unknown list.");
      return res.json((await pool.query("select * from lookups where list = $1 order by sort, name", [list])).rows);
    }
    res.json((await pool.query("select list, count(*)::int as count, count(*) filter (where active)::int as active from lookups group by list")).rows);
  }),
);

const lookupFields = {
  name: z.string().trim().min(1).max(200),
  name_ar: optText,
  active: z.boolean().optional(),
  sort: z.number().int().optional(),
};

lookupsRouter.post(
  "/",
  requirePermission("settings:manage"),
  h(async (req, res) => {
    const body = z.object({ list: z.string(), code: z.string().trim().max(60).optional(), ...lookupFields }).parse(req.body);
    if (!isLookupList(body.list)) throw new HttpError(400, "Unknown list.");
    const code = (body.code || body.name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "item";
    const row = await tx(async (db) => {
      const sort = body.sort ?? (await db.query("select coalesce(max(sort),0)+10 as s from lookups where list=$1", [body.list])).rows[0].s;
      const created = await insertRow(db, "lookups", { list: body.list, code, name: body.name, name_ar: body.name_ar ?? null, active: body.active ?? true, sort });
      await audit(db, req, "create", "lookup", { id: created.id, ref: `${body.list}/${code}` }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

lookupsRouter.patch(
  "/:id",
  requirePermission("settings:manage"),
  h(async (req, res) => {
    const body = z.object(lookupFields).partial().parse(req.body);
    const row = await tx(async (db) => {
      const before = (await db.query("select * from lookups where id = $1 for update", [req.params.id])).rows[0];
      if (!before) throw notFound("List entry");
      const next = { ...before, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) };
      const after = (
        await db.query("update lookups set name=$2, name_ar=$3, active=$4, sort=$5 where id=$1 returning *", [before.id, next.name, next.name_ar, next.active, next.sort])
      ).rows[0];
      await audit(db, req, "update", "lookup", { id: before.id, ref: `${before.list}/${before.code}` }, before, after);
      return after;
    });
    res.json(row);
  }),
);

// ================= Notifications inbox =================
export const notificationsRouter = Router();

const DURATION_SQL: Record<string, string> = {
  all: "true",
  today: "n.created_at >= current_date",
  "7d": "n.created_at >= now() - interval '7 days'",
  "30d": "n.created_at >= now() - interval '30 days'",
  older: "n.created_at < now() - interval '30 days'",
};

notificationsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const q = z
      .object({
        category: z.enum(NOTIFICATION_CATEGORIES).optional(),
        status: z.enum(["all", "unread", "read"]).default("all"),
        duration: z.enum(["all", "today", "7d", "30d", "older"]).default("all"),
      })
      .parse(req.query);
    const uid = req.user!.id;
    const visible = "(n.recipient is null or n.recipient = $1)";
    const counts = (
      await pool.query(
        `select n.category, count(*)::int as total, count(*) filter (where r.user_id is null)::int as unread
         from notifications n left join notification_reads r on r.notification_id = n.id and r.user_id = $1
         where ${visible} group by n.category`,
        [uid],
      )
    ).rows;
    const statusSql = q.status === "unread" ? "r.user_id is null" : q.status === "read" ? "r.user_id is not null" : "true";
    const items = (
      await pool.query(
        `select n.*, u.full_name as created_by_name, r.read_at
         from notifications n left join notification_reads r on r.notification_id = n.id and r.user_id = $1
         left join users u on u.id = n.created_by
         where ${visible} and ($2::text is null or n.category = $2) and ${statusSql} and ${DURATION_SQL[q.duration]}
         order by n.created_at desc limit 200`,
        [uid, q.category ?? null],
      )
    ).rows;
    res.json({ counts, items });
  }),
);

notificationsRouter.post(
  "/read-all",
  requireUser,
  h(async (req, res) => {
    const category = typeof req.body?.category === "string" ? req.body.category : null;
    await pool.query(
      `insert into notification_reads (notification_id, user_id)
       select n.id, $1 from notifications n where (n.recipient is null or n.recipient = $1) and ($2::text is null or n.category = $2)
       on conflict do nothing`,
      [req.user!.id, category],
    );
    res.json({ ok: true });
  }),
);

notificationsRouter.post(
  "/:id/read",
  requireUser,
  h(async (req, res) => {
    z.string().uuid().parse(req.params.id);
    await pool.query("insert into notification_reads (notification_id, user_id) values ($1,$2) on conflict do nothing", [req.params.id, req.user!.id]);
    res.json({ ok: true });
  }),
);

// ================= Follow-up actions (import / export / transfer) =================
export const followUpsRouter = Router();

followUpsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const kind = typeof req.query.kind === "string" && (FOLLOW_UP_KINDS as readonly string[]).includes(req.query.kind) ? req.query.kind : null;
    const { rows } = await pool.query(
      `select fa.*, a.ref_no as authorization_ref, a.auth_type, f.name as facility_name, tf.name as to_facility_name,
              u.full_name as created_by_name,
              (select json_agg(json_build_object('id', s.id, 'ref_no', s.ref_no, 'nuclide', s.nuclide, 'kind', s.kind, 'serial_no', s.serial_no) order by s.ref_no)
                 from follow_up_items i join sources s on s.id = i.source_id where i.follow_up_id = fa.id) as items
       from follow_up_actions fa join authorizations a on a.id = fa.authorization_id
       join facilities f on f.id = a.facility_id left join facilities tf on tf.id = a.to_facility_id
       left join users u on u.id = fa.created_by
       where ($1::text is null or fa.kind = $1) order by fa.action_date desc, fa.created_at desc`,
      [kind],
    );
    res.json(rows);
  }),
);

/** Approved, currently valid authorizations a follow-up of this kind can be recorded against. */
followUpsRouter.get(
  "/eligible",
  requireUser,
  h(async (req, res) => {
    const kind = z.enum(FOLLOW_UP_KINDS).parse(req.query.kind);
    const { rows } = await pool.query(
      `select a.id, a.ref_no, a.valid_from, a.valid_until, a.status, a.transfer_type, a.counterpart, f.name as facility_name,
              (select json_agg(json_build_object('id', s.id, 'ref_no', s.ref_no, 'nuclide', s.nuclide, 'kind', s.kind, 'serial_no', s.serial_no) order by s.ref_no)
                 from authorization_sources x join sources s on s.id = x.source_id where x.authorization_id = a.id) as sources
       from authorizations a join facilities f on f.id = a.facility_id
       where a.auth_type = $1 and a.status = 'approved' and (a.valid_until is null or a.valid_until >= current_date)
         and ($2 = 'import' or $2 = 'export' or coalesce(a.transfer_type, 'permanent') = $3)
       order by a.ref_no`,
      [FOLLOW_UP_REQUEST[kind], kind, kind === "temporary_transfer" ? "temporary" : "permanent"],
    );
    res.json(rows);
  }),
);

followUpsRouter.post(
  "/",
  requirePermission("source:write"),
  h(async (req, res) => {
    const body = z
      .object({
        authorization_id: z.string().uuid(),
        kind: z.enum(FOLLOW_UP_KINDS),
        action_date: reqDate,
        reference: optText,
        counterpart: optText,
        notes: optText,
        return_due: optDate,
        source_ids: z.array(z.string().uuid()).min(1, "Select at least one item."),
      })
      .parse(req.body);
    const kind = body.kind as FollowUpKind;
    if (body.action_date > today()) throw new HttpError(400, "The action date cannot be in the future.");
    const created = await tx(async (db) => {
      const a = (await db.query("select * from authorizations where id = $1 for update", [body.authorization_id])).rows[0];
      if (!a) throw notFound("Authorization");
      if (a.auth_type !== FOLLOW_UP_REQUEST[kind]) throw new HttpError(409, `${FOLLOW_UP_LABELS[kind]} needs an authorization of that type.`);
      if (!isValidOn({ status: a.status, validFrom: a.valid_from, validUntil: a.valid_until }, body.action_date)) {
        throw new HttpError(409, `Authorization ${a.ref_no} was not valid on ${body.action_date}.`);
      }
      const covered = new Set(
        (await db.query("select source_id from authorization_sources where authorization_id = $1", [a.id])).rows.map((r) => r.source_id),
      );
      const outside = body.source_ids.filter((s) => !covered.has(s));
      if (outside.length) throw new HttpError(409, "Every item must be covered by the authorization.");
      if (kind.endsWith("transfer") && !a.to_facility_id) throw new HttpError(409, "The transfer authorization has no receiving facility.");
      if (kind === "temporary_transfer" && !(body.return_due ?? a.return_due)) throw new HttpError(400, "A temporary transfer needs a return date.");

      const row = await insertRow(db, "follow_up_actions", {
        ref_no: await nextRef(db, "FUA", true),
        authorization_id: a.id,
        kind,
        action_date: body.action_date,
        reference: body.reference ?? null,
        counterpart: body.counterpart ?? a.counterpart ?? null,
        notes: body.notes ?? null,
        return_due: kind === "temporary_transfer" ? body.return_due ?? a.return_due : null,
        status: kind === "temporary_transfer" ? "open" : "completed",
        created_by: req.user!.id,
      });
      // Each follow-up moves the items in the register: the source history stays the single record of where they are.
      for (const sid of new Set(body.source_ids)) {
        await db.query("insert into follow_up_items (follow_up_id, source_id) values ($1,$2)", [row.id, sid]);
        const status = kind === "export" ? "exported" : "in_use";
        const facility = kind === "export" ? null : kind === "import" ? a.facility_id : a.to_facility_id;
        const note = `${FOLLOW_UP_LABELS[kind]} ${row.ref_no} under ${a.ref_no}${body.reference ? ` (ref. ${body.reference})` : ""}`;
        await db.query(
          "insert into source_history (source_id, status, facility_id, status_date, note, reference, recorded_by) values ($1,$2,$3,$4,$5,$6,$7)",
          [sid, status, facility, body.action_date, note, body.reference ?? null, req.user!.id],
        );
      }
      await audit(db, req, "create", "follow_up", { id: row.id, ref: row.ref_no }, undefined, { ...row, source_ids: body.source_ids, authorization: a.ref_no });
      await notify(db, req, {
        category: "update",
        title: `${FOLLOW_UP_LABELS[kind]} recorded: ${row.ref_no}`,
        body: `${body.source_ids.length} item(s) under ${a.ref_no}.`,
        entity_type: "authorization",
        entity_id: a.id,
        ref: row.ref_no,
      });
      return row;
    });
    res.status(201).json(created);
  }),
);

// A temporary transfer ends when the items come back to the original holder.
followUpsRouter.post(
  "/:id/return",
  requirePermission("source:write"),
  h(async (req, res) => {
    const { returned_on } = z.object({ returned_on: reqDate }).parse(req.body);
    const row = await tx(async (db) => {
      const fa = (await db.query("select * from follow_up_actions where id = $1 for update", [req.params.id])).rows[0];
      if (!fa) throw notFound("Follow-up action");
      if (fa.kind !== "temporary_transfer" || fa.status !== "open") throw new HttpError(409, "Only an open temporary transfer can be closed by a return.");
      if (returned_on < fa.action_date || returned_on > today()) throw new HttpError(400, "The return date must be between the transfer date and today.");
      const a = (await db.query("select ref_no, facility_id from authorizations where id = $1", [fa.authorization_id])).rows[0];
      const items = (await db.query("select source_id from follow_up_items where follow_up_id = $1", [fa.id])).rows;
      for (const it of items) {
        await db.query(
          "insert into source_history (source_id, status, facility_id, status_date, note, recorded_by) values ($1,'in_use',$2,$3,$4,$5)",
          [it.source_id, a.facility_id, returned_on, `Returned from temporary transfer ${fa.ref_no}`, req.user!.id],
        );
      }
      const after = (await db.query("update follow_up_actions set returned_on=$2, status='completed' where id=$1 returning *", [fa.id, returned_on])).rows[0];
      await audit(db, req, "update", "follow_up", { id: fa.id, ref: fa.ref_no }, { status: fa.status }, { status: "completed", returned_on });
      return after;
    });
    res.json(row);
  }),
);

// ================= Departments (facility units with their own RPO) =================
export const departmentsRouter = Router();

const departmentFields = {
  facility_id: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  practice: optText,
  rpo_name: optText,
  rpo_email: z.preprocess((v) => (v === "" ? null : v), z.string().email().nullable().optional()),
  rpo_phone: optText,
  active: z.boolean().optional(),
};

departmentsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const facility = typeof req.query.facility_id === "string" ? req.query.facility_id : null;
    const { rows } = await pool.query(
      `select d.*, f.name as facility_name, f.ref_no as facility_ref,
              (select count(*)::int from sources s where s.department_id = d.id) as item_count
       from departments d join facilities f on f.id = d.facility_id
       where ($1::uuid is null or d.facility_id = $1) order by f.name, d.name`,
      [facility],
    );
    res.json(rows);
  }),
);

departmentsRouter.post(
  "/",
  requirePermission("facility:write"),
  h(async (req, res) => {
    const body = z.object(departmentFields).parse(req.body);
    const row = await tx(async (db) => {
      const created = await insertRow(db, "departments", { ...body, ref_no: await nextRef(db, "DEP"), created_by: req.user!.id });
      await audit(db, req, "create", "department", { id: created.id, ref: created.ref_no }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

departmentsRouter.patch(
  "/:id",
  requirePermission("facility:write"),
  h(async (req, res) => {
    const body = z.object(departmentFields).partial().parse(req.body);
    res.json(await tx((db) => updateRow(db, req, "departments", "department", req.params.id, body)));
  }),
);

// ================= Worker qualifications =================
export const qualificationsRouter = Router();

qualificationsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const kind = typeof req.query.kind === "string" && (QUALIFICATION_KINDS as readonly string[]).includes(req.query.kind) ? req.query.kind : null;
    const worker = typeof req.query.worker_id === "string" ? req.query.worker_id : null;
    const { rows } = await pool.query(
      `select q.*, w.full_name as worker_name, w.ref_no as worker_ref, f.name as facility_name
       from worker_qualifications q join workers w on w.id = q.worker_id left join facilities f on f.id = w.facility_id
       where ($1::text is null or q.kind = $1) and ($2::uuid is null or q.worker_id = $2)
       order by w.full_name, q.obtained_on desc nulls last`,
      [kind, worker],
    );
    res.json(rows);
  }),
);

qualificationsRouter.post(
  "/",
  requirePermission("worker:write"),
  h(async (req, res) => {
    const body = z
      .object({
        worker_id: z.string().uuid(),
        kind: z.enum(QUALIFICATION_KINDS),
        title: z.string().trim().min(2).max(300),
        institution: optText,
        obtained_on: optDate,
        valid_until: optDate,
        notes: optText,
      })
      .parse(req.body);
    if (body.obtained_on && body.valid_until && body.valid_until < body.obtained_on) throw new HttpError(400, "Valid until must be after the date obtained.");
    const row = await tx(async (db) => {
      const w = (await db.query("select ref_no from workers where id = $1", [body.worker_id])).rows[0];
      if (!w) throw notFound("Worker");
      const created = await insertRow(db, "worker_qualifications", { ...body, created_by: req.user!.id });
      await audit(db, req, "create", "worker", { id: body.worker_id, ref: w.ref_no }, undefined, { qualification: created });
      return created;
    });
    res.status(201).json(row);
  }),
);

qualificationsRouter.delete(
  "/:id",
  requirePermission("worker:write"),
  h(async (req, res) => {
    await tx(async (db) => {
      const q = (await db.query("select q.*, w.ref_no from worker_qualifications q join workers w on w.id = q.worker_id where q.id = $1", [req.params.id])).rows[0];
      if (!q) throw notFound("Qualification");
      await db.query("delete from worker_qualifications where id = $1", [q.id]);
      await audit(db, req, "delete", "worker", { id: q.worker_id, ref: q.ref_no }, { qualification: q }, undefined);
    });
    res.json({ ok: true });
  }),
);

// ================= Exposed workers in events =================
export const eventWorkersRouter = Router();

eventWorkersRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => {
    const { rows } = await pool.query(
      `select ew.*, w.full_name as worker_name, w.ref_no as worker_ref, e.ref_no as event_ref, e.event_type, e.occurred_at, e.description
       from event_workers ew join workers w on w.id = ew.worker_id join radiological_events e on e.id = ew.event_id
       order by e.occurred_at desc, w.full_name`,
    );
    res.json(rows);
  }),
);

eventWorkersRouter.post(
  "/",
  requirePermission("event:write"),
  h(async (req, res) => {
    const body = z.object({ event_id: z.string().uuid(), worker_id: z.string().uuid(), dose_msv: optNum, notes: optText }).parse(req.body);
    const row = await tx(async (db) => {
      const e = (await db.query("select ref_no from radiological_events where id = $1", [body.event_id])).rows[0];
      if (!e) throw notFound("Event");
      const created = (
        await db.query(
          `insert into event_workers (event_id, worker_id, dose_msv, notes) values ($1,$2,$3,$4)
           on conflict (event_id, worker_id) do update set dose_msv = excluded.dose_msv, notes = excluded.notes returning *`,
          [body.event_id, body.worker_id, body.dose_msv ?? null, body.notes ?? null],
        )
      ).rows[0];
      await audit(db, req, "update", "event", { id: body.event_id, ref: e.ref_no }, undefined, { exposed_worker: created });
      return created;
    });
    res.status(201).json(row);
  }),
);

eventWorkersRouter.delete(
  "/:eventId/:workerId",
  requirePermission("event:write"),
  h(async (req, res) => {
    await tx(async (db) => {
      const before = (await db.query("delete from event_workers where event_id = $1 and worker_id = $2 returning *", [req.params.eventId, req.params.workerId])).rows[0];
      if (!before) throw notFound("Exposed worker");
      await audit(db, req, "update", "event", { id: req.params.eventId }, { exposed_worker: before }, undefined);
    });
    res.json({ ok: true });
  }),
);

// ================= Statistics =================
export const statisticsRouter = Router();

interface Stat {
  label: string;
  group: string;
  sql: string;
}
export const STATISTICS: Record<string, Stat> = {
  authorizations_by_type: {
    group: "Authorizations",
    label: "Authorizations by type",
    sql: "select rt.name as label, count(a.id)::int as value from request_types rt left join authorizations a on a.auth_type = rt.key group by rt.name, rt.sort order by rt.sort",
  },
  authorizations_by_status: {
    group: "Authorizations",
    label: "Authorizations by status",
    sql: "select initcap(replace(status,'_',' ')) as label, count(*)::int as value from authorizations group by status order by 2 desc",
  },
  authorizations_by_year: {
    group: "Authorizations",
    label: "Applications per year",
    sql: "select extract(year from created_at)::int::text as label, count(*)::int as value from authorizations group by 1 order by 1",
  },
  facilities_by_practice: {
    group: "Facilities",
    label: "Facilities by practice",
    sql: "select coalesce(practice,'Not set') as label, count(*)::int as value from facilities group by 1 order by 2 desc",
  },
  facilities_by_status: {
    group: "Facilities",
    label: "Facilities by status",
    sql: "select initcap(status) as label, count(*)::int as value from facilities group by 1 order by 2 desc",
  },
  sources_by_kind: {
    group: "Inventory",
    label: "Register items by kind",
    sql: "select initcap(kind) as label, count(*)::int as value from sources group by 1 order by 2 desc",
  },
  sources_by_status: {
    group: "Inventory",
    label: "Register items by current status",
    sql: "select initcap(replace(coalesce(c.status,'unknown'),'_',' ')) as label, count(*)::int as value from sources s left join source_current c on c.source_id = s.id group by 1 order by 2 desc",
  },
  sources_by_nuclide: {
    group: "Inventory",
    label: "Radioactive sources by nuclide",
    sql: "select nuclide as label, count(*)::int as value from sources where nuclide is not null group by 1 order by 2 desc",
  },
  workers_by_facility: {
    group: "Workers",
    label: "Occupationally exposed workers by facility",
    sql: "select coalesce(f.name,'No facility') as label, count(w.id)::int as value from workers w left join facilities f on f.id = w.facility_id group by 1 order by 2 desc",
  },
  dose_bands: {
    group: "Workers",
    label: "Workers by annual effective dose (current year)",
    sql: `select band as label, count(*)::int as value from (
            select case when d < 1 then 'Below 1 mSv' when d < 6 then '1 to 6 mSv' when d < 20 then '6 to 20 mSv' else '20 mSv or more' end as band
            from (select worker_id, sum(effective_msv) as d from dose_records where extract(year from period_end) = extract(year from current_date) group by worker_id) x
          ) y group by band order by min(case band when 'Below 1 mSv' then 1 when '1 to 6 mSv' then 2 when '6 to 20 mSv' then 3 else 4 end)`,
  },
  qualifications_by_kind: {
    group: "Workers",
    label: "Worker qualifications by kind",
    sql: "select initcap(replace(kind,'_',' ')) as label, count(*)::int as value from worker_qualifications group by 1 order by 2 desc",
  },
  events_by_type: {
    group: "Events",
    label: "Events by type",
    sql: "select initcap(replace(event_type,'_',' ')) as label, count(*)::int as value from radiological_events group by 1 order by 2 desc",
  },
  security_events_by_year: {
    group: "Events",
    label: "Nuclear security events per year",
    sql: `select extract(year from occurred_at)::int::text as label, count(*)::int as value from radiological_events
          where event_type = any($1) group by 1 order by 1`,
  },
  inspections_by_status: {
    group: "Inspections",
    label: "Inspections by status",
    sql: "select initcap(replace(status,'_',' ')) as label, count(*)::int as value from inspections group by 1 order by 2 desc",
  },
  follow_ups_by_kind: {
    group: "Follow-up actions",
    label: "Follow-up actions by kind",
    sql: "select initcap(replace(kind,'_',' ')) as label, count(*)::int as value from follow_up_actions group by 1 order by 2 desc",
  },
};

statisticsRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => res.json(Object.entries(STATISTICS).map(([key, s]) => ({ key, label: s.label, group: s.group })))),
);

statisticsRouter.get(
  "/:key",
  requireUser,
  h(async (req, res) => {
    const s = STATISTICS[req.params.key];
    if (!s) throw notFound("Statistic");
    const params = s.sql.includes("$1") ? [SECURITY_EVENT_TYPES] : [];
    const { rows } = await pool.query(s.sql, params);
    res.json({ key: req.params.key, label: s.label, group: s.group, rows });
  }),
);

