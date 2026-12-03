import { Router } from "express";
import { DOSE_LIMITS } from "@radreg/shared";
import { requirePermission, requireUser } from "../auth";
import { pool } from "../db";
import { h, today } from "../http";
import { inspectionProgramme } from "./inspections";
import { SOURCE_SELECT, withAssessment } from "./sources";
import { annualSummary } from "./workers";

export const dashboardRouter = Router();
export const auditRouter = Router();

const INACTIVE = "('exported','disposed','transferred','decommissioned')";

export interface Alert {
  level: "critical" | "warning" | "info";
  kind: string;
  message: string;
  link: string;
  ref: string;
}

/** Everything that needs attention now, most urgent first. Computed on request, never stored. */
export async function computeAlerts(): Promise<Alert[]> {
  const t = today();
  const year = Number(t.slice(0, 4));
  const [sources, licensed, expiring, events, workers, programme] = await Promise.all([
    pool.query(`${SOURCE_SELECT} where c.status not in ${INACTIVE}`),
    pool.query(
      `select distinct x.source_id from authorization_sources x join authorizations a on a.id = x.authorization_id
       where a.status = 'approved' and (a.valid_until is null or a.valid_until >= $1)`,
      [t],
    ),
    pool.query(
      `select a.id, a.ref_no, a.valid_until, f.name as facility_name from authorizations a join facilities f on f.id = a.facility_id
       where a.status = 'approved' and a.valid_until <= $1::date + interval '60 days' order by a.valid_until`,
      [t],
    ),
    pool.query("select id, ref_no, event_type, severity from radiological_events where status <> 'closed' and severity = 'high' order by occurred_at desc"),
    pool.query("select id, ref_no, full_name from workers where active"),
    inspectionProgramme(),
  ]);
  const alerts: Alert[] = [];
  const licensedSet = new Set(licensed.rows.map((r) => r.source_id));
  for (const s of sources.rows.map(withAssessment)) {
    const link = `/sources/${s.id}`;
    if (s.current_status === "lost" || s.current_status === "stolen") {
      alerts.push({ level: "critical", kind: "out_of_control", ref: s.ref_no, link, message: `${s.ref_no} is reported ${s.current_status}.` });
    } else if (s.category != null && s.category <= 3 && !licensedSet.has(s.id)) {
      alerts.push({ level: "critical", kind: "unlicensed", ref: s.ref_no, link, message: `${s.ref_no} (Category ${s.category}) is not covered by a valid licence.` });
    }
    if (s.calibration_due && s.calibration_due <= t) {
      alerts.push({ level: "warning", kind: "calibration", ref: s.ref_no, link, message: `${s.ref_no} calibration was due on ${s.calibration_due}.` });
    }
  }
  for (const a of expiring.rows) {
    const expired = a.valid_until < t;
    alerts.push({
      level: expired ? "critical" : "warning",
      kind: "licence_expiry",
      ref: a.ref_no,
      link: `/authorizations/${a.id}`,
      message: expired ? `Licence ${a.ref_no} (${a.facility_name}) expired on ${a.valid_until}.` : `Licence ${a.ref_no} (${a.facility_name}) expires on ${a.valid_until}.`,
    });
  }
  for (const e of events.rows) {
    alerts.push({ level: "critical", kind: "event", ref: e.ref_no, link: `/events/${e.id}`, message: `High-severity event ${e.ref_no} (${e.event_type.replace(/_/g, " ")}) is still open.` });
  }
  const summary = await annualSummary(year);
  for (const w of workers.rows) {
    const d = summary.get(w.id);
    if (!d || d.level === "normal") continue;
    const above = d.level !== "investigation";
    alerts.push({
      level: above ? "critical" : "warning",
      kind: "dose",
      ref: w.ref_no,
      link: `/workers/${w.id}`,
      message: above
        ? `${w.full_name} exceeds a dose limit in ${year} (${d.effective.toFixed(1)} mSv effective).`
        : `${w.full_name} passed the ${DOSE_LIMITS.investigationYear} mSv investigation level in ${year} (${d.effective.toFixed(1)} mSv).`,
    });
  }
  for (const p of programme) {
    if (p.overdue && !p.planned_date) {
      alerts.push({ level: "warning", kind: "inspection_due", ref: p.facility_ref, link: `/facilities/${p.facility_id}`, message: `${p.facility_name} was due for inspection on ${p.next_due} and none is planned.` });
    }
  }
  const order = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}

dashboardRouter.get(
  "/",
  requireUser,
  h(async (_req, res) => {
    const t = today();
    const [counts, expiring, pending, upcoming, overdueFindings, outOfControl, activeSources, alerts] = await Promise.all([
      pool.query(`select
          (select count(*)::int from facilities where status = 'in_operation') as facilities,
          (select count(*)::int from source_current where status not in ${INACTIVE}) as sources,
          (select count(*)::int from authorizations where status = 'approved' and (valid_until is null or valid_until >= $1)) as valid_authorizations,
          (select count(*)::int from inspections where status = 'completed' and conducted_date >= ($1::date - interval '12 months')) as inspections_12m,
          (select count(*)::int from enforcement_actions where status in ('open','escalated')) as open_enforcement,
          (select count(*)::int from workers where active) as workers,
          (select count(*)::int from radiological_events where status <> 'closed') as open_events`, [t]),
      pool.query(
        `select a.id, a.ref_no, a.auth_type, a.valid_until, f.name as facility_name
         from authorizations a join facilities f on f.id = a.facility_id
         where a.status = 'approved' and a.valid_until between $1::date - interval '30 days' and $1::date + interval '90 days'
         order by a.valid_until`, [t]),
      pool.query(
        `select a.id, a.ref_no, a.auth_type, a.status, a.request_kind, a.created_at, f.name as facility_name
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
        `select s.id, s.ref_no, s.nuclide, s.kind, c.status, c.status_date
         from sources s join source_current c on c.source_id = s.id where c.status in ('lost','stolen') order by c.status_date desc`),
      pool.query(`${SOURCE_SELECT} where c.status not in ${INACTIVE}`),
      computeAlerts(),
    ]);
    const byCategory: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, unassessed: 0 };
    const byKind: Record<string, number> = {};
    for (const s of activeSources.rows.map(withAssessment)) {
      byKind[s.kind] = (byKind[s.kind] ?? 0) + 1;
      if (s.kind !== "sealed" && s.kind !== "unsealed") continue;
      byCategory[s.category != null ? String(s.category) : "unassessed"] += 1;
    }
    res.json({
      counts: counts.rows[0],
      expiring: expiring.rows,
      pending: pending.rows,
      upcoming: upcoming.rows,
      overdueFindings: overdueFindings.rows,
      outOfControl: outOfControl.rows,
      byCategory,
      byKind,
      alerts,
    });
  }),
);

dashboardRouter.get("/alerts", requireUser, h(async (_req, res) => res.json(await computeAlerts())));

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
