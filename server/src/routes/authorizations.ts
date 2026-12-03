import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { AUTH_TYPES, canDerive, can, checkTransition, effectiveStatus, type AuthAction } from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx, type Db } from "../db";
import { h, HttpError, notFound, optDate, optText, optUuid, today } from "../http";

export const authorizationsRouter = Router();

const SELECT = `
  select a.*, f.name as facility_name, f.ref_no as facility_ref,
         o.full_name as assigned_officer_name, d.full_name as decided_by_name, c.full_name as created_by_name,
         p.ref_no as parent_ref
  from authorizations a
  left join authorizations p on p.id = a.parent_id
  join facilities f on f.id = a.facility_id
  left join users o on o.id = a.assigned_officer
  left join users d on d.id = a.decided_by
  left join users c on c.id = a.created_by`;

const withEffective = <T extends { status: any; valid_until: string | null }>(row: T) => ({
  ...row,
  effective_status: effectiveStatus(row.status, row.valid_until, today()),
});

const fields = {
  facility_id: z.string().uuid(),
  auth_type: z.enum(AUTH_TYPES),
  practice: optText,
  scope: optText,
  conditions: optText,
  valid_from: optDate,
  valid_until: optDate,
  assigned_officer: optUuid,
  source_ids: z.array(z.string().uuid()).optional(),
};

async function setSources(db: Db, authorizationId: string, sourceIds: string[]) {
  await db.query("delete from authorization_sources where authorization_id = $1", [authorizationId]);
  for (const sid of new Set(sourceIds)) {
    await db.query("insert into authorization_sources (authorization_id, source_id) values ($1, $2)", [authorizationId, sid]);
  }
}

authorizationsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const { rows } = await pool.query(
      `${SELECT} where ($1 = '' or a.ref_no ilike '%' || $1 || '%' or f.name ilike '%' || $1 || '%')
       order by a.created_at desc`,
      [q],
    );
    res.json(rows.map(withEffective));
  }),
);

authorizationsRouter.get(
  "/:id",
  requireUser,
  h(async (req, res) => {
    const row = (await pool.query(`${SELECT} where a.id = $1`, [req.params.id])).rows[0];
    if (!row) throw notFound("Authorization");
    const [sources, events, children] = await Promise.all([
      pool.query(
        `select s.id, s.ref_no, s.kind, s.nuclide, s.activity_tbq, s.serial_no
         from authorization_sources x join sources s on s.id = x.source_id where x.authorization_id = $1 order by s.ref_no`,
        [req.params.id],
      ),
      pool.query(
        `select e.*, u.full_name as actor_name from authorization_events e left join users u on u.id = e.actor
         where e.authorization_id = $1 order by e.created_at`,
        [req.params.id],
      ),
      pool.query("select id, ref_no, request_kind, status, created_at from authorizations where parent_id = $1 order by created_at", [req.params.id]),
    ]);
    const hasOpenChild = children.rows.some((c) => ["draft", "submitted", "under_review"].includes(c.status));
    res.json({ ...withEffective(row), sources: sources.rows, events: events.rows, children: children.rows, has_open_child: hasOpenChild });
  }),
);

authorizationsRouter.post(
  "/",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const { source_ids = [], ...body } = z.object(fields).parse(req.body);
    const created = await tx(async (db) => {
      const prefix = body.auth_type === "import" ? "IMP" : body.auth_type === "export" ? "EXP" : "AUTH";
      const row = await insertRow(db, "authorizations", {
        ...body,
        ref_no: await nextRef(db, prefix, true),
        status: "draft",
        created_by: req.user!.id,
      });
      await setSources(db, row.id, source_ids);
      await db.query(
        "insert into authorization_events (authorization_id, action, from_status, to_status, actor) values ($1,'create',null,'draft',$2)",
        [row.id, req.user!.id],
      );
      await audit(db, req, "create", "authorization", { id: row.id, ref: row.ref_no }, undefined, { ...row, source_ids });
      return row;
    });
    res.status(201).json(created);
  }),
);

authorizationsRouter.patch(
  "/:id",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const { source_ids, ...body } = z.object(fields).partial().parse(req.body);
    const updated = await tx(async (db) => {
      const current = (await db.query("select status from authorizations where id = $1 for update", [req.params.id])).rows[0];
      if (!current) throw notFound("Authorization");
      // Terms are fixed once a decision is taken; later changes need a new application (amendment).
      if (!["draft", "submitted", "under_review"].includes(current.status)) {
        throw new HttpError(409, `An authorization that is ${current.status} can no longer be edited.`);
      }
      const row = await updateRow(db, req, "authorizations", "authorization", req.params.id, body);
      if (source_ids) {
        await setSources(db, row.id, source_ids);
        await audit(db, req, "update", "authorization", { id: row.id, ref: row.ref_no }, undefined, { source_ids });
      }
      return row;
    });
    res.json(updated);
  }),
);

