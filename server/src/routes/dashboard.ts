import { Router } from "express";
import { assessSource } from "@radreg/shared";
import { requirePermission, requireUser } from "../auth";
import { pool } from "../db";
import { h, today } from "../http";

export const dashboardRouter = Router();
export const auditRouter = Router();

dashboardRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => {
    const t = today();
    const [counts, expiring, pending, upcoming, overdueFindings, outOfControl, activeSources] = await Promise.all([
      pool.query(`select
          (select count(*)::int from facilities where status = 'in_operation') as facilities,
          (select count(*)::int from source_current where status not in ('exported','disposed','transferred')) as sources,
          (select count(*)::int from authorizations where status = 'approved' and (valid_until is null or valid_until >= $1)) as valid_authorizations,
          (select count(*)::int from inspections where status = 'completed' and conducted_date >= ($1::date - interval '12 months')) as inspections_12m,
          (select count(*)::int from enforcement_actions where status in ('open','escalated')) as open_enforcement`, [t]),
      pool.query(
        `select a.id, a.ref_no, a.auth_type, a.valid_until, f.name as facility_name
         from authorizations a join facilities f on f.id = a.facility_id
         where a.status = 'approved' and a.valid_until between $1::date - interval '30 days' and $1::date + interval '90 days'
         order by a.valid_until`, [t]),
      pool.query(
        `select a.id, a.ref_no, a.auth_type, a.status, a.created_at, f.name as facility_name
         from authorizations a join facilities f on f.id = a.facility_id
         where a.status in ('submitted','under_review') order by a.created_at`),
      pool.query(
        `select i.id, i.ref_no, i.inspection_type, i.scheduled_date, f.name as facility_name, u.full_name as lead_inspector_name
         from inspections i join facilities f on f.id = i.facility_id left join users u on u.id = i.lead_inspector
         where i.status in ('planned','in_progress') order by i.scheduled_date limit 10`),
      pool.query(
        `select x.id, x.severity, x.description, x.due_date, i.id as inspection_id, i.ref_no as inspection_ref, f.name as facility_name
         from findings x join inspections i on i.id = x.inspection_id join facilities f on f.id = i.facility_id
         where x.status = 'open' and x.due_date < $1 order by x.due_date`, [t]),
      pool.query(
        `select s.id, s.ref_no, s.nuclide, c.status, c.status_date
         from sources s join source_current c on c.source_id = s.id where c.status in ('lost','stolen') order by c.status_date desc`),
      pool.query(
        `select s.nuclide, s.activity_tbq, s.reference_date from sources s join source_current c on c.source_id = s.id
         where c.status not in ('exported','disposed','transferred') and s.kind <> 'generator'`),
    ]);
    const byCategory: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, unassessed: 0 };
    for (const s of activeSources.rows) {
      const a = assessSource(s.nuclide, s.activity_tbq, s.reference_date, t);
      byCategory[a ? String(a.category) : "unassessed"] += 1;
    }
    res.json({
      counts: counts.rows[0],
      expiring: expiring.rows,
      pending: pending.rows,
      upcoming: upcoming.rows,
      overdueFindings: overdueFindings.rows,
      outOfControl: outOfControl.rows,
      byCategory,
    });
  }),
);

auditRouter.get(
  "/",
  requirePermission("audit:read"),
  h(async (req, res) => {
    const entityType = typeof req.query.entity_type === "string" ? req.query.entity_type : "";
    const entityId = typeof req.query.entity_id === "string" ? req.query.entity_id : "";
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    const { rows } = await pool.query(
      `select * from audit_log
       where ($1 = '' or entity_type = $1) and ($2 = '' or entity_id = $2)
       order by at desc, id desc limit $3`,
      [entityType, entityId, limit],
    );
    res.json(rows);
  }),
);
