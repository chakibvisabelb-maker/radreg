import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ENFORCEMENT_TYPES, FINDING_SEVERITIES, INSPECTION_STATUSES, INSPECTION_TYPES, label } from "@radreg/shared";
import { api, fmtDate, todayIso, useApi } from "../api";
import {
  Badge, Button, Card, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced,
} from "../components/ui";
import { useSession } from "../session";
import { AuditPanel } from "./Audit";

export function InspectionsPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data, error, loading } = useApi<any[]>(`/inspections?q=${encodeURIComponent(dq)}`);
  const newFor = params.get("new");
  const [open, setOpen] = useState(newFor !== null);
  const close = () => {
    setOpen(false);
    setParams({});
  };
  const today = todayIso();

  return (
    <>
      <PageHeader
        title="Inspections"
        subtitle="Planned and completed inspections, with findings and follow-up."
        actions={can("inspection:write") && <Button variant="primary" onClick={() => setOpen(true)}>Plan inspection</Button>}
      />
      <Card>
        <div className="mb-3">
          <SearchBox value={q} onChange={setQ} placeholder="Search reference or facility…" />
        </div>
        <ErrorBox message={error} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            onRowClick={(r) => nav(`/inspections/${r.id}`)}
            columns={[
              { header: "Ref.", cell: (r) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Facility", cell: (r) => r.facility_name },
              { header: "Type", cell: (r) => label(r.inspection_type) },
              {
                header: "Date",
                cell: (r) => (
                  <span className={r.status === "planned" && r.scheduled_date < today ? "text-red-600" : ""}>
                    {fmtDate(r.conducted_date ?? r.scheduled_date)}
                  </span>
                ),
              },
              { header: "Lead inspector", cell: (r) => r.lead_inspector_name ?? "—" },
              { header: "Findings", cell: (r) => (r.finding_count ? `${r.open_findings} open / ${r.finding_count}` : "—") },
              { header: "Status", cell: (r) => <Badge value={r.status} /> },
            ]}
          />
        )}
      </Card>
      <Modal title="Plan inspection" open={open} onClose={close} wide>
        <InspectionForm facilityId={newFor ?? undefined} onCancel={close} onSaved={(i) => { close(); nav(`/inspections/${i.id}`); }} />
      </Modal>
    </>
  );
}

function InspectionForm({ initial, facilityId, onSaved, onCancel }: { initial?: any; facilityId?: string; onSaved: (i: any) => void; onCancel: () => void }) {
  const { data: facilities } = useApi<any[]>("/facilities");
  const { data: people } = useApi<any[]>("/users/directory");
  const { user } = useSession();
  const [v, setV] = useState<any>(
    initial ?? { facility_id: facilityId ?? "", inspection_type: "routine", status: "planned", scheduled_date: todayIso(), conducted_date: "", lead_inspector: user!.role === "inspector" ? user!.id : "", summary: "" },
  );
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body = {
          facility_id: v.facility_id,
          inspection_type: v.inspection_type,
          status: v.status,
          scheduled_date: v.scheduled_date,
          conducted_date: v.conducted_date ?? "",
          lead_inspector: v.lead_inspector ?? "",
          summary: v.summary ?? "",
        };
        onSaved(initial ? await api(`/inspections/${initial.id}`, { method: "PATCH", body }) : await api("/inspections", { body }));
      }}
    >
      <Field label="Facility *" wide>
        <Select
          required
          disabled={!!initial}
          placeholder="— choose facility —"
          options={(facilities ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }))}
          value={v.facility_id}
          onChange={set("facility_id")}
        />
      </Field>
      <Field label="Type *">
        <Select options={INSPECTION_TYPES} value={v.inspection_type} onChange={set("inspection_type")} />
      </Field>
      <Field label="Status *">
        <Select options={INSPECTION_STATUSES} value={v.status} onChange={set("status")} />
      </Field>
      <Field label="Scheduled date *">
        <Input type="date" required value={v.scheduled_date} onChange={set("scheduled_date")} />
      </Field>
      <Field label="Date conducted" hint="Required to complete the inspection.">
        <Input type="date" value={v.conducted_date ?? ""} onChange={set("conducted_date")} />
      </Field>
      <Field label="Lead inspector">
        <Select
          placeholder="— unassigned —"
          options={(people ?? []).filter((p) => p.role === "inspector" || p.role === "admin").map((p) => ({ value: p.id, label: p.full_name }))}
          value={v.lead_inspector ?? ""}
          onChange={set("lead_inspector")}
        />
      </Field>
      <Field label="Summary / report" wide>
        <Textarea rows={4} value={v.summary ?? ""} onChange={set("summary")} />
      </Field>
    </Form>
  );
}

