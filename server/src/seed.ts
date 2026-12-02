// Demo data for local development. All organisations, people and serial numbers are fictional.
import bcrypt from "bcryptjs";
import type pg from "pg";
import { nextRef, pool, tx } from "./db";

export const DEMO_PASSWORD = "radreg-demo-2026";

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

  await tx(async (db) => {
    const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const mk = (email: string, full_name: string, role: string) =>
      insert(db, "users", { email, full_name, role, password_hash: hash });
    const admin = await mk("admin@radreg.test", "Amira Haddad", "admin");
    const registry = await mk("registry@radreg.test", "Daniel Okafor", "registry_officer");
    const lic1 = await mk("licensing@radreg.test", "Sofia Lindqvist", "licensing_officer");
    const lic2 = await mk("licensing2@radreg.test", "Rahul Menon", "licensing_officer");
    const insp = await mk("inspector@radreg.test", "Marta Kowalska", "inspector");
    await mk("viewer@radreg.test", "Tomás Rivera", "viewer");

    const fac = async (v: Record<string, unknown>) =>
      insert(db, "facilities", { ...v, ref_no: await nextRef(db, "FAC"), created_by: registry.id });
    const f1 = await fac({ name: "Northgate Industrial Radiography Ltd", legal_person: "Northgate NDT Group", practice: "Industrial radiography", region: "North", address: "14 Foundry Road, Port Avel", contact_name: "K. Mensah", contact_email: "safety@northgate.example" });
    const f2 = await fac({ name: "St. Brigid University Hospital – Oncology", legal_person: "St. Brigid Health Trust", practice: "Radiotherapy", region: "Central", address: "1 Hospital Way, Capital City", contact_name: "Dr. L. Novak", contact_email: "rpo@stbrigid.example" });
    const f3 = await fac({ name: "Coastline Cement Works", practice: "Industrial gauging", region: "South", address: "Quarry Lane, Saltmere", contact_name: "P. Duarte" });
    const f4 = await fac({ name: "Central Nuclear Medicine Clinic", practice: "Nuclear medicine", region: "Central", address: "22 Elm Avenue, Capital City", contact_name: "Dr. H. Saleh" });
    const f5 = await fac({ name: "Deepwell Logging Services", practice: "Well logging", region: "East", address: "Depot 3, Oilfield Road, Karran", contact_name: "J. Bauer" });
    const f6 = await fac({ name: "Old Mill Dental Practice", practice: "Dental radiology", region: "West", status: "closed" });

    const src = async (kind: string, v: Record<string, unknown>, status: string, facility: { id: string } | null, statusDate: string) => {
      const prefix = kind === "generator" ? "GEN" : kind === "unsealed" ? "USS" : "SRC";
      const s = await insert(db, "sources", { kind, ...v, ref_no: await nextRef(db, prefix), created_by: registry.id });
      await insert(db, "source_history", { source_id: s.id, status, facility_id: facility?.id ?? null, status_date: statusDate, recorded_by: registry.id });
      return s;
    };
    const s1 = await src("sealed", { nuclide: "Ir-192", activity_tbq: 3.7, reference_date: day(-40), serial_no: "IR-55120", manufacturer: "Acme Isotopes", model: "Gamma-880 cam" }, "in_use", f1, day(-38));
    const s2 = await src("sealed", { nuclide: "Se-75", activity_tbq: 2.2, reference_date: day(-100), serial_no: "SE-1042", manufacturer: "Acme Isotopes", model: "SX-75" }, "in_storage", f1, day(-90));
    const s3 = await src("sealed", { nuclide: "Co-60", activity_tbq: 250, reference_date: "2021-03-01", serial_no: "TH-7781", manufacturer: "Helix Medical Systems", model: "Teletherapy head T-12" }, "in_use", f2, "2021-04-10");
    const s4 = await src("generator", { manufacturer: "Lumen Accelerators", model: "LX-6 linac", serial_no: "LX6-2290", max_kv: 6000, description: "6 MV medical linear accelerator" }, "in_use", f2, "2022-01-15");
    const s5 = await src("sealed", { nuclide: "Cs-137", activity_tbq: 0.0074, reference_date: "2015-06-01", serial_no: "LG-3310", manufacturer: "Gaugeline", model: "Level gauge LG-3" }, "in_use", f3, "2015-07-01");
    const s6 = await src("sealed", { nuclide: "Cs-137", activity_tbq: 0.0074, reference_date: "2015-06-01", serial_no: "LG-3311", manufacturer: "Gaugeline", model: "Level gauge LG-3" }, "in_use", f3, "2015-07-01");
    const s7 = await src("unsealed", { nuclide: "I-125", activity_tbq: 0.002, reference_date: day(-10), description: "Seed stock for brachytherapy" }, "in_use", f4, day(-9));
    const s8 = await src("sealed", { nuclide: "Am-241/Be", activity_tbq: 0.74, reference_date: "2012-09-01", serial_no: "NB-0911", manufacturer: "Neutronic Corp", model: "AmBe-20" }, "in_use", f5, "2013-01-20");
    const s9 = await src("sealed", { nuclide: "Cs-137", activity_tbq: 0.074, reference_date: "2012-09-01", serial_no: "DL-4410", manufacturer: "Neutronic Corp", model: "Density logger CS-2" }, "in_use", f5, "2013-01-20");
    await insert(db, "source_history", { source_id: s9.id, status: "stolen", facility_id: f5.id, status_date: day(-6), note: "Reported stolen from a field vehicle; police informed.", recorded_by: registry.id });
    await src("generator", { manufacturer: "Dentix", model: "Intra-oral DX-70", serial_no: "DX-0021", max_kv: 70 }, "disposed", f6, day(-400));

    // Authorizations in different workflow stages.
    const auth = async (v: Record<string, unknown>, sources: { id: string }[], events: [string, string | null, string, string | null, string][], startDaysAgo = 0) => {
      const prefix = v.auth_type === "import" ? "IMP" : v.auth_type === "export" ? "EXP" : "AUTH";
      const a = await insert(db, "authorizations", { ...v, ref_no: await nextRef(db, prefix, true) });
      for (const s of sources) await insert(db, "authorization_sources", { authorization_id: a.id, source_id: s.id });
      // Spread the seeded workflow steps over the days before the decision, one step every few days.
      let n = 0;
      for (const [action, from, to, comment, actor] of events) {
        const at = new Date(Date.now() - startDaysAgo * 864e5 + n++ * 3 * 864e5);
        await insert(db, "authorization_events", { authorization_id: a.id, action, from_status: from, to_status: to, comment, actor, created_at: at });
      }
      return a;
    };
    await auth(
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
    await auth(
      { facility_id: f3.id, auth_type: "registration", practice: "Industrial gauging", scope: "Two fixed Cs-137 level gauges.", status: "under_review", created_by: lic1.id, assigned_officer: lic2.id },
      [s5, s6],
      [["create", null, "draft", null, lic1.id], ["submit", "draft", "submitted", null, lic1.id], ["start_review", "submitted", "under_review", null, lic2.id]],
      20,
    );
    await auth(
      { facility_id: f4.id, auth_type: "import", practice: "Nuclear medicine", scope: "Import of I-125 seeds, up to 2 GBq per shipment.", status: "submitted", created_by: lic2.id },
      [s7],
      [["create", null, "draft", null, lic2.id], ["submit", "draft", "submitted", null, lic2.id]],
      8,
    );
    await auth(
      { facility_id: f5.id, auth_type: "use_licence", practice: "Well logging", scope: "Am-241/Be and Cs-137 logging tools.", status: "draft", created_by: lic1.id },
      [s8, s9],
      [["create", null, "draft", null, lic1.id]],
      2,
    );

    // Inspections, findings and enforcement.
    const i1 = await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f1.id, inspection_type: "routine", status: "completed", scheduled_date: day(-60), conducted_date: day(-58), lead_inspector: insp.id, summary: "Storage and transport practice reviewed; dosimetry records checked.", created_by: insp.id });
    const fd1 = await insert(db, "findings", { inspection_id: i1.id, severity: "major", requirement: "Storage security", description: "Source storage pit lock was not functioning.", due_date: day(-20), created_by: insp.id });
    await insert(db, "findings", { inspection_id: i1.id, severity: "minor", requirement: "Records", description: "Two survey meter calibration certificates missing.", due_date: day(15), created_by: insp.id });
    await insert(db, "findings", { inspection_id: i1.id, severity: "observation", description: "Good practice: daily pre-use checklist in place.", status: "closed", closed_at: day(-58), closure_note: "Observation only.", created_by: insp.id });
    await insert(db, "enforcement_actions", { ref_no: await nextRef(db, "ENF", true), facility_id: f1.id, finding_id: fd1.id, action_type: "directive", status: "open", issued_date: day(-55), due_date: day(-20), description: "Repair the storage pit lock and submit evidence.", created_by: insp.id });
    await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f3.id, inspection_type: "pre_licensing", status: "planned", scheduled_date: day(12), lead_inspector: insp.id, created_by: insp.id });
    await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f5.id, inspection_type: "reactive", status: "planned", scheduled_date: day(2), lead_inspector: insp.id, summary: "Follow-up on stolen density logging source.", created_by: insp.id });
    await insert(db, "inspections", { ref_no: await nextRef(db, "INS", true), facility_id: f2.id, inspection_type: "routine", status: "completed", scheduled_date: day(-200), conducted_date: day(-199), lead_inspector: insp.id, summary: "No findings.", created_by: insp.id });

    await db.query(
      "insert into audit_log (user_id, user_email, action, entity_type, entity_ref, after) values ($1, $2, 'create', 'system', 'seed', $3)",
      [admin.id, "seed-script", JSON.stringify({ note: "Demo data loaded" })],
    );
  });
  console.log(`Seeded demo data. Sign in as admin@radreg.test (and the other *@radreg.test users) with password: ${DEMO_PASSWORD}`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