authorizationsRouter.post(
  "/:id/transition",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const body = z
      .object({
        action: z.enum(["submit", "start_review", "return_to_applicant", "approve", "reject", "withdraw", "suspend", "reinstate", "revoke"]),
        comment: optText,
        valid_from: optDate,
        valid_until: optDate,
      })
      .parse(req.body);
    const result = await tx(async (db) => {
      const current = (await db.query("select * from authorizations where id = $1 for update", [req.params.id])).rows[0];
      if (!current) throw notFound("Authorization");
      const validFrom = body.valid_from ?? current.valid_from;
      const validUntil = body.valid_until ?? current.valid_until;
      const check = checkTransition(body.action as AuthAction, {
        status: current.status,
        createdBy: current.created_by,
        actorId: req.user!.id,
        canWrite: can(req.user!.permissions, "authorization:write"),
        canDecide: can(req.user!.permissions, "authorization:decide"),
        validFrom,
        validUntil,
        comment: body.comment,
      });
      if (!check.ok) throw new HttpError(409, check.reason);
      const isDecision = ["approve", "reject", "suspend", "reinstate", "revoke"].includes(body.action);
      const updated = (
        await db.query(
          `update authorizations set status = $2, valid_from = $3, valid_until = $4,
             decided_by = case when $5 then $6::uuid else decided_by end,
             decided_at = case when $5 then now() else decided_at end,
             updated_at = now()
           where id = $1 returning *`,
          [current.id, check.to, validFrom, validUntil, isDecision, req.user!.id],
        )
      ).rows[0];
      await db.query(
        "insert into authorization_events (authorization_id, action, from_status, to_status, comment, actor) values ($1,$2,$3,$4,$5,$6)",
        [current.id, body.action, current.status, check.to, body.comment ?? null, req.user!.id],
      );
      if (body.action === "approve") {
        if (!current.verification_code) {
          await db.query("update authorizations set verification_code = $2 where id = $1", [current.id, randomBytes(12).toString("base64url")]);
        }
        // An approved renewal or amendment replaces the licence it was derived from.
        if (current.parent_id) {
          const parent = (await db.query("select id, ref_no, status from authorizations where id = $1 for update", [current.parent_id])).rows[0];
          if (parent && ["approved", "suspended"].includes(parent.status)) {
            await db.query("update authorizations set status = 'superseded', updated_at = now() where id = $1", [parent.id]);
            const note = `Replaced by ${current.ref_no} (${current.request_kind})`;
            await db.query(
              "insert into authorization_events (authorization_id, action, from_status, to_status, comment, actor) values ($1,'supersede',$2,'superseded',$3,$4)",
              [parent.id, parent.status, note, req.user!.id],
            );
            await audit(db, req, "transition", "authorization", { id: parent.id, ref: parent.ref_no }, { status: parent.status }, { status: "superseded", replaced_by: current.ref_no });
          }
        }
      }
      await audit(
        db,
        req,
        "transition",
        "authorization",
        { id: current.id, ref: current.ref_no },
        { status: current.status },
        { status: check.to, action: body.action, comment: body.comment ?? null, valid_from: validFrom, valid_until: validUntil },
      );
      return updated;
    });
    res.json(result);
  }),
);

// Renewal or amendment: a new draft application linked to the licence it will replace.
authorizationsRouter.post(
  "/:id/derive",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const { kind } = z.object({ kind: z.enum(["renewal", "amendment"]) }).parse(req.body);
    const created = await tx(async (db) => {
      const parent = (await db.query("select * from authorizations where id = $1 for update", [req.params.id])).rows[0];
      if (!parent) throw notFound("Authorization");
      const open = await db.query(
        "select 1 from authorizations where parent_id = $1 and status in ('draft','submitted','under_review')",
        [parent.id],
      );
      const check = canDerive(kind, parent.status, !!open.rowCount);
      if (!check.ok) throw new HttpError(409, check.reason);
      const prefix = parent.auth_type === "import" ? "IMP" : parent.auth_type === "export" ? "EXP" : "AUTH";
      const child = await insertRow(db, "authorizations", {
        ref_no: await nextRef(db, prefix, true),
        facility_id: parent.facility_id,
        auth_type: parent.auth_type,
        practice: parent.practice,
        scope: parent.scope,
        conditions: parent.conditions,
        // A renewal continues from the current end date; an amendment keeps the same validity until reviewed.
        valid_from: kind === "renewal" ? parent.valid_until : parent.valid_from,
        valid_until: kind === "renewal" ? null : parent.valid_until,
        assigned_officer: parent.assigned_officer,
        status: "draft",
        request_kind: kind,
        parent_id: parent.id,
        created_by: req.user!.id,
      });
      await db.query(
        "insert into authorization_sources (authorization_id, source_id) select $1, source_id from authorization_sources where authorization_id = $2",
        [child.id, parent.id],
      );
      await db.query(
        "insert into authorization_events (authorization_id, action, from_status, to_status, comment, actor) values ($1,'create',null,'draft',$2,$3)",
        [child.id, `${kind === "renewal" ? "Renewal" : "Amendment"} of ${parent.ref_no}`, req.user!.id],
      );
      await audit(db, req, "create", "authorization", { id: child.id, ref: child.ref_no }, undefined, { ...child, derived_from: parent.ref_no });
      return child;
    });
    res.status(201).json(created);
  }),
);