function FindingForm({ inspectionId, onSaved, onCancel }: { inspectionId: string; onSaved: () => void; onCancel: () => void }) {
  const [v, setV] = useState({ severity: "minor", requirement: "", description: "", due_date: "" });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form onCancel={onCancel} submitLabel="Add finding" onSubmit={async () => { await api(`/inspections/${inspectionId}/findings`, { body: v }); onSaved(); }}>
      <Field label="Severity *">
        <Select options={FINDING_SEVERITIES} value={v.severity} onChange={set("severity")} />
      </Field>
      <Field label="Corrective action due">
        <Input type="date" value={v.due_date} onChange={set("due_date")} />
      </Field>
      <Field label="Requirement / area" wide>
        <Input value={v.requirement} onChange={set("requirement")} placeholder="e.g. Source security, dosimetry, records" />
      </Field>
      <Field label="Description *" wide>
        <Textarea required value={v.description} onChange={set("description")} />
      </Field>
    </Form>
  );
}

function CloseFindingForm({ finding, onSaved, onCancel }: { finding: any; onSaved: () => void; onCancel: () => void }) {
  const [note, setNote] = useState("");
  return (
    <Form onCancel={onCancel} submitLabel="Close finding" onSubmit={async () => { await api(`/findings/${finding.id}`, { method: "PATCH", body: { status: "closed", closure_note: note } }); onSaved(); }}>
      <p className="text-sm text-slate-600 sm:col-span-2">{finding.description}</p>
      <Field label="How was it resolved? *" wide>
        <Textarea required value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Form>
  );
}

export function EnforcementForm({ facilityId, findingId, onSaved, onCancel }: { facilityId: string; findingId?: string; onSaved: () => void; onCancel: () => void }) {
  const [v, setV] = useState({ action_type: "notice_of_violation", status: "open", issued_date: todayIso(), due_date: "", amount: "", description: "" });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form
      onCancel={onCancel}
      submitLabel="Issue action"
      onSubmit={async () => {
        await api("/enforcement", { body: { ...v, facility_id: facilityId, finding_id: findingId ?? "" } });
        onSaved();
      }}
    >
      <Field label="Action *">
        <Select options={ENFORCEMENT_TYPES} value={v.action_type} onChange={set("action_type")} />
      </Field>
      <Field label="Issued *">
        <Input type="date" required value={v.issued_date} onChange={set("issued_date")} />
      </Field>
      <Field label="Compliance due">
        <Input type="date" value={v.due_date} onChange={set("due_date")} />
      </Field>
      {v.action_type === "fine" && (
        <Field label="Amount">
          <Input type="number" min="0" step="any" value={v.amount} onChange={set("amount")} />
        </Field>
      )}
      <Field label="Required action / description *" wide>
        <Textarea required value={v.description} onChange={set("description")} />
      </Field>
    </Form>
  );
}

