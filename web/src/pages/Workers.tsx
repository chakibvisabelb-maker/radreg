import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DOSE_LEVEL_LABELS, DOSE_LIMITS, type DoseLevel } from "@radreg/shared";
import { api, fmtDate, todayIso, useApi } from "../api";
import { DocumentsPanel } from "../components/Documents";
import { Badge, Button, Card, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, useDebounced } from "../components/ui";
import { downloadCsv, parseCsv, toCsv } from "../csv";
import { useSession } from "../session";
import { AuditPanel } from "./Audit";

const LEVEL_TONE: Record<string, "green" | "amber" | "red"> = { normal: "green", investigation: "amber", above_average_limit: "red", above_annual_limit: "red" };
export const DoseBadge = ({ level }: { level: string }) => <Badge tone={LEVEL_TONE[level] ?? "slate"}>{DOSE_LEVEL_LABELS[level as DoseLevel] ?? level}</Badge>;
const msv = (n: number | null | undefined) => (n == null ? "—" : `${Number(n).toFixed(2)} mSv`);

/** Active entries of a reference list, as select options (the stored value is the entry's name). */
function useListOptions(list: string, current?: string) {
  const { data } = useApi<any[]>(`/lookups?list=${list}`);
  const names = (data ?? []).filter((l) => l.active).map((l) => l.name as string);
  if (current && !names.includes(current)) names.push(current);
  return names.map((n) => ({ value: n, label: n }));
}

export function WorkersPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, error, loading, reload } = useApi<any[]>(`/workers?q=${encodeURIComponent(dq)}&year=${year}`);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [ndr, setNdr] = useState<string | null>(null);
  const [ndrError, setNdrError] = useState<string | null>(null);

  async function exchange(direction: "send" | "receive") {
    setNdrError(null);
    try {
      const r = await api(`/doses/ndr/${direction}`, { body: { year } });
      setNdr(direction === "send" ? `Sent to the National Dose Registry: ${r.accepted} accepted, ${r.rejected} rejected (batch ${r.batch}).` : `Received ${r.received} records from the National Dose Registry; ${r.stored} new.`);
      reload();
    } catch (e) {
      setNdrError((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        title="Workers and doses"
        subtitle={`Occupationally exposed workers and their dose records. Limits: ${DOSE_LIMITS.effectiveFiveYearAverage} mSv a year averaged over 5 years, ${DOSE_LIMITS.effectiveYear} mSv in any single year; investigation level ${DOSE_LIMITS.investigationYear} mSv.`}
        actions={
          <>
            {can("integration:use") && <Button onClick={() => exchange("receive")}>Receive from NDR</Button>}
            {can("integration:use") && <Button onClick={() => exchange("send")}>Send to NDR</Button>}
            {can("worker:write") && <Button onClick={() => setImporting(true)}>Import doses (CSV)</Button>}
            {can("worker:write") && <Button variant="primary" onClick={() => setCreating(true)}>Add worker</Button>}
          </>
        }
      />
      {ndr && <div className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">{ndr} <span className="text-sky-700">(simulated)</span></div>}
      <ErrorBox message={ndrError} />
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, national ID, facility…" />
          <div className="w-28"><Select options={[0, 1, 2, 3, 4].map((n) => String(new Date().getFullYear() - n))} value={String(year)} onChange={(e) => setYear(Number(e.target.value))} /></div>
          <Button
            variant="ghost"
            onClick={() =>
              downloadCsv(
                `doses-${year}.csv`,
                toCsv(
                  [{ key: "ref_no", label: "Worker" }, { key: "full_name", label: "Name" }, { key: "national_id", label: "National ID" }, { key: "facility_name", label: "Facility" }, { key: "effective", label: "Effective mSv" }, { key: "lens", label: "Lens mSv" }, { key: "skin", label: "Skin mSv" }, { key: "five_year", label: "5-year mSv" }, { key: "level", label: "Level" }],
                  (data ?? []).map((w) => ({ ...w, ...w.dose })),
                ),
              )
            }
          >
            Export CSV
          </Button>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            onRowClick={(w) => nav(`/workers/${w.id}`)}
            columns={[
              { header: "Ref.", cell: (w) => <span className="font-mono text-xs">{w.ref_no}</span> },
              { header: "Name", cell: (w) => <span data-no-translate>{w.full_name}</span> },
              { header: "Facility", cell: (w) => <span data-no-translate>{w.facility_name ?? "—"}</span> },
              { header: "Class", cell: (w) => w.classification },
              { header: `Effective dose ${year}`, cell: (w) => <span data-no-translate>{msv(w.dose.effective)}</span> },
              { header: "5-year total", cell: (w) => <span data-no-translate>{msv(w.dose.five_year)}</span> },
              { header: "Level", cell: (w) => <DoseBadge level={w.dose.level} /> },
            ]}
          />
        )}
      </Card>
      <Modal title="Add worker" open={creating} onClose={() => setCreating(false)} wide>
        <WorkerForm onCancel={() => setCreating(false)} onSaved={(w) => { setCreating(false); nav(`/workers/${w.id}`); }} />
      </Modal>
      <Modal title="Import dose records" open={importing} onClose={() => setImporting(false)} wide>
        <DoseImport onDone={() => reload()} onClose={() => setImporting(false)} />
      </Modal>
    </>
  );
}

function useFacilityOptions() {
  const { data } = useApi<any[]>("/facilities");
  return (data ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }));
}

