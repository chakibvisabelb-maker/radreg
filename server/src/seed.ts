// Demo data for local development. All organisations, people and serial numbers are fictional.
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type pg from "pg";
import { aboveInvestigation, KIND_PREFIX, type SourceKind } from "@radreg/shared";
import { nextRef, pool, tx } from "./db";

export const DEMO_PASSWORD = "radreg-demo-2026";
// On a shared or public server, SEED_PASSWORD replaces the published demo password for every seeded account.
const PASSWORD = process.env.SEED_PASSWORD || DEMO_PASSWORD;

const day = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

async function insert(db: pg.PoolClient, table: string, values: Record<string, unknown>) {
  const keys = Object.keys(values);
  const { rows } = await db.query(
    `insert into ${table} (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning *`,
    keys.map((k) => values[k]),
  );
  return rows[0];
}

async function main() {
  const existing = await pool.query("select count(*)::int as n from users");
  if (existing.rows[0].n > 0) {
    console.log("Database already has users; skipping seed. Run `npm run db:reset` to start over.");
    await pool.end();
    return;
  }
  if (process.env.NODE_ENV === "production" && (!process.env.SEED_PASSWORD || process.env.SEED_PASSWORD.length < 12)) {
    throw new Error("Set SEED_PASSWORD (at least 12 characters) before seeding a production database.");
  }

  await tx(async (db) => {
    const hash = await bcrypt.hash(PASSWORD, 10);
    let idn = 0;
    const mk = (email: string, full_name: string, role: string) =>
      insert(db, "users", { email, full_name, role, password_hash: hash, national_id: `2900000000${++idn}` });
    const admin = await mk("admin@radreg.test", "Amira Haddad", "admin");
    const registry = await mk("registry@radreg.test", "Daniel Okafor", "registry_officer");
    const lic1 = await mk("licensing@radreg.test", "Sofia Lindqvist", "licensing_officer");
    const lic2 = await mk("licensing2@radreg.test", "Rahul Menon", "licensing_officer");
    const insp = await mk("inspector@radreg.test", "Marta Kowalska", "inspector");
    const dosim = await mk("dosimetry@radreg.test", "Yusuf Al-Amin", "dosimetry_officer");
    await mk("viewer@radreg.test", "Tomás Rivera", "viewer");

    const fac = async (v: Record<string, unknown>) =>
      insert(db, "facilities", { ...v, ref_no: await nextRef(db, "FAC"), created_by: registry.id });
    const f1 = await fac({ name: "Northgate Industrial Radiography Ltd", cr_number: "10045", legal_person: "Northgate NDT Group", practice: "Industrial radiography", region: "North", address: "14 Foundry Road, Port Avel", contact_name: "K. Mensah", contact_email: "safety@northgate.example" });
    const f2 = await fac({ name: "St. Brigid University Hospital – Oncology", cr_number: "20871", legal_person: "St. Brigid Health Trust", practice: "Radiotherapy", region: "Central", address: "1 Hospital Way, Capital City", contact_name: "Dr. L. Novak", contact_email: "rpo@stbrigid.example" });
    const f3 = await fac({ name: "Coastline Cement Works", cr_number: "31102", practice: "Industrial gauging", region: "South", address: "Quarry Lane, Saltmere", contact_name: "P. Duarte" });
    const f4 = await fac({ name: "Central Nuclear Medicine Clinic", cr_number: "44518", practice: "Nuclear medicine", region: "Central", address: "22 Elm Avenue, Capital City", contact_name: "Dr. H. Saleh" });
    const f5 = await fac({ name: "Deepwell Logging Services", cr_number: "52290", practice: "Well logging", region: "East", address: "Depot 3, Oilfield Road, Karran", contact_name: "J. Bauer" });
    const f6 = await fac({ name: "Old Mill Dental Practice", practice: "Dental radiology", region: "West", status: "closed" });

    const src = async (kind: string, v: Record<string, unknown>, status: string, facility: { id: string } | null, statusDate: string, hist: Record<string, unknown> = {}) => {
      const prefix = KIND_PREFIX[kind as SourceKind];
      const s = await insert(db, "sources", { kind, ...v, ref_no: await nextRef(db, prefix), created_by: registry.id });
      await insert(db, "source_history", { source_id: s.id, status, facility_id: facility?.id ?? null, status_date: statusDate, recorded_by: registry.id, ...hist });
      return s;
    };
    const s1 = await src("sealed", { nuclide: "Ir-192", activity_tbq: 3.7, reference_date: day(-40), serial_no: "IR-55120", manufacturer: "Acme Isotopes", model: "Gamma-880 cam" }, "in_use", f1, day(-38));
    const s2 = await src("sealed", { nuclide: "Se-75", activity_tbq: 2.2, reference_date: day(-100), serial_no: "SE-1042", manufacturer: "Acme Isotopes", model: "SX-75" }, "in_storage", f1, day(-90));
    const s3 = await src("sealed", { nuclide: "Co-60", activity_tbq: 250, reference_date: "2021-03-01", serial_no: "TH-7781", manufacturer: "Helix Medical Systems", model: "Teletherapy head T-12" }, "in_use", f2, "2021-04-10");
    const s4 = await src("generator", { manufacturer: "Lumen Accelerators", model: "LX-6 linac", serial_no: "LX6-2290", max_kv: 6000, description: "6 MV medical linear accelerator" }, "in_use", f2, "2022-01-15");
    const s5 = await src("sealed", { nuclide: "Cs-137", activity_tbq: 0.0074, reference_date: "2015-06-01", serial_no: "LG-3310", manufacturer: "Gaugeline", model: "Level gauge LG-3", category_override: 3, category_override_reason: "Installed above a public walkway; handled as Category 3 under the graded approach." }, "in_use", f3, "2015-07-01");
    const s6 = await src("sealed", { nuclide: "Cs-137", activity_tbq: 0.0074, reference_date: "2015-06-01", serial_no: "LG-3311", manufacturer: "Gaugeline", model: "Level gauge LG-3" }, "in_use", f3, "2015-07-01");
    const s7 = await src("unsealed", { nuclide: "I-125", activity_tbq: 0.002, reference_date: day(-10), description: "Seed stock for brachytherapy" }, "in_use", f4, day(-9));
    const s8 = await src("sealed", { nuclide: "Am-241/Be", activity_tbq: 0.74, reference_date: "2012-09-01", serial_no: "NB-0911", manufacturer: "Neutronic Corp", model: "AmBe-20" }, "in_use", f5, "2013-01-20");
    const s9 = await src("sealed", { nuclide: "Cs-137", activity_tbq: 0.074, reference_date: "2012-09-01", serial_no: "DL-4410", manufacturer: "Neutronic Corp", model: "Density logger CS-2" }, "in_use", f5, "2013-01-20");
    await insert(db, "source_history", { source_id: s9.id, status: "stolen", facility_id: f5.id, status_date: day(-6), note: "Reported stolen from a field vehicle; police informed.", recorded_by: registry.id });
    await src("generator", { manufacturer: "Dentix", model: "Intra-oral DX-70", serial_no: "DX-0021", max_kv: 70 }, "decommissioned", f6, day(-400));

    // Devices, instruments and vehicles tracked alongside sources (objective 3).
    await src("equipment", { manufacturer: "Scanix", model: "Cargo scanner CS-450", serial_no: "CS450-118", max_kv: 450, description: "Fixed cargo X-ray inspection system" }, "in_use", f3, day(-500));
    await src("instrument", { manufacturer: "Probex", model: "Survey meter PX-2", serial_no: "PX2-7741", calibration_due: day(-12), description: "Gamma survey meter" }, "in_use", f1, day(-700));
    await src("instrument", { manufacturer: "Probex", model: "Contamination monitor CM-5", serial_no: "CM5-0193", calibration_due: day(140) }, "in_use", f4, day(-300));
    await src("vehicle", { manufacturer: "Atlas Motors", model: "Transport van T-3", serial_no: "VIN-AT3-55821", plate_no: "45812", description: "Licensed vehicle for transporting radiography cameras" }, "in_use", f1, day(-365));
    // An imported source: entry with the customs declaration, then put into use.
    const s11 = await src("sealed", { nuclide: "Ir-192", activity_tbq: 1.85, reference_date: day(-5), serial_no: "IR-55188", manufacturer: "Acme Isotopes", model: "Gamma-880 cam" }, "imported", f1, day(-5), { reference: "CD-2026-118455", note: "Entered through Hamad Port" });
    await insert(db, "source_history", { source_id: s11.id, status: "in_use", facility_id: f1.id, status_date: day(-3), recorded_by: registry.id });

    // Authorizations in different workflow stages.
    const auth = async (v: Record<string, unknown>, sources: { id: string }[], events: [string, string | null, string, string | null, string][], startDaysAgo = 0) => {
      const prefix = (await db.query("select prefix from request_types where key = $1", [v.auth_type])).rows[0].prefix;
      const code = v.status === "approved" ? randomBytes(12).toString("base64url") : null;
      const a = await insert(db, "authorizations", { ...v, verification_code: code, ref_no: await nextRef(db, prefix, true) });
      for (const s of sources) await insert(db, "authorization_sources", { authorization_id: a.id, source_id: s.id });
      // Spread the seeded workflow steps over the days before the decision, one step every few days.
      let n = 0;
      for (const [action, from, to, comment, actor] of events) {
        const at = new Date(Date.now() - startDaysAgo * 864e5 + n++ * 3 * 864e5);
        await insert(db, "authorization_events", { authorization_id: a.id, action, from_status: from, to_status: to, comment, actor, created_at: at });
      }
      return a;
    };
    const a1 = await auth(
      { facility_id: f1.id, auth_type: "use_licence", practice: "Industrial radiography", scope: "Use of Ir-192 and Se-75 exposure devices on site and in the field.", conditions: "Two qualified radiographers per field job. Annual leak test.", status: "approved", valid_from: day(-300), valid_until: day(45), created_by: lic1.id, assigned_officer: lic1.id, decided_by: lic2.id, decided_at: new Date(Date.now() - 300 * 864e5) },
      [s1, s2],
      [["create", null, "draft", null, lic1.id], ["submit", "draft", "submitted", null, lic1.id], ["start_review", "submitted", "under_review", null, lic1.id], ["approve", "under_review", "approved", "Safety assessment satisfactory.", lic2.id]],
      309,
    );
    await auth(
      { facility_id: f2.id, auth_type: "use_licence", practice: "Radiotherapy", scope: "Teletherapy unit and 6 MV linac.", status: "approved", valid_from: day(-800), valid_until: day(300), created_by: lic2.id, assigned_officer: lic2.id, decided_by: lic1.id, decided_at: new Date(Date.now() - 800 * 864e5) },
      [s3, s4],
      [["create", null, "draft", null, lic2.id], ["submit", "draft", "submitted", null, lic2.id], ["start_review", "submitted", "under_review", null, lic2.id], ["approve", "under_review", "approved", null, lic1.id]],
      809,
    );
    const a3 = await auth(
      { facility_id: f3.id, auth_type: "registration", practice: "Industrial gauging", scope: "Two fixed Cs-137 level gauges.", status: "under_review", created_by: lic1.id, assigned_officer: lic2.id },
      [s5, s6],
      [["create", null, "draft", null, lic1.id], ["submit", "draft", "submitted", null, lic1.id], ["start_review", "submitted", "under_review", null, lic2.id]],
      20,
    );
    const a4 = await auth(
      { facility_id: f4.id, auth_type: "import", practice: "Nuclear medicine", scope: "Import of I-125 seeds, up to 2 GBq per shipment.", status: "submitted", created_by: lic2.id },
      [s7],
      [["create", null, "draft", null, lic2.id], ["submit", "draft", "submitted", null, lic2.id]],
      8,
    );
    const a5 = await auth(
      { facility_id: f5.id, auth_type: "use_licence", practice: "Well logging", scope: "Am-241/Be and Cs-137 logging tools.", status: "draft", created_by: lic1.id },
      [s8, s9],
      [["create", null, "draft", null, lic1.id]],
      2,
    );

    // Import authorization for the Ir-192 that came in through the port, with its follow-up action.
    const aImp = await auth(
      { facility_id: f1.id, auth_type: "import", practice: "Industrial radiography", scope: "Import of one Ir-192 radiography source, up to 2 TBq.", counterpart: "Acme Isotopes (exporter)", status: "approved", valid_from: day(-30), valid_until: day(60), created_by: lic1.id, decided_by: lic2.id, decided_at: new Date(Date.now() - 30 * 864e5) },
      [s11],
      [["create", null, "draft", null, lic1.id], ["submit", "draft", "submitted", null, lic1.id], ["start_review", "submitted", "under_review", null, lic2.id], ["approve", "under_review", "approved", null, lic2.id]],
      40,
    );
    const fu = await insert(db, "follow_up_actions", { ref_no: await nextRef(db, "FUA", true), authorization_id: aImp.id, kind: "import", action_date: day(-5), reference: "CD-2026-118455", counterpart: "Acme Isotopes (exporter)", notes: "Received at Hamad Port; package intact.", status: "completed", created_by: registry.id });
    await insert(db, "follow_up_items", { follow_up_id: fu.id, source_id: s11.id });
    // A temporary transfer authorization still being prepared (draft).
    await auth(
      { facility_id: f1.id, auth_type: "transfer", practice: "Industrial radiography", to_facility_id: f5.id, transfer_type: "temporary", return_due: day(40), scope: "Temporary loan of the Se-75 camera for a pipeline job.", status: "draft", created_by: lic1.id },
      [s2],
      [["create", null, "draft", null, lic1.id]],
      1,
    );

    // Workflow assignments and required documents for the applications under way.
    await insert(db, "authorization_assignments", { authorization_id: a3.id, step: "verification", assignee: lic2.id, due_date: day(5), assigned_by: lic1.id });
    await insert(db, "authorization_assignments", { authorization_id: a3.id, step: "decision", assignee: admin.id, due_date: day(12), assigned_by: lic1.id });
    await insert(db, "authorization_assignments", { authorization_id: a4.id, step: "verification", assignee: lic1.id, due_date: day(3), assigned_by: lic2.id });
    await insert(db, "authorization_assignments", { authorization_id: a4.id, step: "decision", assignee: lic1.id, due_date: day(10), assigned_by: lic2.id });
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
    const doc = (v: Record<string, unknown>) =>
      insert(db, "documents", { extension: "pdf", mime: "application/pdf", size_bytes: pdf.length, sha256: createHash("sha256").update(pdf).digest("hex"), content: pdf, uploaded_by: lic1.id, ...v });
    const reqDocs = (key: string) => db.query("select required_documents from request_types where key = $1", [key]).then((r) => r.rows[0].required_documents as { key: string; label: string }[]);
    for (const d of await reqDocs("registration")) {
      await doc({ entity_type: "authorization", entity_id: a3.id, filename: `${d.key}.pdf`, requirement_key: d.key, review_status: d.key === "device_certificate" ? "pending" : "verified", reviewed_by: d.key === "device_certificate" ? null : lic2.id, reviewed_at: d.key === "device_certificate" ? null : new Date() });
    }
    for (const d of await reqDocs("import")) {
      await doc({ entity_type: "authorization", entity_id: a4.id, filename: `${d.key}.pdf`, requirement_key: d.key });
    }
    await doc({ entity_type: "library", filename: "radiation-protection-regulations.pdf", title: "Radiation protection regulations (consolidated)", category: "Regulations" });
    await doc({ entity_type: "library", filename: "application-guide.pdf", title: "Guide for applicants: authorization of radiation practices", category: "Guides" });

    // Departments with their own radiation protection officer.
    const dep = async (v: Record<string, unknown>) => insert(db, "departments", { ...v, ref_no: await nextRef(db, "DEP"), created_by: registry.id });
    const d1 = await dep({ facility_id: f2.id, name: "Radiotherapy department", practice: "Radiotherapy", rpo_name: "Dr. Lucia Novak", rpo_email: "rpo@stbrigid.example", rpo_phone: "+974 4400 1100" });
    await dep({ facility_id: f2.id, name: "Diagnostic radiology department", practice: "Diagnostic radiology", rpo_name: "A. Rahman", rpo_phone: "+974 4400 1120" });
    await dep({ facility_id: f1.id, name: "Field radiography unit", practice: "Industrial radiography", rpo_name: "K. Mensah", rpo_email: "safety@northgate.example" });
    await db.query("update sources set department_id = $1 where id = any($2)", [d1.id, [s3.id, s4.id]]);
    await db.query("update facilities set rpo_name = contact_name, rpo_email = contact_email where contact_name is not null");

    // Inspections, findings and enforcement.
    const i1 = await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f1.id, inspection_type: "routine", status: "completed", scheduled_date: day(-60), conducted_date: day(-58), lead_inspector: insp.id, summary: "Storage and transport practice reviewed; dosimetry records checked.", created_by: insp.id });
    const fd1 = await insert(db, "findings", { inspection_id: i1.id, severity: "major", requirement: "Storage security", description: "Source storage pit lock was not functioning.", due_date: day(-20), created_by: insp.id });
    await insert(db, "findings", { inspection_id: i1.id, severity: "minor", requirement: "Records", description: "Two survey meter calibration certificates missing.", due_date: day(15), created_by: insp.id });
    await insert(db, "findings", { inspection_id: i1.id, severity: "observation", description: "Good practice: daily pre-use checklist in place.", status: "closed", closed_at: day(-58), closure_note: "Observation only.", created_by: insp.id });
    await insert(db, "enforcement_actions", { ref_no: await nextRef(db, "ENF", true), facility_id: f1.id, finding_id: fd1.id, action_type: "directive", status: "open", issued_date: day(-55), due_date: day(-20), description: "Repair the storage pit lock and submit evidence.", created_by: insp.id });
    await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f3.id, inspection_type: "pre_licensing", status: "planned", scheduled_date: day(12), lead_inspector: insp.id, created_by: insp.id });
    await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f5.id, inspection_type: "reactive", status: "planned", scheduled_date: day(2), lead_inspector: insp.id, summary: "Follow-up on stolen density logging source.", created_by: insp.id });
    await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f2.id, inspection_type: "routine", status: "completed", scheduled_date: day(-200), conducted_date: day(-199), lead_inspector: insp.id, summary: "No findings.", created_by: insp.id });

    // Checklist templates for electronic inspections.
    const generalChecklist = await insert(db, "checklist_templates", {
      name: "General radiation safety inspection",
      items: JSON.stringify([
        { id: "G1", section: "Management", text: "A radiation protection officer is appointed and available." },
        { id: "G2", section: "Management", text: "Local rules and emergency procedures are written and displayed." },
        { id: "G3", section: "Sources", text: "The source inventory matches the national register." },
        { id: "G4", section: "Sources", text: "Sources are stored securely and the store is locked." },
        { id: "G5", section: "Workers", text: "All classified workers wear personal dosimeters." },
        { id: "G6", section: "Workers", text: "Dose records are kept and reviewed." },
        { id: "G7", section: "Instruments", text: "Survey meters are calibrated and in date." },
        { id: "G8", section: "Areas", text: "Controlled areas are marked with warning signs." },
      ]),
    });
    await insert(db, "checklist_templates", {
      name: "Industrial radiography",
      practice: "Industrial radiography",
      items: JSON.stringify([
        { id: "R1", section: "Field work", text: "At least two qualified radiographers are present on site." },
        { id: "R2", section: "Field work", text: "The boundary is set and patrolled during exposures." },
        { id: "R3", section: "Equipment", text: "The exposure device is leak-tested within the last year." },
        { id: "R4", section: "Transport", text: "The vehicle carries the device in a locked, labelled container." },
        { id: "R5", section: "Emergency", text: "A source-retrieval kit is available on site." },
      ]),
    });
    await insert(db, "checklist_templates", {
      name: "Radiotherapy",
      practice: "Radiotherapy",
      items: JSON.stringify([
        { id: "T1", section: "Safety systems", text: "Door interlocks and beam-on lights work." },
        { id: "T2", section: "Safety systems", text: "Emergency stop buttons are tested." },
        { id: "T3", section: "Quality", text: "Dosimetry quality-control records are up to date." },
        { id: "T4", section: "Security", text: "The high-activity source has Security Level A measures." },
      ]),
    });
    await db.query("update inspections set checklist_template_id = $1, checklist_answers = $2 where id = $3", [
      generalChecklist.id,
      JSON.stringify({ G1: { result: "compliant" }, G3: { result: "compliant" }, G4: { result: "non_compliant", note: "Storage pit lock not working." }, G5: { result: "compliant" }, G7: { result: "non_compliant", note: "Two calibration certificates missing." } }),
      i1.id,
    ]);

    // Occupationally exposed workers and their doses (objective 6).
    const year = new Date().getUTCFullYear();
    const wk = async (v: Record<string, unknown>) => insert(db, "workers", { ...v, ref_no: await nextRef(db, "WRK"), created_by: dosim.id });
    const w1 = await wk({ national_id: "28700000101", full_name: "Kwame Mensah", facility_id: f1.id, occupation: "Industrial radiographer", classification: "A", gender: "male", birth_date: "1987-03-14" });
    const w2 = await wk({ national_id: "28900000102", full_name: "Lina Farouk", facility_id: f1.id, occupation: "Radiographer assistant", classification: "A", gender: "female", birth_date: "1989-11-02" });
    const w3 = await wk({ national_id: "28100000103", full_name: "Lucia Novak", facility_id: f2.id, occupation: "Medical physicist", classification: "A", gender: "female", birth_date: "1981-06-20" });
    const w4 = await wk({ national_id: "29200000104", full_name: "Omar Siddiqui", facility_id: f4.id, occupation: "Nuclear medicine technologist", classification: "A", gender: "male", birth_date: "1992-01-09" });
    const w5 = await wk({ national_id: "28500000105", full_name: "Jonas Bauer", facility_id: f5.id, occupation: "Logging engineer", classification: "B", gender: "male", birth_date: "1985-08-30" });
    const dose = (w: { id: string; facility_id: string }, y: number, q: number, effective: number, extra: Record<string, unknown> = {}) => {
      const period_start = `${y}-${String(q * 3 - 2).padStart(2, "0")}-01`;
      const period_end = `${y}-${String(q * 3).padStart(2, "0")}-${q === 1 || q === 4 ? 31 : 30}`;
      return insert(db, "dose_records", {
        worker_id: w.id, facility_id: w.facility_id, period_start, period_end, effective_msv: effective,
        dosimetry_service: "National Dosimetry Laboratory", dosimeter_type: "TLD", origin: "import", created_by: dosim.id,
        above_investigation: aboveInvestigation(effective, period_start, period_end), ...extra,
      });
    };
    const osl = { dosimeter_type: "OSL", dosimetry_service: "Accredited commercial dosimetry service" };
    for (const y of [year - 2, year - 1]) {
      for (const q of [1, 2, 3, 4]) {
        await dose(w1, y, q, 1.6);
        await dose(w2, y, q, 0.9);
        await dose(w3, y, q, 0.4, osl);
        await dose(w4, y, q, 0.7, { skin_msv: 4.2 });
        await dose(w5, y, q, 0.2);
      }
    }
    for (const q of [1, 2, 3]) {
      await dose(w1, year, q, q === 3 ? 5.1 : 2.4); // passes the investigation level this year
      await dose(w2, year, q, 1.1);
      await dose(w3, year, q, 0.3, osl);
      await dose(w4, year, q, 0.8, { skin_msv: 5.0, lens_msv: 1.2 });
      await dose(w5, year, q, 0.2);
    }

    // Worker qualifications (inventory toolkit).
    const qual = (w: { id: string }, kind: string, title: string, v: Record<string, unknown> = {}) => insert(db, "worker_qualifications", { worker_id: w.id, kind, title, created_by: dosim.id, ...v });
    await qual(w1, "academic_degree", "Diploma in Non-Destructive Testing", { institution: "Technical College", obtained_on: "2008-06-30" });
    await qual(w1, "training_course", "Radiation safety for industrial radiographers", { institution: "Regional Training Centre", obtained_on: day(-400), valid_until: day(-35) });
    await qual(w1, "medical_fitness", "Medical fitness for radiation work", { institution: "Occupational Health Clinic", obtained_on: day(-200), valid_until: day(165) });
    await qual(w2, "training_course", "Radiation safety for industrial radiographers", { institution: "Regional Training Centre", obtained_on: day(-90), valid_until: day(640) });
    await qual(w3, "academic_degree", "MSc Medical Physics", { institution: "Capital University", obtained_on: "2006-09-15" });
    await qual(w3, "professional_degree", "Certified Medical Physicist (Radiation Oncology)", { obtained_on: "2010-05-01" });
    await qual(w4, "medical_fitness", "Medical fitness for radiation work", { institution: "Occupational Health Clinic", obtained_on: day(-380), valid_until: day(-15) });

    // Radiological events (objective 5), including the stolen logging source.
    const ev1 = await insert(db, "radiological_events", {
      ref_no: await nextRef(db, "EVT", true), event_type: "stolen_source", severity: "high", status: "under_investigation",
      occurred_at: day(-6), reported_at: day(-6), facility_id: f5.id, source_id: s9.id, location: "Oilfield Road, Karran (field vehicle)",
      description: "Cs-137 density logging source stolen from a parked field vehicle overnight.",
      actions_taken: "Police and Ministry of Interior notified; public warning prepared; search under way.", persons_exposed: 0,
      itdb_relevant: true, created_by: insp.id,
    });
    const ev2 = await insert(db, "radiological_events", {
      ref_no: await nextRef(db, "EVT", true), event_type: "overexposure", severity: "medium", status: "closed",
      occurred_at: day(-150), reported_at: day(-148), facility_id: f1.id, location: "Pipeline site 7", closed_at: day(-120),
      description: "Assistant radiographer entered the boundary during an exposure; dosimeter read 3.1 mSv.",
      actions_taken: "Retraining given; boundary procedure revised; dose recorded.", persons_exposed: 1, created_by: insp.id,
    });

    await insert(db, "radiological_events", {
      ref_no: await nextRef(db, "EVT", true), event_type: "unauthorized_access", severity: "medium", status: "closed",
      occurred_at: day(-45), reported_at: day(-44), facility_id: f2.id, location: "Teletherapy bunker corridor", closed_at: day(-30),
      description: "Contractor entered the controlled area of the teletherapy bunker without escort; source remained secured.",
      actions_taken: "Access card rights reviewed; escort procedure re-briefed.", persons_exposed: 0, created_by: insp.id,
    });
    await insert(db, "event_workers", { event_id: ev2.id, worker_id: w2.id, dose_msv: 3.1, notes: "Entered the boundary during exposure" });
    void ev1;

    // Dashboard inbox.
    const note = (v: Record<string, unknown>, daysAgo: number) => insert(db, "notifications", { ...v, created_at: new Date(Date.now() - daysAgo * 864e5) });
    await note({ category: "validation", title: `${a3.ref_no} submitted for validation`, entity_type: "authorization", entity_id: a3.id, ref: a3.ref_no, created_by: lic1.id }, 18);
    await note({ category: "validation", title: `${a4.ref_no} submitted for validation`, entity_type: "authorization", entity_id: a4.id, ref: a4.ref_no, created_by: lic2.id }, 6);
    await note({ category: "validation", title: `${a4.ref_no} assigned to you for verification`, entity_type: "authorization", entity_id: a4.id, ref: a4.ref_no, recipient: lic1.id, created_by: lic2.id }, 6);
    await note({ category: "update", title: `${aImp.ref_no}: approved`, entity_type: "authorization", entity_id: aImp.id, ref: aImp.ref_no, created_by: lic2.id }, 30);
    await note({ category: "update", title: `Import authorization follow up action recorded: ${fu.ref_no}`, body: `1 item(s) under ${aImp.ref_no}.`, entity_type: "authorization", entity_id: aImp.id, ref: fu.ref_no, created_by: registry.id }, 5);
    await note({ category: "renewal", title: `${a1.ref_no} expires in 45 days — renewal expected`, entity_type: "authorization", entity_id: a1.id, ref: a1.ref_no }, 2);
    await note({ category: "withdrawal", title: "Old Mill Dental Practice closed — registration withdrawn", body: "Dental X-ray unit decommissioned.", entity_type: "facility", entity_id: f6.id }, 120);
    void a5;

    await db.query(
      "insert into audit_log (user_id, user_email, action, entity_type, entity_ref, after) values ($1, $2, 'create', 'system', 'seed', $3)",
      [admin.id, "seed-script", JSON.stringify({ note: "Demo data loaded" })],
    );
  });
  console.log(
    process.env.SEED_PASSWORD
      ? "Seeded demo data. Sign in as admin@radreg.test (and the other *@radreg.test users) with the SEED_PASSWORD value."
      : `Seeded demo data. Sign in as admin@radreg.test (and the other *@radreg.test users) with password: ${DEMO_PASSWORD}`,
  );
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