export function InspectionDetail() {
  const { id } = useParams();
  const { can } = useSession();
  const { data: i, error, reload } = useApi(`/inspections/${id}`);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<any>(null);
  const [enforcing, setEnforcing] = useState<any>(null);
  if (error) return <ErrorBox message={error} />;
  if (!i) return <Loading />;
  const write = can("inspection:write");

  return (
    <>
      <PageHeader
        crumb={{ to: "/inspections", label: "Inspections" }}
        title={
          <span className="flex items-center gap-3">
            {i.ref_no} <Badge value={i.status} />
          </span>
        }
        subtitle={
          <>
            {label(i.inspection_type)} inspection of{" "}
            <Link to={`/facilities/${i.facility_id}`} className="text-brand-700 hover:underline">
              {i.facility_ref} · {i.facility_name}
            </Link>
          </>
        }
        actions={write && (<><Button onClick={() => setEditing(true)}>Edit / record results</Button><Button variant="primary" onClick={() => setAdding(true)}>Add finding</Button></>)}
      />
      <div className="grid gap-5">
        <Card title="Inspection">
          <DetailList
            items={[
              ["Scheduled", fmtDate(i.scheduled_date)],
              ["Conducted", fmtDate(i.conducted_date)],
              ["Lead inspector", i.lead_inspector_name],
              ["Summary", <span className="whitespace-pre-wrap">{i.summary ?? "—"}</span>],
            ]}
          />
        </Card>
        <Card title={`Findings (${i.findings.length})`}>
          <Table
            rows={i.findings}
            empty="No findings recorded."
            columns={[
              { header: "Severity", cell: (f: any) => <Badge value={f.severity} /> },
              { header: "Area", cell: (f: any) => f.requirement ?? "—" },
              { header: "Description", cell: (f: any) => <div className="max-w-md">{f.description}{f.closure_note && <div className="mt-1 text-xs text-slate-500">Resolved: {f.closure_note}</div>}</div> },
              { header: "Due", cell: (f: any) => <span className={f.overdue ? "font-medium text-red-600" : ""}>{fmtDate(f.due_date)}{f.overdue && " (overdue)"}</span> },
              { header: "Status", cell: (f: any) => <Badge value={f.status} /> },
              {
                header: "",
                cell: (f: any) =>
                  f.status === "open" && (
                    <div className="flex justify-end gap-1">
                      {write && <Button variant="ghost" onClick={() => setClosing(f)}>Close</Button>}
                      {can("enforcement:write") && f.severity !== "observation" && <Button variant="ghost" onClick={() => setEnforcing(f)}>Enforce</Button>}
                    </div>
                  ),
                className: "text-right",
              },
            ]}
          />
        </Card>
        <Card title="Enforcement arising from this inspection">
          <Table
            rows={i.enforcement}
            empty="None."
            columns={[
              { header: "Ref.", cell: (e: any) => <span className="font-mono text-xs">{e.ref_no}</span> },
              { header: "Action", cell: (e: any) => label(e.action_type) },
              { header: "Issued", cell: (e: any) => fmtDate(e.issued_date) },
              { header: "Due", cell: (e: any) => fmtDate(e.due_date) },
              { header: "Status", cell: (e: any) => <Badge value={e.status} /> },
            ]}
          />
        </Card>
        {can("audit:read") && <AuditPanel entityType="inspection" entityId={i.id} />}
      </div>
      <Modal title="Edit inspection" open={editing} onClose={() => setEditing(false)} wide>
        <InspectionForm initial={i} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
      </Modal>
      <Modal title="Add finding" open={adding} onClose={() => setAdding(false)}>
        <FindingForm inspectionId={i.id} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />
      </Modal>
      <Modal title="Close finding" open={!!closing} onClose={() => setClosing(null)}>
        {closing && <CloseFindingForm finding={closing} onCancel={() => setClosing(null)} onSaved={() => { setClosing(null); reload(); }} />}
      </Modal>
      <Modal title="Issue enforcement action" open={!!enforcing} onClose={() => setEnforcing(null)}>
        {enforcing && <EnforcementForm facilityId={i.facility_id} findingId={enforcing.id} onCancel={() => setEnforcing(null)} onSaved={() => { setEnforcing(null); reload(); }} />}
      </Modal>
    </>
  );
}