function WorkerForm({ initial, onSaved, onCancel }: { initial?: any; onSaved: (w: any) => void; onCancel: () => void }) {
  const facilities = useFacilityOptions();
  const [v, setV] = useState<any>(initial ?? { full_name: "", national_id: "", birth_date: "", gender: "", facility_id: "", occupation: "", classification: "A", active: true });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body = { full_name: v.full_name, national_id: v.national_id ?? "", birth_date: v.birth_date ?? "", gender: v.gender ?? "", facility_id: v.facility_id ?? "", occupation: v.occupation ?? "", classification: v.classification, active: v.active };
        onSaved(initial ? await api(`/workers/${initial.id}`, { method: "PATCH", body }) : await api("/workers", { body }));
      }}
    >
      <Field label="Full name *">
        <Input required value={v.full_name} onChange={set("full_name")} />
      </Field>
      <Field label="National ID" hint="Used to match dose records and the National Dose Registry.">
        <Input value={v.national_id ?? ""} onChange={set("national_id")} />
      </Field>
      <Field label="Date of birth">
        <Input type="date" value={v.birth_date ?? ""} onChange={set("birth_date")} />
      </Field>
      <Field label="Gender">
        <Select placeholder="—" options={["female", "male"]} value={v.gender ?? ""} onChange={set("gender")} />
      </Field>
      <Field label="Employer (facility)">
        <Select placeholder="— none —" options={facilities} value={v.facility_id ?? ""} onChange={set("facility_id")} />
      </Field>
      <Field label="Occupation">
        <Input value={v.occupation ?? ""} onChange={set("occupation")} />
      </Field>
      <Field label="Classification *" hint="Category A: may exceed 6 mSv a year; Category B: others.">
        <Select options={[{ value: "A", label: "Category A" }, { value: "B", label: "Category B" }]} value={v.classification} onChange={set("classification")} />
      </Field>
      {initial && (
        <Field label="Status">
          <Select options={[{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }]} value={String(v.active)} onChange={(e) => setV({ ...v, active: e.target.value === "true" })} />
        </Field>
      )}
    </Form>
  );
}

