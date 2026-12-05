import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  canDerive,
  can,
  checkTransition,
  currentStep,
  effectiveStatus,
  missingDocuments,
  stepProgress,
  submitBlocker,
  unverifiedDocuments,
  type AuthAction,
  type RequiredDocument,
  type StepInput,
} from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx, type Db } from "../db";
import { h, HttpError, notFound, optDate, optText, optUuid, today } from "../http";
import { notify } from "../notify";
import { authorizationLetter } from "../letters";

export const authorizationsRouter = Router();

const SELECT = `
  select a.*, f.name as facility_name, f.ref_no as facility_ref,
         o.full_name as assigned_officer_name, d.full_name as decided_by_name, c.full_name as created_by_name,
         p.ref_no as parent_ref, rt.name as type_name, rt.grp as type_group, tf.name as to_facility_name
  from authorizations a
  join request_types rt on rt.key = a.auth_type
  left join facilities tf on tf.id = a.to_facility_id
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
  auth_type: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
  practice: optText,
  scope: optText,
  conditions: optText,
  valid_from: optDate,
  valid_until: optDate,
  assigned_officer: optUuid,
  source_ids: z.array(z.string().uuid()).optional(),
  worker_ids: z.array(z.string().uuid()).optional(),
  to_facility_id: optUuid,
  transfer_type: z.preprocess((v) => (v === "" ? null : v), z.enum(["permanent", "temporary"]).nullable().optional()),
  counterpart: optText,
  return_due: optDate,
};

async function requestType(db: Db, key: string) {
  const rt = (await db.query("select * from request_types where key = $1", [key])).rows[0];
  if (!rt) throw new HttpError(400, "Unknown authorization type.");
  return rt as { key: string; name: string; prefix: string; items: string[]; required_documents: RequiredDocument[]; default_terms: string | null; validity_months: number | null; active: boolean };
}

async function setWorkers(db: Db, authorizationId: string, workerIds: string[]) {
  await db.query("delete from authorization_workers where authorization_id = $1", [authorizationId]);
  for (const wid of new Set(workerIds)) {
    await db.query("insert into authorization_workers (authorization_id, worker_id) values ($1, $2)", [authorizationId, wid]);
  }
}

/** Everything the seven-step workflow needs to know about one application. */
async function stepInput(db: Db, a: any): Promise<{ input: StepInput; missing: RequiredDocument[]; unverified: RequiredDocument[] }> {
  const rt = await requestType(db, a.auth_type);
  const [docs, items, assignments, generated] = await Promise.all([
    db.query("select requirement_key, review_status from documents where entity_type = 'authorization' and entity_id = $1", [a.id]),
    db.query(
      `select (select count(*) from authorization_sources where authorization_id = $1) + (select count(*) from authorization_workers where authorization_id = $1) as n`,
      [a.id],
    ),
    db.query("select step from authorization_assignments where authorization_id = $1", [a.id]),
    db.query("select count(*)::int as n from generated_documents where authorization_id = $1", [a.id]),
  ]);
  const missing = missingDocuments(rt.required_documents, docs.rows);
  const unverified = unverifiedDocuments(rt.required_documents, docs.rows);
  return {
    missing,
    unverified,
    input: {
      status: a.status,
      hasPractice: !!a.practice,
      needsItems: rt.items.length > 0,
      itemCount: Number(items.rows[0].n),
      missingDocs: missing.length,
      unverifiedDocs: unverified.length,
      hasTerms: !!(a.conditions || a.scope),
      hasVerifier: assignments.rows.some((r) => r.step === "verification"),
      hasDecider: assignments.rows.some((r) => r.step === "decision"),
      generatedCount: generated.rows[0].n,
    },
  };
}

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
    const type = typeof req.query.type === "string" && req.query.type ? req.query.type : null;
    const group = typeof req.query.group === "string" && req.query.group ? req.query.group : null;
    const facility = typeof req.query.facility_id === "string" && req.query.facility_id ? req.query.facility_id : null;
    const { rows } = await pool.query(
      `${SELECT} where ($1 = '' or a.ref_no ilike '%' || $1 || '%' or f.name ilike '%' || $1 || '%')
         and ($2::text is null or a.auth_type = $2) and ($3::text is null or rt.grp = $3) and ($4::uuid is null or a.facility_id = $4)
       order by a.created_at desc`,
      [q, type, group, facility],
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
    const id = req.params.id;
    const [workers, assignments, documents, generated, followUps, licences, rt, steps] = await Promise.all([
      pool.query(
        `select w.id, w.ref_no, w.full_name, w.occupation, w.classification from authorization_workers x join workers w on w.id = x.worker_id
         where x.authorization_id = $1 order by w.full_name`,
        [id],
      ),
      pool.query(
        `select x.*, u.full_name as assignee_name, b.full_name as assigned_by_name from authorization_assignments x
         join users u on u.id = x.assignee left join users b on b.id = x.assigned_by where x.authorization_id = $1 order by x.assigned_at`,
        [id],
      ),
      pool.query(
        `select d.id, d.filename, d.extension, d.size_bytes, d.created_at, d.requirement_key, d.review_status, d.review_note, d.reviewed_at,
                u.full_name as uploaded_by_name, r.full_name as reviewed_by_name
         from documents d left join users u on u.id = d.uploaded_by left join users r on r.id = d.reviewed_by
         where d.entity_type = 'authorization' and d.entity_id = $1 order by d.created_at desc`,
        [id],
      ),
      pool.query(
        `select g.id, g.kind, g.filename, g.sha256, g.created_at, u.full_name as created_by_name from generated_documents g
         left join users u on u.id = g.created_by where g.authorization_id = $1 order by g.created_at desc`,
        [id],
      ),
      pool.query("select id, ref_no, kind, action_date, status, return_due, returned_on from follow_up_actions where authorization_id = $1 order by action_date desc", [id]),
      pool.query(
        `select a.id, a.ref_no, a.auth_type, rt.name as type_name, a.valid_from, a.valid_until, a.status from authorizations a
         join request_types rt on rt.key = a.auth_type
         where a.facility_id = $1 and a.status in ('approved','suspended') and a.id <> $2 order by a.valid_until nulls last`,
        [row.facility_id, id],
      ),
      requestType(pool, row.auth_type),
      stepInput(pool, row),
    ]);
    const hasOpenChild = children.rows.some((c) => ["draft", "submitted", "under_review"].includes(c.status));
    res.json({
      ...withEffective(row),
      sources: sources.rows,
      events: events.rows,
      children: children.rows,
      has_open_child: hasOpenChild,
      workers: workers.rows,
      assignments: assignments.rows,
      documents: documents.rows,
      generated: generated.rows,
      follow_ups: followUps.rows,
      facility_licences: licences.rows,
      request_type: rt,
      progress: stepProgress(steps.input),
      current_step: currentStep(steps.input),
      submit_blocker: row.status === "draft" ? submitBlocker(steps.input, steps.missing.map((m) => m.label)) : null,
      missing_documents: steps.missing,
      unverified_documents: steps.unverified,
    });
  }),
);

authorizationsRouter.post(
  "/",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const { source_ids = [], worker_ids = [], ...body } = z.object(fields).parse(req.body);
    const created = await tx(async (db) => {
      const rt = await requestType(db, body.auth_type);
      if (!rt.active) throw new HttpError(400, `${rt.name} is not offered at the moment.`);
      const row = await insertRow(db, "authorizations", {
        ...body,
        conditions: body.conditions ?? rt.default_terms ?? null,
        ref_no: await nextRef(db, rt.prefix, true),
        status: "draft",
        created_by: req.user!.id,
      });
      await setSources(db, row.id, source_ids);
      await setWorkers(db, row.id, worker_ids);
      await db.query(
        "insert into authorization_events (authorization_id, action, from_status, to_status, actor) values ($1,'create',null,'draft',$2)",
        [row.id, req.user!.id],
      );
      await audit(db, req, "create", "authorization", { id: row.id, ref: row.ref_no }, undefined, { ...row, source_ids, worker_ids });
      return row;
    });
    res.status(201).json(created);
  }),
);

authorizationsRouter.patch(
  "/:id",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const { source_ids, worker_ids, ...body } = z.object(fields).partial().parse(req.body);
    const updated = await tx(async (db) => {
      const current = (await db.query("select status from authorizations where id = $1 for update", [req.params.id])).rows[0];
      if (!current) throw notFound("Authorization");
      // Terms are fixed once a decision is taken; later changes need a new application (amendment).
      if (!["draft", "submitted", "under_review"].includes(current.status)) {
        throw new HttpError(409, `An authorization that is ${current.status} can no longer be edited.`);
      }
      if (body.auth_type) await requestType(db, body.auth_type);
      const row = await updateRow(db, req, "authorizations", "authorization", req.params.id, body);
      if (worker_ids) {
        await setWorkers(db, row.id, worker_ids);
        await audit(db, req, "update", "authorization", { id: row.id, ref: row.ref_no }, undefined, { worker_ids });
      }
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
      // The seven-step workflow: an application is complete before it is submitted, and verified before it is approved.
      if (body.action === "submit") {
        const s = await stepInput(db, current);
        const blocker = submitBlocker(s.input, s.missing.map((m) => m.label));
        if (blocker) throw new HttpError(409, blocker);
      }
      if (body.action === "approve") {
        const s = await stepInput(db, current);
        if (s.unverified.length) throw new HttpError(409, `Verify the required documents first: ${s.unverified.map((m) => m.label).join(", ")}.`);
      }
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
      // Notifications for the dashboard inbox.
      const typeName = (await requestType(db, current.auth_type)).name;
      const base = { entity_type: "authorization", entity_id: current.id, ref: current.ref_no };
      if (body.action === "submit") {
        await notify(db, req, { ...base, category: current.request_kind === "renewal" ? "renewal" : current.request_kind === "amendment" ? "amendment" : "validation", title: `${typeName} ${current.ref_no} submitted for validation` });
      } else if (body.action === "withdraw") {
        await notify(db, req, { ...base, category: "withdrawal", title: `${current.ref_no} withdrawn`, body: body.comment ?? null });
      } else if (["approve", "reject", "suspend", "reinstate", "revoke", "return_to_applicant"].includes(body.action)) {
        await notify(db, req, { ...base, category: "update", title: `${current.ref_no}: ${check.to.replace("_", " ")}`, body: body.comment ?? null });
      }
      if (["start_review"].includes(body.action)) {
        await db.query("update authorization_assignments set status='done', completed_at=now() where authorization_id=$1 and step='verification' and status='pending' and assignee=$2", [current.id, req.user!.id]);
      }
      if (["approve", "reject"].includes(body.action)) {
        await db.query("update authorization_assignments set status='done', completed_at=now() where authorization_id=$1 and status='pending'", [current.id]);
      }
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
      const rt = await requestType(db, parent.auth_type);
      const child = await insertRow(db, "authorizations", {
        ref_no: await nextRef(db, rt.prefix, true),
        trigger: kind,
        to_facility_id: parent.to_facility_id,
        transfer_type: parent.transfer_type,
        counterpart: parent.counterpart,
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
        "insert into authorization_workers (authorization_id, worker_id) select $1, worker_id from authorization_workers where authorization_id = $2",
        [child.id, parent.id],
      );
      await notify(db, req, {
        category: kind,
        title: `${kind === "renewal" ? "Renewal" : "Amendment"} request ${child.ref_no} opened for ${parent.ref_no}`,
        entity_type: "authorization",
        entity_id: child.id,
        ref: child.ref_no,
      });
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

// ---------- Workflow assignment ----------
authorizationsRouter.post(
  "/:id/assignments",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const body = z.object({ step: z.enum(["verification", "decision"]), assignee: z.string().uuid(), due_date: optDate, note: optText }).parse(req.body);
    const row = await tx(async (db) => {
      const a = (await db.query("select id, ref_no, status, created_by from authorizations where id = $1 for update", [req.params.id])).rows[0];
      if (!a) throw notFound("Authorization");
      if (!["draft", "submitted", "under_review"].includes(a.status)) throw new HttpError(409, "Assignments can only change before the decision.");
      const user = (await db.query(
        "select u.id, u.full_name, r.permissions as perms from users u join roles r on r.key = u.role where u.id = $1 and u.active",
        [body.assignee],
      )).rows[0];
      if (!user) throw new HttpError(400, "The assignee is not an active user.");
      const needed = body.step === "decision" ? "authorization:decide" : "authorization:write";
      if (!user.perms.includes(needed)) throw new HttpError(400, `${user.full_name} cannot ${body.step === "decision" ? "decide on" : "verify"} authorizations.`);
      if (body.step === "decision" && user.id === a.created_by) throw new HttpError(400, "The person who prepared the application cannot take the decision (four-eyes rule).");
      // One open assignment per step: a new one replaces the pending one.
      await db.query("delete from authorization_assignments where authorization_id = $1 and step = $2 and status = 'pending'", [a.id, body.step]);
      const created = await insertRow(db, "authorization_assignments", { authorization_id: a.id, ...body, assigned_by: req.user!.id });
      await audit(db, req, "update", "authorization", { id: a.id, ref: a.ref_no }, undefined, { assignment: { step: body.step, assignee: user.full_name, due_date: body.due_date ?? null } });
      await notify(db, req, {
        category: "validation",
        title: `${a.ref_no} assigned to you for ${body.step}`,
        body: body.note ?? null,
        entity_type: "authorization",
        entity_id: a.id,
        ref: a.ref_no,
        recipient: user.id,
      });
      return created;
    });
    res.status(201).json(row);
  }),
);

// ---------- Verification of uploaded documents ----------
authorizationsRouter.post(
  "/:id/documents/:docId/review",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const body = z.object({ review_status: z.enum(["verified", "rejected"]), review_note: optText }).parse(req.body);
    if (body.review_status === "rejected" && !body.review_note) throw new HttpError(400, "Say why the document is rejected.");
    const row = await tx(async (db) => {
      const a = (await db.query("select id, ref_no, status, created_by from authorizations where id = $1", [req.params.id])).rows[0];
      if (!a) throw notFound("Authorization");
      if (!["submitted", "under_review"].includes(a.status)) throw new HttpError(409, "Documents are verified while the application is submitted or under review.");
      if (a.created_by === req.user!.id) throw new HttpError(409, "The person who prepared the application cannot verify its documents.");
      const before = (await db.query("select id, filename, review_status from documents where id = $1 and entity_type = 'authorization' and entity_id = $2", [req.params.docId, a.id])).rows[0];
      if (!before) throw notFound("Document");
      const after = (
        await db.query(
          "update documents set review_status=$2, review_note=$3, reviewed_by=$4, reviewed_at=now() where id=$1 returning id, filename, requirement_key, review_status, review_note, reviewed_at",
          [before.id, body.review_status, body.review_note ?? null, req.user!.id],
        )
      ).rows[0];
      await audit(db, req, "update", "authorization", { id: a.id, ref: a.ref_no }, { document: before }, { document: after });
      if (body.review_status === "rejected") {
        await notify(db, req, { category: "update", title: `${a.ref_no}: document rejected (${before.filename})`, body: body.review_note ?? null, entity_type: "authorization", entity_id: a.id, ref: a.ref_no, recipient: a.created_by });
      }
      return after;
    });
    res.json(row);
  }),
);

// ---------- Generate the authorization (or rejection) letter ----------
authorizationsRouter.post(
  "/:id/generate",
  requirePermission("authorization:write"),
  h(async (req, res) => {
    const row = await tx(async (db) => {
      const a = (await db.query(`${SELECT} where a.id = $1`, [req.params.id])).rows[0];
      if (!a) throw notFound("Authorization");
      if (!["approved", "rejected"].includes(a.status)) throw new HttpError(409, "A letter is generated after the decision (approved or rejected).");
      const kind = a.status === "approved" ? "authorization_letter" : "rejection_letter";
      const [sources, workers, lastEvent] = await Promise.all([
        db.query(`select s.ref_no, s.kind, s.nuclide, s.activity_tbq, s.serial_no, s.model from authorization_sources x join sources s on s.id = x.source_id where x.authorization_id = $1 order by s.ref_no`, [a.id]),
        db.query(`select w.ref_no, w.full_name, w.occupation from authorization_workers x join workers w on w.id = x.worker_id where x.authorization_id = $1 order by w.full_name`, [a.id]),
        db.query(`select comment from authorization_events where authorization_id = $1 and action in ('approve','reject') order by created_at desc limit 1`, [a.id]),
      ]);
      const content = await authorizationLetter({ a, kind, sources: sources.rows, workers: workers.rows, reason: lastEvent.rows[0]?.comment ?? null });
      const sha256 = createHash("sha256").update(content).digest("hex");
      const filename = `${a.ref_no}-${kind === "authorization_letter" ? "authorization" : "rejection"}-letter.pdf`;
      const created = (
        await db.query(
          "insert into generated_documents (authorization_id, kind, filename, sha256, content, created_by) values ($1,$2,$3,$4,$5,$6) returning id, kind, filename, sha256, created_at",
          [a.id, kind, filename, sha256, content, req.user!.id],
        )
      ).rows[0];
      await audit(db, req, "create", "authorization", { id: a.id, ref: a.ref_no }, undefined, { generated_document: created });
      return created;
    });
    res.status(201).json(row);
  }),
);

authorizationsRouter.get(
  "/:id/generated/:docId",
  requireUser,
  h(async (req, res) => {
    const { rows } = await pool.query("select filename, content from generated_documents where id = $1 and authorization_id = $2", [req.params.docId, req.params.id]);
    if (!rows[0]) throw notFound("Generated document");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${rows[0].filename}"`);
    res.send(rows[0].content);
  }),
);
