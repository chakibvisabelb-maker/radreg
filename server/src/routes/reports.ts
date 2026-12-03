import { Router } from "express";
import { z } from "zod";
import { requireUser } from "../auth";
import { pool } from "../db";
import { h, HttpError, today } from "../http";
import { inspectionProgramme } from "./inspections";
import { SOURCE_SELECT, withAssessment } from "./sources";
import { annualSummary } from "./workers";

export const reportsRouter = Router();

type Report = { columns: { key: string; label: string }[]; rows: Record<string, unknown>[] };
const col = (key: string, label: string) => ({ key, label });
const INACTIVE = "('exported','disposed','transferred','decommissioned')";

export const REPORTS: Record<string, { title: string; params?: ("from" | "to" | "year" | "days")[]; run: (p: { from: string; to: string; year: number; days: number }) => Promise<Report> }> = {
  expiring_licences: {
    title: "Licences expiring",
    params: ["days"],
    run: async ({ days }) => ({
      columns: [col("ref_no", "Licence"), col("facility", "Facility"), col("auth_type", "Type"), col("valid_until", "Valid until"), col("days_left", "Days left")],
      rows: (await pool.query(
        `select a.ref_no, f.name as facility, a.auth_type, a.valid_until, (a.valid_until - $1::date) as days_left
         from authorizations a join facilities f on f.id = a.facility_id
         where a.status = 'approved' and a.valid_until <= $1::date + $2::int order by a.valid_until`,
        [today(), days],
      )).rows,
    }),
  },
  register_by_category: {
    title: "Register of sources and devices",
    run: async () => {
      const rows = (await pool.query(`${SOURCE_SELECT} where c.status not in ${INACTIVE} order by s.ref_no`)).rows.map(withAssessment);
      return {
        columns: [col("ref_no", "Reference"), col("kind", "Type"), col("nuclide", "Nuclide"), col("activity", "Current activity (TBq)"), col("category", "Category"), col("security_level", "Security level"), col("status", "Status"), col("facility", "Facility")],
        rows: rows.map((s) => ({
          ref_no: s.ref_no, kind: s.kind, nuclide: s.nuclide, activity: s.current_activity_tbq != null ? Number(s.current_activity_tbq.toPrecision(4)) : null,
          category: s.category, security_level: s.security_level, status: s.current_status, facility: s.current_facility_name,
        })),
      };
    },
  },
  out_of_control: {
    title: "Lost and stolen sources",
    run: async () => ({
      columns: [col("ref_no", "Reference"), col("kind", "Type"), col("nuclide", "Nuclide"), col("status", "Status"), col("status_date", "Since"), col("note", "Note")],
      rows: (await pool.query(
        `select distinct on (s.id) s.ref_no, s.kind, s.nuclide, h.status, h.status_date, h.note
         from sources s join source_current c on c.source_id = s.id
         join source_history h on h.source_id = s.id and h.status = c.status and h.status_date = c.status_date
         where c.status in ('lost','stolen') order by s.id, h.created_at desc`,
      )).rows,
    }),
  },
  movements: {
    title: "Entries and exits (imports, exports, disposals)",
    params: ["from", "to"],
    run: async ({ from, to }) => ({
      columns: [col("status_date", "Date"), col("ref_no", "Reference"), col("kind", "Type"), col("status", "Movement"), col("reference", "Customs / permit no."), col("facility", "Facility")],
      rows: (await pool.query(
        `select h.status_date, s.ref_no, s.kind, h.status, h.reference, f.name as facility
         from source_history h join sources s on s.id = h.source_id left join facilities f on f.id = h.facility_id
         where h.status in ('imported','exported','disposed','decommissioned','transferred') and h.status_date between $1 and $2
         order by h.status_date desc`,
        [from, to],
      )).rows,
    }),
  },
  doses: {
    title: "Occupational doses by worker",
    params: ["year"],
    run: async ({ year }) => {
      const workers = (await pool.query("select w.id, w.ref_no, w.national_id, w.full_name, w.classification, f.name as facility from workers w left join facilities f on f.id = w.facility_id order by w.full_name")).rows;
      const s = await annualSummary(year);
      return {
        columns: [col("ref_no", "Worker"), col("full_name", "Name"), col("national_id", "National ID"), col("facility", "Facility"), col("classification", "Class"), col("effective", "Effective (mSv)"), col("lens", "Lens (mSv)"), col("skin", "Skin (mSv)"), col("five_year", "5-year total (mSv)"), col("level", "Level")],
        rows: workers.map((w) => {
          const d = s.get(w.id) ?? { effective: 0, lens: 0, skin: 0, five_year: 0, level: "normal" };
          return { ...w, id: undefined, effective: d.effective, lens: d.lens, skin: d.skin, five_year: d.five_year, level: d.level };
        }),
      };
    },
  },
  inspection_programme: {
    title: "Risk-based inspection programme",
    run: async () => ({
      columns: [col("facility_ref", "Facility"), col("facility_name", "Name"), col("practice", "Practice"), col("highest_category", "Highest category"), col("interval_months", "Interval (months)"), col("last_inspected", "Last inspected"), col("next_due", "Next due"), col("planned_date", "Planned"), col("risk", "Risk")],
      rows: (await inspectionProgramme()).sort((a, b) => a.next_due.localeCompare(b.next_due)),
    }),
  },
  enforcement: {
    title: "Enforcement actions",
    params: ["from", "to"],
    run: async ({ from, to }) => ({
      columns: [col("ref_no", "Reference"), col("facility", "Facility"), col("action_type", "Action"), col("status", "Status"), col("issued_date", "Issued"), col("due_date", "Due"), col("amount", "Amount")],
      rows: (await pool.query(
        `select e.ref_no, f.name as facility, e.action_type, e.status, e.issued_date, e.due_date, e.amount
         from enforcement_actions e join facilities f on f.id = e.facility_id where e.issued_date between $1 and $2 order by e.issued_date desc`,
        [from, to],
      )).rows,
    }),
  },
  events: {
    title: "Radiological events",
    params: ["from", "to"],
    run: async ({ from, to }) => ({
      columns: [col("ref_no", "Reference"), col("occurred_at", "Occurred"), col("event_type", "Type"), col("severity", "Severity"), col("status", "Status"), col("facility", "Facility"), col("persons_exposed", "Persons exposed"), col("itdb_reference", "ITDB reference")],
      rows: (await pool.query(
        `select e.ref_no, e.occurred_at, e.event_type, e.severity, e.status, f.name as facility, e.persons_exposed, e.itdb_reference
         from radiological_events e left join facilities f on f.id = e.facility_id where e.occurred_at between $1 and $2 order by e.occurred_at desc`,
        [from, to],
      )).rows,
    }),
  },
  calibration_due: {
    title: "Instruments due for calibration",
    params: ["days"],
    run: async ({ days }) => ({
      columns: [col("ref_no", "Reference"), col("kind", "Type"), col("manufacturer", "Manufacturer"), col("model", "Model"), col("serial_no", "Serial"), col("calibration_due", "Calibration due"), col("facility", "Facility")],
      rows: (await pool.query(
        `select s.ref_no, s.kind, s.manufacturer, s.model, s.serial_no, s.calibration_due, f.name as facility
         from sources s left join source_current c on c.source_id = s.id left join facilities f on f.id = c.facility_id
         where s.calibration_due is not null and s.calibration_due <= $1::date + $2::int and coalesce(c.status, '') not in ${INACTIVE}
         order by s.calibration_due`,
        [today(), days],
      )).rows,
    }),
  },
};

reportsRouter.get("/", requireUser, (_req, res) => {
  res.json(Object.entries(REPORTS).map(([key, r]) => ({ key, title: r.title, params: r.params ?? [] })));
});

reportsRouter.get(
  "/:key",
  requireUser,
  h(async (req, res) => {
    const report = REPORTS[req.params.key];
    if (!report) throw new HttpError(404, "Report not found.");
    const t = today();
    const p = z
      .object({
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(`${Number(t.slice(0, 4)) - 1}${t.slice(4)}`),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(t),
        year: z.coerce.number().int().min(2000).max(2100).default(Number(t.slice(0, 4))),
        days: z.coerce.number().int().min(0).max(3650).default(90),
      })
      .parse(req.query);
    res.json({ key: req.params.key, title: report.title, generated_at: new Date().toISOString(), params: p, ...(await report.run(p)) });
  }),
);