function DoseImport({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<any[] | null>(null);
  const [service, setService] = useState("");
  const [type, setType] = useState("");
  const services = useListOptions("dosimetry_services");
  const types = useListOptions("dosimeter_types");
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-4 text-sm">
      <p className="text-slate-600">
        CSV columns: <code data-no-translate className="rounded bg-slate-100 px-1">national_id, period_start, period_end, effective_msv, skin_msv, lens_msv</code>, and optionally <code data-no-translate className="rounded bg-slate-100 px-1">dosimeter_type</code> per row. Dates as YYYY-MM-DD. Rows are matched to workers by national ID; duplicates are skipped.
      </p>
      <input
        ref={file}
        type="file"
        accept=".csv,text/csv"
        onChange={async (e) => {
          setError(null);
          setResult(null);
          const f = e.target.files?.[0];
          if (!f) return;
          const parsed = parseCsv(await f.text());
          if (!parsed.length || !("national_id" in parsed[0])) setError("The file has no national_id column.");
          else setRows(parsed);
        }}
      />
      {rows && <p data-no-translate>{rows.length} rows</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Dosimetry service (lab)">
          <Select value={service} onChange={(e) => setService(e.target.value)} options={services} placeholder="Select…" />
        </Field>
        <Field label="Dosimeter type" hint="Used when a row has no dosimeter_type.">
          <Select value={type} onChange={(e) => setType(e.target.value)} options={types} placeholder="Select…" />
        </Field>
      </div>
      <ErrorBox message={error} />
      {result && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
          Imported <span data-no-translate>{result.imported}</span>, skipped <span data-no-translate>{result.skipped}</span>.
          {result.above_investigation > 0 && <div className="mt-1 font-medium text-amber-800">Workers above the investigation level: <span data-no-translate>{result.above_investigation}</span></div>}
          {result.problems.length > 0 && <ul data-no-translate className="mt-1 list-disc ps-5 text-xs text-emerald-800">{result.problems.slice(0, 20).map((p: string) => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Close</Button>
        <Button
          variant="primary"
          disabled={!rows?.length}
          onClick={async () => {
            setError(null);
            try {
              setResult(await api("/doses/import", { body: { rows, dosimetry_service: service, dosimeter_type: type } }));
              onDone();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          Import
        </Button>
      </div>
    </div>
  );
}

export function WorkerDetail() {
  const { id } = useParams();
  const { can } = useSession();
  const { data: w, error, reload } = useApi(`/workers/${id}`);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  if (error) return <ErrorBox message={error} />;
  if (!w) return <Loading />;
  return (
    <>
      <PageHeader
        crumb={{ to: "/workers", label: "Workers and doses" }}
        title={<span data-no-translate>{w.full_name}</span>}
        subtitle={<span className="flex items-center gap-2"><span data-no-translate className="font-mono">{w.ref_no}</span> <DoseBadge level={w.dose.level} /></span>}
        actions={can("worker:write") && (<><Button onClick={() => setEditing(true)}>Edit</Button><Button variant="primary" onClick={() => setAdding(true)}>Add dose record</Button></>)}
      />
      <div className="grid gap-5">
        <Card title="Worker">
          <DetailList
            items={[
              ["National ID", <span data-no-translate>{w.national_id ?? "—"}</span>],
              ["Employer", w.facility_id ? <Link className="text-brand-700 hover:underline" to={`/facilities/${w.facility_id}`} data-no-translate>{w.facility_name}</Link> : "—"],
              ["Occupation", <span data-no-translate>{w.occupation ?? "—"}</span>],
              ["Classification", `Category ${w.classification}`],
              [`Effective dose ${w.year}`, <span data-no-translate>{msv(w.dose.effective)}</span>],
              ["Lens / skin", <span data-no-translate>{msv(w.dose.lens)} / {msv(w.dose.skin)}</span>],
              ["5-year total", <span data-no-translate>{msv(w.dose.five_year)}</span>],
              ["Status", w.active ? "Active" : "Inactive"],
            ]}
          />
        </Card>
        <Card title="Dose records">
          <Table
            rows={w.doses}
            empty="No dose records."
            columns={[
              { header: "Period", cell: (d: any) => <span data-no-translate>{fmtDate(d.period_start)} – {fmtDate(d.period_end)}</span> },
              {
                header: "Effective",
                cell: (d: any) => (
                  <span className="flex flex-wrap items-center gap-2">
                    <span data-no-translate>{msv(d.effective_msv)}</span>
                    {d.above_investigation && <Badge tone="amber">Above investigation level</Badge>}
                  </span>
                ),
              },
              { header: "Lens", cell: (d: any) => <span data-no-translate>{msv(d.lens_msv)}</span> },
              { header: "Skin", cell: (d: any) => <span data-no-translate>{msv(d.skin_msv)}</span> },
              { header: "Source", cell: (d: any) => <Badge tone={d.origin === "ndr" ? "blue" : "slate"}>{d.origin === "ndr" ? "NDR" : d.origin === "import" ? "Import" : "Manual"}</Badge> },
              { header: "Dosimeter", cell: (d: any) => <span data-no-translate>{d.dosimeter_type ?? "—"}</span> },
              { header: "Dosimetry service", cell: (d: any) => <span data-no-translate>{d.dosimetry_service ?? "—"}</span> },
            ]}
          />
        </Card>
        <DocumentsPanel entityType="worker" entityId={w.id} />
        {can("audit:read") && <AuditPanel entityType="worker" entityId={w.id} />}
      </div>
      <Modal title="Edit worker" open={editing} onClose={() => setEditing(false)} wide>
        <WorkerForm initial={w} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
      </Modal>
      <Modal title="Add dose record" open={adding} onClose={() => setAdding(false)}>
        <DoseForm workerId={w.id} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />
      </Modal>
    </>
  );
}

function DoseForm({ workerId, onSaved, onCancel }: { workerId: string; onSaved: () => void; onCancel: () => void }) {
  const [v, setV] = useState({ period_start: `${todayIso().slice(0, 7)}-01`, period_end: todayIso(), effective_msv: "", lens_msv: "", skin_msv: "", dosimeter_type: "", dosimetry_service: "" });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const services = useListOptions("dosimetry_services");
  const types = useListOptions("dosimeter_types");
  return (
    <Form onCancel={onCancel} onSubmit={async () => { await api(`/workers/${workerId}/doses`, { body: v }); onSaved(); }}>
      <Field label="Period start *"><Input type="date" required value={v.period_start} onChange={set("period_start")} /></Field>
      <Field label="Period end *"><Input type="date" required value={v.period_end} onChange={set("period_end")} /></Field>
      <Field label="Effective dose (mSv) *"><Input type="number" step="any" min="0" required value={v.effective_msv} onChange={set("effective_msv")} /></Field>
      <Field label="Lens dose (mSv)"><Input type="number" step="any" min="0" value={v.lens_msv} onChange={set("lens_msv")} /></Field>
      <Field label="Skin dose (mSv)"><Input type="number" step="any" min="0" value={v.skin_msv} onChange={set("skin_msv")} /></Field>
      <Field label="Dosimeter type"><Select value={v.dosimeter_type} onChange={set("dosimeter_type")} options={types} placeholder="Select…" /></Field>
      <Field label="Dosimetry service (lab)"><Select value={v.dosimetry_service} onChange={set("dosimetry_service")} options={services} placeholder="Select…" /></Field>
    </Form>
  );
}
