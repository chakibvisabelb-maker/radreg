import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CHECKLIST_RESULTS, ENFORCEMENT_TYPES, FINDING_SEVERITIES, INSPECTION_STATUSES, INSPECTION_TYPES, label, type ChecklistItem } from "@radreg/shared";
import { api, fmtDate, todayIso, useApi } from "../api";
import {
  Badge, Button, Card, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced,
} from "../components/ui";
import { DocumentsPanel } from "../components/Documents";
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
  const [v, setV] = useState({ action_type: "notice_of_violation", status: "open", issued_date: todayIso(), due_date: "", amount: "", description: "", authorization_id: "" });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const { data: facility } = useApi<any>(`/facilities/${facilityId}`);
  const licences = (facility?.authorizations ?? []).filter((a: any) => a.status === "approved" || a.status === "suspended");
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
      {(v.action_type === "suspension" || v.action_type === "revocation" || v.action_type === "facility_closure") && (
        <Field label="Licence concerned">
          <Select placeholder="— none —" options={licences.map((a: any) => ({ value: a.id, label: a.ref_no }))} value={v.authorization_id} onChange={set("authorization_id")} />
        </Field>
      )}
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
              <span data-no-translate>{i.facility_ref} · {i.facility_name}</span>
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
        <ChecklistPanel inspection={i} canWrite={write} onSaved={reload} />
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
                className: "text-end",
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
        <DocumentsPanel entityType="inspection" entityId={i.id} />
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

const RESULT_LABEL: Record<string, string> = { compliant: "Compliant", non_compliant: "Non-compliant", not_applicable: "N/A" };

/** Electronic checklist: answers per item; non-compliant items can raise findings in one step. */
function ChecklistPanel({ inspection, canWrite, onSaved }: { inspection: any; canWrite: boolean; onSaved: () => void }) {
  const { data: templates } = useApi<any[]>("/checklists");
  const [templateId, setTemplateId] = useState<string>(inspection.checklist_template_id ?? "");
  const [answers, setAnswers] = useState<Record<string, { result: string; note?: string }>>(inspection.checklist_answers ?? {});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const closed = inspection.status === "completed" || inspection.status === "cancelled";
  const editable = canWrite && !closed;
  const tpl = templates?.find((t) => t.id === templateId) ?? inspection.checklist;
  const items: ChecklistItem[] = tpl?.items ?? [];
  const sections = [...new Set(items.map((i) => i.section))];
  const answered = items.filter((i) => answers[i.id]).length;
  const nonCompliant = items.filter((i) => answers[i.id]?.result === "non_compliant").length;

  async function save(raise: boolean) {
    setError(null);
    setSaved(null);
    try {
      const r = await api(`/inspections/${inspection.id}/checklist`, { method: "PUT", body: { template_id: templateId, answers, raise_findings: raise } });
      setSaved(raise ? `Saved. ${r.findings_raised} finding(s) raised.` : "Saved.");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!tpl && !editable) return null;
  return (
    <Card
      title="Inspection checklist"
      actions={tpl && <span className="text-xs text-slate-500"><span data-no-translate>{answered}/{items.length}</span> answered · <span data-no-translate>{nonCompliant}</span> non-compliant</span>}
    >
      {editable && (
        <div className="mb-4 max-w-sm">
          <Select placeholder="Choose a checklist…" options={(templates ?? []).filter((t) => t.active).map((t) => ({ value: t.id, label: t.name }))} value={templateId} onChange={(e) => setTemplateId(e.target.value)} />
        </div>
      )}
      {sections.map((sec) => (
        <div key={sec} className="mb-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500" data-no-translate>{sec}</h3>
          <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
            {items.filter((it) => it.section === sec).map((it) => {
              const a = answers[it.id];
              return (
                <li key={it.id} className="grid gap-2 px-3 py-2 text-sm sm:grid-cols-[1fr_auto]">
                  <div data-no-translate><span className="me-2 font-mono text-xs text-slate-400">{it.id}</span>{it.text}</div>
                  <div className="flex gap-1">
                    {CHECKLIST_RESULTS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        disabled={!editable}
                        onClick={() => setAnswers({ ...answers, [it.id]: { ...a, result: r } })}
                        className={`rounded border px-2 py-0.5 text-xs ${a?.result === r ? (r === "compliant" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : r === "non_compliant" ? "border-red-300 bg-red-50 text-red-800" : "border-slate-300 bg-slate-100 text-slate-700") : "border-slate-200 text-slate-500 hover:bg-slate-50"} disabled:cursor-default`}
                      >
                        {RESULT_LABEL[r]}
                      </button>
                    ))}
                  </div>
                  {a?.result === "non_compliant" && (
                    <div className="sm:col-span-2">
                      <Input placeholder="Describe the non-compliance" disabled={!editable} value={a.note ?? ""} onChange={(e) => setAnswers({ ...answers, [it.id]: { ...a, note: e.target.value } })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <ErrorBox message={error} />
      {saved && <p className="text-sm text-emerald-700">{saved}</p>}
      {editable && tpl && (
        <div className="mt-3 flex justify-end gap-2">
          <Button onClick={() => save(false)}>Save checklist</Button>
          <Button variant="primary" disabled={nonCompliant === 0} onClick={() => save(true)}>Save and raise findings</Button>
        </div>
      )}
    </Card>
  );
}

export function InspectionProgrammePage() {
  const nav = useNavigate();
  const { can } = useSession();
  const { data, error, loading } = useApi<any[]>("/inspections/programme");
  const rows = [...(data ?? [])].sort((a, b) => a.next_due.localeCompare(b.next_due));
  return (
    <>
      <PageHeader
        title="Inspection programme"
        subtitle="Risk-based: facilities with higher-category sources or high-risk practices are inspected more often (Category 1 every year, Category 2 or high-risk practice every 2 years, Category 3 every 3 years, others every 5 years)."
      />
      <Card>
        <ErrorBox message={error} />
        {loading && !data ? <Loading /> : (
          <Table
            rows={rows.map((r) => ({ ...r, id: r.facility_id }))}
            onRowClick={(r) => nav(`/facilities/${r.facility_id}`)}
            columns={[
              { header: "Facility", cell: (r: any) => <span data-no-translate><span className="font-mono text-xs">{r.facility_ref}</span> · {r.facility_name}</span> },
              { header: "Practice", cell: (r: any) => r.practice },
              { header: "Highest category", cell: (r: any) => (r.highest_category ? <Badge tone={r.highest_category <= 2 ? "red" : r.highest_category === 3 ? "violet" : "slate"}>{`Category ${r.highest_category}`}</Badge> : "—") },
              { header: "Risk", cell: (r: any) => <Badge tone={r.risk === "high" ? "red" : r.risk === "medium" ? "amber" : "green"}>{label(r.risk)}</Badge> },
              { header: "Interval", cell: (r: any) => <span><span data-no-translate>{r.interval_months}</span> months</span> },
              { header: "Last inspected", cell: (r: any) => fmtDate(r.last_inspected) },
              { header: "Next due", cell: (r: any) => <span className={r.overdue ? "font-medium text-red-700" : ""}>{fmtDate(r.next_due)}{r.overdue && " (overdue)"}</span> },
              {
                header: "Planned",
                cell: (r: any) =>
                  r.planned_date ? fmtDate(r.planned_date) : can("inspection:write") ? (
                    <Button variant="ghost" onClick={(e) => { e.stopPropagation(); nav(`/inspections?new=${r.facility_id}`); }}>Plan</Button>
                  ) : "—",
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}
