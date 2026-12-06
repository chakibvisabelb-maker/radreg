import { Router } from "express";
import { z } from "zod";
import { aboveInvestigation, doseLevel, fiveYearTotal, periodInvestigationLevel } from "@radreg/shared";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { insertRow, updateRow } from "../crud";
import { nextRef, pool, tx } from "../db";
import { h, HttpError, notFound, optDate, optNum, optText, optUuid, reqDate } from "../http";
import { ndrReceive, ndrSend } from "../integrations";
import { notify } from "../notify";

export const workersRouter = Router();
export const dosesRouter = Router();

const workerFields = {
  national_id: optText,
  full_name: z.string().trim().min(2),
  birth_date: optDate,
  gender: z.preprocess((v) => (v === "" ? null : v), z.enum(["female", "male"]).nullable().optional()),
  facility_id: optUuid,
  occupation: optText,
  classification: z.enum(["A", "B"]),
  active: z.boolean().optional(),
};

/** Annual totals per worker for a year, with the five-year total and the resulting level. */
async function annualSummary(year: number, workerId?: string) {
  const { rows } = await pool.query(
    `select worker_id, extract(year from period_end)::int as year,
            sum(effective_msv)::float as effective, coalesce(sum(skin_msv), 0)::float as skin, coalesce(sum(lens_msv), 0)::float as lens
     from dose_records where extract(year from period_end) between $1 - 4 and $1 and ($2::uuid is null or worker_id = $2)
     group by worker_id, extract(year from period_end)`,
    [year, workerId ?? null],
  );
  const byWorker = new Map<string, { years: Record<number, number>; current: { effective: number; skin: number; lens: number } }>();
  for (const r of rows) {
    const w = byWorker.get(r.worker_id) ?? { years: {}, current: { effective: 0, skin: 0, lens: 0 } };
    w.years[r.year] = r.effective;
    if (r.year === year) w.current = { effective: r.effective, skin: r.skin, lens: r.lens };
    byWorker.set(r.worker_id, w);
  }
  const out = new Map<string, { effective: number; skin: number; lens: number; five_year: number; level: string }>();
  for (const [id, w] of byWorker) {
    const five = fiveYearTotal(w.years, year);
    let level: string = doseLevel(w.current);
    if (five > 100) level = "above_annual_limit";
    out.set(id, { ...w.current, five_year: five, level });
  }
  return out;
}

export { annualSummary };

workersRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const { rows } = await pool.query(
      `select w.*, f.name as facility_name from workers w left join facilities f on f.id = w.facility_id
       where ($1 = '' or w.full_name ilike '%' || $1 || '%' or w.ref_no ilike '%' || $1 || '%' or w.national_id ilike '%' || $1 || '%' or f.name ilike '%' || $1 || '%')
       order by w.full_name`,
      [q],
    );
    const summary = await annualSummary(year);
    res.json(rows.map((w) => ({ ...w, year, dose: summary.get(w.id) ?? { effective: 0, skin: 0, lens: 0, five_year: 0, level: "normal" } })));
  }),
);

workersRouter.get(
  "/:id",
  requireUser,
  h(async (req, res) => {
    const w = (await pool.query("select w.*, f.name as facility_name from workers w left join facilities f on f.id = w.facility_id where w.id = $1", [req.params.id])).rows[0];
    if (!w) throw notFound("Worker");
    const doses = await pool.query(
      `select d.*, f.name as facility_name from dose_records d left join facilities f on f.id = d.facility_id
       where d.worker_id = $1 order by d.period_end desc`,
      [w.id],
    );
    const year = new Date().getFullYear();
    const summary = await annualSummary(year, w.id);
    res.json({ ...w, doses: doses.rows, year, dose: summary.get(w.id) ?? { effective: 0, skin: 0, lens: 0, five_year: 0, level: "normal" } });
  }),
);

workersRouter.post(
  "/",
  requirePermission("worker:write"),
  h(async (req, res) => {
    const body = z.object(workerFields).parse(req.body);
    const row = await tx(async (db) => {
      const created = await insertRow(db, "workers", { ...body, ref_no: await nextRef(db, "WRK"), created_by: req.user!.id });
      await audit(db, req, "create", "worker", { id: created.id, ref: created.ref_no }, undefined, created);
      return created;
    });
    res.status(201).json(row);
  }),
);

workersRouter.patch(
  "/:id",
  requirePermission("worker:write"),
  h(async (req, res) => {
    const body = z.object(workerFields).partial().parse(req.body);
    res.json(await tx((db) => updateRow(db, req, "workers", "worker", req.params.id, body)));
  }),
);

const doseFields = {
  facility_id: optUuid,
  period_start: reqDate,
  period_end: reqDate,
  effective_msv: z.preprocess((v) => (typeof v === "string" ? Number(v) : v), z.number().nonnegative().max(10000)),
  skin_msv: optNum,
  lens_msv: optNum,
  dosimeter_type: optText,
  dosimetry_service: optText,
  note: optText,
};

const fmt = (n: number) => Number(n).toFixed(2);

workersRouter.post(
  "/:id/doses",
  requirePermission("worker:write"),
  h(async (req, res) => {
    const body = z.object(doseFields).parse(req.body);
    if (body.period_end < body.period_start) throw new HttpError(400, "The period end must be on or after its start.");
    const row = await tx(async (db) => {
      const w = (await db.query("select id, ref_no, facility_id from workers where id = $1", [req.params.id])).rows[0];
      if (!w) throw notFound("Worker");
      const flagged = aboveInvestigation(body.effective_msv, body.period_start, body.period_end);
      const created = await insertRow(db, "dose_records", {
        ...body, facility_id: body.facility_id ?? w.facility_id, worker_id: w.id, origin: "manual", above_investigation: flagged, created_by: req.user!.id,
      });
      await audit(db, req, "create", "dose_record", { id: created.id, ref: w.ref_no }, undefined, created);
      if (flagged)
        await notify(db, req, {
          category: "update", title: "Dose above investigation level", entity_type: "worker", entity_id: w.id, ref: w.ref_no,
          body: `${fmt(body.effective_msv)} mSv for ${body.period_start} to ${body.period_end} (period investigation level ${fmt(periodInvestigationLevel(body.period_start, body.period_end))} mSv). The RPO should investigate.`,
        });
      return created;
    });
    res.status(201).json(row);
  }),
);

// Bulk import (CSV parsed in the browser): rows matched to workers by national ID.
dosesRouter.post(
  "/import",
  requirePermission("worker:write"),
  h(async (req, res) => {
    const { rows, dosimetry_service, dosimeter_type } = z
      .object({
        dosimetry_service: optText,
        dosimeter_type: optText,
        rows: z
          .array(
            z.object({
              national_id: z.string().trim().min(1),
              period_start: reqDate,
              period_end: reqDate,
              effective_msv: z.preprocess((v) => Number(v), z.number().nonnegative().max(10000)),
              skin_msv: optNum,
              lens_msv: optNum,
              dosimeter_type: optText,
            }),
          )
          .min(1)
          .max(5000),
      })
      .parse(req.body);
    const result = await tx(async (db) => {
      let imported = 0;
      const problems: string[] = [];
      const flaggedWorkers = new Map<string, number>();
      for (const [i, r] of rows.entries()) {
        const w = (await db.query("select id, facility_id from workers where national_id = $1", [r.national_id])).rows[0];
        if (!w) {
          problems.push(`Row ${i + 2}: no worker with national ID ${r.national_id}.`);
          continue;
        }
        const ins = await db.query(
          `insert into dose_records (worker_id, facility_id, period_start, period_end, effective_msv, skin_msv, lens_msv, dosimetry_service, dosimeter_type, above_investigation, origin, created_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'import',$11) on conflict do nothing`,
          [w.id, w.facility_id, r.period_start, r.period_end, r.effective_msv, r.skin_msv ?? null, r.lens_msv ?? null, dosimetry_service ?? null,
           r.dosimeter_type ?? dosimeter_type ?? null, aboveInvestigation(r.effective_msv, r.period_start, r.period_end), req.user!.id],
        );
        if (ins.rowCount) {
          imported++;
          if (aboveInvestigation(r.effective_msv, r.period_start, r.period_end)) flaggedWorkers.set(w.id, (flaggedWorkers.get(w.id) ?? 0) + 1);
        }
        else problems.push(`Row ${i + 2}: a record for this worker and period already exists (skipped).`);
      }
      await audit(db, req, "create", "dose_import", { ref: dosimetry_service ?? "file import" }, undefined, { rows: rows.length, imported, problems: problems.length, above_investigation: flaggedWorkers.size });
      if (flaggedWorkers.size)
        await notify(db, req, {
          category: "update", title: "Imported doses above investigation level", entity_type: "dose_import", ref: dosimetry_service ?? null,
          body: `${flaggedWorkers.size} worker(s) have imported dose records above the investigation level for their period. The RPOs should investigate.`,
        });
      return { imported, skipped: rows.length - imported, problems, above_investigation: flaggedWorkers.size };
    });
    res.json(result);
  }),
);

// National Dose Registry exchange (simulated until real access is configured).
dosesRouter.post(
  "/ndr/send",
  requirePermission("integration:use"),
  h(async (req, res) => {
    const { year } = z.object({ year: z.number().int().min(2000).max(2100) }).parse(req.body);
    const { rows } = await pool.query(
      `select w.national_id, d.period_start, d.period_end, d.effective_msv::float, d.skin_msv::float, d.lens_msv::float, d.dosimetry_service, d.dosimeter_type
       from dose_records d join workers w on w.id = d.worker_id
       where extract(year from d.period_end) = $1 and d.origin <> 'ndr' and w.national_id is not null`,
      [year],
    );
    res.json(await tx((db) => ndrSend({ db, req }, rows)));
  }),
);

dosesRouter.post(
  "/ndr/receive",
  requirePermission("integration:use"),
  h(async (req, res) => {
    const { year } = z.object({ year: z.number().int().min(2000).max(2100) }).parse(req.body);
    const result = await tx(async (db) => {
      const workers = (await db.query("select id, national_id from workers where national_id is not null and active")).rows;
      const received = await ndrReceive({ db, req }, workers.map((w) => w.national_id), year);
      let stored = 0;
      for (const r of received.records) {
        const w = workers.find((x) => x.national_id === r.national_id);
        if (!w) continue;
        const ins = await db.query(
          `insert into dose_records (worker_id, facility_id, period_start, period_end, effective_msv, dosimetry_service, dosimeter_type, above_investigation, origin, note, created_by)
           values ($1,null,$2,$3,$4,$5,$6,$7,'ndr','Received from the National Dose Registry',$8) on conflict do nothing`,
          [w.id, r.period_start, r.period_end, r.effective_msv, r.dosimetry_service ?? null, r.dosimeter_type ?? null,
           aboveInvestigation(r.effective_msv, r.period_start, r.period_end), req.user!.id],
        );
        stored += ins.rowCount ?? 0;
      }
      await audit(db, req, "create", "dose_import", { ref: "NDR" }, undefined, { received: received.records.length, stored });
      return { received: received.records.length, stored, simulated: true };
    });
    res.json(result);
  }),
);
