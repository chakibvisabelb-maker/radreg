import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ACTION_LABELS,
  availableActions,
  canDerive,
  checkTransition,
  label,
  REQUEST_GROUP_LABELS,
  REQUEST_KIND_LABELS,
  TRANSITIONS,
  WORKFLOW_STEP_LABELS,
  WORKFLOW_STEPS,
  type AuthAction,
  type RequestGroup,
  type WorkflowStep,
} from "@radreg/shared";
import { api, ApiError, fmtActivity, fmtDate, fmtDateTime, useApi } from "../api";
import {
  Badge, Button, Card, cx, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced,
} from "../components/ui";
import { useSession } from "../session";
import { DocumentsPanel } from "../components/Documents";
import { AuditPanel } from "./Audit";

const kindLabel = (k: string) => REQUEST_KIND_LABELS[k as keyof typeof REQUEST_KIND_LABELS] ?? label(k);

export function useRequestTypes() {
  return useApi<any[]>("/request-types");
}

export function AuthorizationsPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const type = params.get("type") ?? "";
  const group = params.get("group") ?? "";
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data: types } = useRequestTypes();
  const { data, error, loading } = useApi<any[]>(`/authorizations?q=${encodeURIComponent(dq)}&type=${type}&group=${group}`);
  const newFor = params.get("new");
  const [open, setOpen] = useState(newFor !== null);
  const close = () => {
    setOpen(false);
    const next = new URLSearchParams(params);
    next.delete("new");
    setParams(next);
  };
  const current = types?.find((t) => t.key === type);
  const title = current ? current.name : group ? REQUEST_GROUP_LABELS[group as RequestGroup] : "All regulatory processes";

  return (
    <>
      <PageHeader
        title={title}
        subtitle="Application, assignment, verification, decision, letter and certificate — then renewal, amendment or withdrawal."
        actions={can("authorization:write") && <Button variant="primary" onClick={() => setOpen(true)}>New application</Button>}
      />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <div className="min-w-64 flex-1">
            <SearchBox value={q} onChange={setQ} placeholder="Search reference or facility…" />
          </div>
          <div className="w-56"><Select
            placeholder="All types"
            options={(types ?? []).map((t) => ({ value: t.key, label: t.name }))}
            value={type}
            onChange={(e) => setParams(e.target.value ? { type: e.target.value } : {})}
          /></div>
        </div>
        <ErrorBox message={error} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            onRowClick={(r) => nav(`/authorizations/${r.id}`)}
            columns={[
              { header: "Ref.", cell: (r) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Type", cell: (r) => r.type_name },
              { header: "Trigger", cell: (r) => kindLabel(r.request_kind) },
              { header: "Facility", cell: (r) => <span data-no-translate>{r.facility_name}</span> },
              { header: "Officer", cell: (r) => <span data-no-translate>{r.assigned_officer_name ?? "—"}</span> },
              { header: "Valid", cell: (r) => (r.valid_from ? `${fmtDate(r.valid_from)} – ${fmtDate(r.valid_until)}` : "—") },
              { header: "Status", cell: (r) => <Badge value={r.effective_status} /> },
            ]}
          />
        )}
      </Card>
      <Modal title="New application" open={open} onClose={close} wide>
        <AuthorizationForm
          facilityId={newFor || undefined}
          type={type || undefined}
          onCancel={close}
          onSaved={(a) => {
            close();
            nav(`/authorizations/${a.id}`);
          }}
        />
      </Modal>
    </>
  );
}

function CheckList({ items, selected, onToggle, empty }: { items: { id: string; label: ReactNode }[]; selected: string[]; onToggle: (id: string) => void; empty: string }) {
  if (items.length === 0) return <div className="text-sm text-slate-400">{empty}</div>;
  return (
    <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
      {items.map((it) => (
        <label key={it.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={selected.includes(it.id)} onChange={() => onToggle(it.id)} />
          {it.label}
        </label>
      ))}
    </div>
  );
}

function AuthorizationForm({ initial, facilityId, type, onSaved, onCancel }: { initial?: any; facilityId?: string; type?: string; onSaved: (a: any) => void; onCancel: () => void }) {
  const { data: facilities } = useApi<any[]>("/facilities");
  const { data: officers } = useApi<any[]>("/users/directory");
  const { data: types } = useRequestTypes();
  const { data: practices } = useApi<any[]>("/lookups?list=practices");
  const { data: workers } = useApi<any[]>("/workers");
  const [v, setV] = useState<any>(() =>
    initial
      ? { ...initial, source_ids: initial.sources.map((s: any) => s.id), worker_ids: initial.workers.map((w: any) => w.id) }
      : {
          facility_id: facilityId ?? "", auth_type: type ?? "use_licence", practice: "", scope: "", conditions: "", valid_from: "", valid_until: "",
          assigned_officer: "", source_ids: [], worker_ids: [], to_facility_id: "", transfer_type: "", counterpart: "", return_due: "",
        },
  );
  const { data: facility } = useApi<any>(v.facility_id ? `/facilities/${v.facility_id}` : null);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const toggle = (k: "source_ids" | "worker_ids") => (id: string) =>
    setV({ ...v, [k]: v[k].includes(id) ? v[k].filter((x: string) => x !== id) : [...v[k], id] });
  const rt = types?.find((t) => t.key === v.auth_type);
  const itemKinds: string[] = rt?.items ?? [];
  const facilitySources = facility && facility.id === v.facility_id ? facility.sources.filter((s: any) => itemKinds.includes(s.kind)) : [];
  const facilityWorkers = (workers ?? []).filter((w) => w.facility_id === v.facility_id);
  const practiceOptions = [...new Set([...(practices ?? []).filter((p) => p.active).map((p) => p.name), ...(v.practice ? [v.practice] : [])])];

  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body = {
          facility_id: v.facility_id,
          auth_type: v.auth_type,
          practice: v.practice ?? "",
          scope: v.scope ?? "",
          conditions: v.conditions ?? "",
          valid_from: v.valid_from ?? "",
          valid_until: v.valid_until ?? "",
          assigned_officer: v.assigned_officer ?? "",
          source_ids: v.source_ids,
          worker_ids: v.worker_ids,
          to_facility_id: v.auth_type === "transfer" ? v.to_facility_id ?? "" : "",
          transfer_type: v.auth_type === "transfer" ? v.transfer_type ?? "" : "",
          counterpart: v.counterpart ?? "",
          return_due: v.auth_type === "transfer" && v.transfer_type === "temporary" ? v.return_due ?? "" : "",
        };
        onSaved(initial ? await api(`/authorizations/${initial.id}`, { method: "PATCH", body }) : await api("/authorizations", { body }));
      }}
    >
      <Field label="Process type *" wide>
        <Select
          disabled={!!initial}
          options={(types ?? []).filter((t) => t.active || t.key === v.auth_type).map((t) => ({ value: t.key, label: `${REQUEST_GROUP_LABELS[t.grp as RequestGroup]} · ${t.name}` }))}
          value={v.auth_type}
          onChange={(e) => setV({ ...v, auth_type: e.target.value, source_ids: [], worker_ids: [] })}
        />
      </Field>
      <Field label="Facility *" wide>
        <Select
          required
          disabled={!!initial}
          placeholder="— choose facility —"
          options={(facilities ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }))}
          value={v.facility_id}
          onChange={(e) => {
            const f = facilities?.find((x) => x.id === e.target.value);
            setV({ ...v, facility_id: e.target.value, source_ids: [], worker_ids: [], practice: v.practice || f?.practice || "" });
          }}
        />
      </Field>
      <Field label="Practice *">
        <Select placeholder="— choose practice —" options={practiceOptions.map((p) => ({ value: p, label: p }))} value={v.practice ?? ""} onChange={set("practice")} />
      </Field>
      <Field label="Assigned licensing officer">
        <Select
          placeholder="— unassigned —"
          options={(officers ?? []).filter((o) => o.permissions.includes("authorization:write")).map((o) => ({ value: o.id, label: o.full_name }))}
          value={v.assigned_officer ?? ""}
          onChange={set("assigned_officer")}
        />
      </Field>
      {v.auth_type === "transfer" && (
        <>
          <Field label="Receiving facility *">
            <Select
              placeholder="— choose facility —"
              options={(facilities ?? []).filter((f) => f.id !== v.facility_id).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }))}
              value={v.to_facility_id ?? ""}
              onChange={set("to_facility_id")}
            />
          </Field>
          <Field label="Transfer type *">
            <Select placeholder="—" options={[{ value: "permanent", label: "Permanent" }, { value: "temporary", label: "Temporary" }]} value={v.transfer_type ?? ""} onChange={set("transfer_type")} />
          </Field>
          {v.transfer_type === "temporary" && (
            <Field label="Return due *">
              <Input type="date" value={v.return_due ?? ""} onChange={set("return_due")} />
            </Field>
          )}
        </>
      )}
      {["import", "export", "transfer", "transport"].includes(v.auth_type) && (
        <Field label={v.auth_type === "import" ? "Exporter / supplier" : v.auth_type === "export" ? "Importer / recipient abroad" : "Counterpart / carrier"}>
          <Input value={v.counterpart ?? ""} onChange={set("counterpart")} />
        </Field>
      )}
      <Field label="Scope of the application" wide>
        <Textarea value={v.scope ?? ""} onChange={set("scope")} />
      </Field>
      <Field label="Requested valid from">
        <Input type="date" value={v.valid_from ?? ""} onChange={set("valid_from")} />
      </Field>
      <Field label="Requested valid until">
        <Input type="date" value={v.valid_until ?? ""} onChange={set("valid_until")} />
      </Field>
      {itemKinds.some((k) => k !== "worker") && (
        <div className="sm:col-span-2">
          <div className="mb-1 text-xs font-medium text-slate-600">Items covered ({itemKinds.filter((k) => k !== "worker").map(label).join(", ")})</div>
          {!v.facility_id ? (
            <div className="text-sm text-slate-400">Choose a facility first.</div>
          ) : (
            <CheckList
              items={facilitySources.map((s: any) => ({
                id: s.id,
                label: (
                  <span>
                    <span className="font-mono text-xs">{s.ref_no}</span> {s.nuclide ?? s.model} {s.current_activity_tbq != null && `· ${fmtActivity(s.current_activity_tbq)}`}
                  </span>
                ),
              }))}
              selected={v.source_ids}
              onToggle={toggle("source_ids")}
              empty="No matching items recorded at this facility. Add them in the inventory first."
            />
          )}
        </div>
      )}
      {itemKinds.includes("worker") && (
        <div className="sm:col-span-2">
          <div className="mb-1 text-xs font-medium text-slate-600">Workers covered</div>
          <CheckList
            items={facilityWorkers.map((w) => ({ id: w.id, label: <span data-no-translate><span className="font-mono text-xs">{w.ref_no}</span> {w.full_name}</span> }))}
            selected={v.worker_ids}
            onToggle={toggle("worker_ids")}
            empty={v.facility_id ? "No workers recorded at this facility." : "Choose a facility first."}
          />
        </div>
      )}
    </Form>
  );
}

function TermsForm({ auth, onDone, onCancel }: { auth: any; onDone: () => void; onCancel: () => void }) {
  const [conditions, setConditions] = useState(auth.conditions ?? auth.request_type.default_terms ?? "");
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        await api(`/authorizations/${auth.id}`, { method: "PATCH", body: { conditions } });
        onDone();
      }}
    >
      <Field label="Authorization terms and conditions" wide hint="Printed on the authorization letter and certificate.">
        <Textarea rows={8} value={conditions} onChange={(e) => setConditions(e.target.value)} />
      </Field>
    </Form>
  );
}

function AssignmentForm({ auth, step, onDone, onCancel }: { auth: any; step: "verification" | "decision"; onDone: () => void; onCancel: () => void }) {
  const { data: users } = useApi<any[]>("/users/directory");
  const [v, setV] = useState({ assignee: "", due_date: "", note: "" });
  const perm = step === "decision" ? "authorization:decide" : "authorization:write";
  return (
    <Form
      submitLabel="Assign"
      onCancel={onCancel}
      onSubmit={async () => {
        await api(`/authorizations/${auth.id}/assignments`, { body: { step, ...v } });
        onDone();
      }}
    >
      <Field label={step === "decision" ? "Deciding officer *" : "Verifying officer *"} wide>
        <Select
          required
          placeholder="— choose —"
          options={(users ?? []).filter((u) => u.permissions.includes(perm) && (step !== "decision" || u.id !== auth.created_by)).map((u) => ({ value: u.id, label: u.full_name }))}
          value={v.assignee}
          onChange={(e) => setV({ ...v, assignee: e.target.value })}
        />
      </Field>
      <Field label="Due date">
        <Input type="date" value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} />
      </Field>
      <Field label="Note" wide>
        <Textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
      </Field>
    </Form>
  );
}

function ReviewForm({ auth, doc, onDone, onCancel }: { auth: any; doc: any; onDone: () => void; onCancel: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const send = async (review_status: "verified" | "rejected") => {
    try {
      await api(`/authorizations/${auth.id}/documents/${doc.id}/review`, { body: { review_status, review_note: note } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        <a data-no-translate className="text-brand-700 hover:underline" href={`/api/documents/${doc.id}`}>{doc.filename}</a>
      </p>
      <Field label="Note (required to reject)">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ErrorBox message={error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={() => send("rejected")}>Reject</Button>
        <Button variant="primary" onClick={() => send("verified")}>Verify</Button>
      </div>
    </div>
  );
}

function TransitionDialog({ auth, action, onDone, onCancel }: { auth: any; action: AuthAction; onDone: () => void; onCancel: () => void }) {
  const [comment, setComment] = useState("");
  const months = auth.request_type?.validity_months;
  const start = auth.valid_from ?? new Date().toISOString().slice(0, 10);
  const suggestedUntil = (() => {
    if (auth.valid_until || !months) return auth.valid_until ?? "";
    const d = new Date(`${start}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
  })();
  const [validFrom, setValidFrom] = useState(start);
  const [validUntil, setValidUntil] = useState(suggestedUntil);
  const rule = TRANSITIONS[action];
  // Withdrawing an issued licence is a decision and needs a recorded reason.
  const reasonRequired = rule.commentRequired || (action === "withdraw" && (auth.status === "approved" || auth.status === "suspended"));
  return (
    <Form
      submitLabel={action === "withdraw" ? "Withdrawal" : ACTION_LABELS[action]}
      onCancel={onCancel}
      onSubmit={async () => {
        await api(`/authorizations/${auth.id}/transition`, { body: { action, comment, valid_from: validFrom, valid_until: validUntil } });
        onDone();
      }}
    >
      <p className="text-sm text-slate-600 sm:col-span-2">
        Status will change from <Badge value={auth.status} /> to <Badge value={rule.to} />.
      </p>
      {action === "approve" && (
        <>
          <Field label="Valid from *">
            <Input type="date" required value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
          </Field>
          <Field label="Valid until *" hint={months ? `Standard validity: ${months} months` : undefined}>
            <Input type="date" required value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </Field>
        </>
      )}
      <Field label={reasonRequired ? "Reason *" : "Comment"} wide>
        <Textarea required={reasonRequired} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
    </Form>
  );
}

function Stepper({ progress, current, onSelect, selected }: { progress: Record<WorkflowStep, boolean>; current: WorkflowStep; selected: WorkflowStep; onSelect: (s: WorkflowStep) => void }) {
  return (
    <ol className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
      {WORKFLOW_STEPS.map((s, i) => {
        const done = progress[s];
        const isCurrent = s === current && !done;
        return (
          <li key={s}>
            <button
              onClick={() => onSelect(s)}
              className={cx(
                "flex h-full w-full items-center gap-2 rounded-md border px-2.5 py-2 text-start text-xs transition",
                selected === s ? "border-brand-600 ring-2 ring-brand-100" : "border-slate-200",
                done ? "bg-emerald-50 text-emerald-800" : isCurrent ? "bg-white font-semibold text-brand-800" : "bg-slate-50 text-slate-500",
              )}
            >
              <span
                className={cx(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                  done ? "bg-emerald-600 text-white" : isCurrent ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-600",
                )}
              >
                {done ? "✓" : i + 1}
              </span>
              <span className="leading-tight">{WORKFLOW_STEP_LABELS[s]}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function RequiredDocuments({ a, reload }: { a: any; reload: () => void }) {
  const { can, user } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<any>(null);
  const canUpload = can("document:upload") && ["draft", "submitted", "under_review"].includes(a.status);
  const canReview = can("authorization:write") && ["submitted", "under_review"].includes(a.status) && a.created_by !== user!.id;

  async function upload(file: File) {
    setError(null);
    try {
      const res = await fetch(
        `/api/documents?entity_type=authorization&entity_id=${a.id}&requirement_key=${target}&filename=${encodeURIComponent(file.name)}`,
        { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, body.error ?? `Upload failed (${res.status}).`);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  const reqs: any[] = a.request_type.required_documents;
  return (
    <Card title={<>Required documents ({reqs.length})</>}>
      <input ref={input} type="file" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      <ErrorBox message={error} />
      {reqs.length === 0 ? (
        <p className="text-sm text-slate-400">This process type has no required documents.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {reqs.map((r) => {
            const latest = a.documents.find((d: any) => d.requirement_key === r.key);
            return (
              <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-800">
                    {r.label} {r.required ? <span className="text-red-600">*</span> : <span className="text-xs font-normal text-slate-400">(optional)</span>}
                  </div>
                  {latest ? (
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <a data-no-translate className="text-brand-700 hover:underline" href={`/api/documents/${latest.id}`}>{latest.filename}</a>
                      <Badge tone={latest.review_status === "verified" ? "green" : latest.review_status === "rejected" ? "red" : "amber"}>{label(latest.review_status)}</Badge>
                      {latest.review_note && <span data-no-translate>“{latest.review_note}”</span>}
                    </div>
                  ) : (
                    <div className="mt-0.5 text-xs text-amber-700">Not uploaded</div>
                  )}
                </div>
                <div className="flex gap-2">
                  {canReview && latest?.review_status === "pending" && <Button onClick={() => setReview(latest)}>Verify</Button>}
                  {canUpload && (
                    <Button
                      onClick={() => {
                        setTarget(r.key);
                        input.current?.click();
                      }}
                    >
                      {latest ? "Replace" : "Upload"}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Modal title="Verify document" open={!!review} onClose={() => setReview(null)}>
        {review && <ReviewForm auth={a} doc={review} onCancel={() => setReview(null)} onDone={() => { setReview(null); reload(); }} />}
      </Modal>
    </Card>
  );
}

function Assignments({ a, reload }: { a: any; reload: () => void }) {
  const { can } = useSession();
  const [step, setStep] = useState<"verification" | "decision" | null>(null);
  const editable = can("authorization:write") && ["draft", "submitted", "under_review"].includes(a.status);
  return (
    <Card
      title="Workflow assignments"
      actions={
        editable && (
          <div className="flex gap-2">
            <Button onClick={() => setStep("verification")}>Assign verification</Button>
            <Button onClick={() => setStep("decision")}>Assign decision</Button>
          </div>
        )
      }
    >
      <Table
        rows={a.assignments}
        empty="No one assigned yet. Assign a verifying and a deciding officer before submitting."
        columns={[
          { header: "Step", cell: (r: any) => label(r.step) },
          { header: "Assigned to", cell: (r: any) => <span data-no-translate>{r.assignee_name}</span> },
          { header: "Due", cell: (r: any) => fmtDate(r.due_date) },
          { header: "Status", cell: (r: any) => <Badge tone={r.status === "done" ? "green" : "amber"}>{label(r.status)}</Badge> },
          { header: "Assigned by", cell: (r: any) => <span data-no-translate>{r.assigned_by_name ?? "—"} · {fmtDate(r.assigned_at)}</span> },
        ]}
      />
      <Modal title={step === "decision" ? "Assign decision" : "Assign verification"} open={!!step} onClose={() => setStep(null)}>
        {step && <AssignmentForm auth={a} step={step} onCancel={() => setStep(null)} onDone={() => { setStep(null); reload(); }} />}
      </Modal>
    </Card>
  );
}

function GeneratedDocuments({ a, reload }: { a: any; reload: () => void }) {
  const { can } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canGenerate = can("authorization:write") && ["approved", "rejected"].includes(a.status);
  return (
    <Card
      title="Generated documents"
      actions={
        canGenerate && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api(`/authorizations/${a.id}/generate`, { body: {} });
                reload();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {a.status === "approved" ? "Generate authorization letter" : "Generate rejection letter"}
          </Button>
        )
      }
    >
      <ErrorBox message={error} />
      <Table
        rows={a.generated}
        empty={["approved", "rejected"].includes(a.status) ? "No letter generated yet." : "The letter is generated after the decision."}
        columns={[
          { header: "Document", cell: (g: any) => <a data-no-translate className="text-brand-700 hover:underline" href={`/api/authorizations/${a.id}/generated/${g.id}`} target="_blank" rel="noreferrer">{g.filename}</a> },
          { header: "Kind", cell: (g: any) => label(g.kind) },
          { header: "Generated", cell: (g: any) => <span data-no-translate>{fmtDateTime(g.created_at)} · {g.created_by_name ?? "—"}</span> },
          { header: "SHA-256", cell: (g: any) => <span data-no-translate className="font-mono text-[10px] text-slate-400">{g.sha256.slice(0, 16)}…</span> },
        ]}
      />
    </Card>
  );
}

function LinkedProcesses({ a }: { a: any }) {
  const rows = [
    ...(a.parent_id ? [{ id: a.parent_id, ref_no: a.parent_ref, what: "Original authorization", status: null, to: `/authorizations/${a.parent_id}` }] : []),
    ...a.children.map((c: any) => ({ id: c.id, ref_no: c.ref_no, what: kindLabel(c.request_kind), status: c.status, to: `/authorizations/${c.id}` })),
    ...a.follow_ups.map((f: any) => ({ id: f.id, ref_no: f.ref_no, what: `${label(f.kind)} follow-up · ${fmtDate(f.action_date)}`, status: f.status, to: `/follow-ups?kind=${f.kind}` })),
  ];
  return (
    <Card title="Linked processes">
      <Table
        rows={rows}
        empty="No linked processes."
        columns={[
          { header: "Ref.", cell: (r: any) => <Link data-no-translate className="font-mono text-xs text-brand-700 hover:underline" to={r.to}>{r.ref_no}</Link> },
          { header: "Relation", cell: (r: any) => r.what },
          { header: "Status", cell: (r: any) => (r.status ? <Badge value={r.status} /> : "—") },
        ]}
      />
      <div className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">Approved authorizations of this facility</div>
      <Table
        rows={a.facility_licences}
        empty="None."
        columns={[
          { header: "Ref.", cell: (r: any) => <Link data-no-translate className="font-mono text-xs text-brand-700 hover:underline" to={`/authorizations/${r.id}`}>{r.ref_no}</Link> },
          { header: "Type", cell: (r: any) => r.type_name },
          { header: "Valid", cell: (r: any) => `${fmtDate(r.valid_from)} – ${fmtDate(r.valid_until)}` },
          { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
        ]}
      />
    </Card>
  );
}

const STEP_HINT: Record<WorkflowStep, string> = {
  application_details: "Select the practice and the items covered, and upload the required documents.",
  authorization_terms: "Write the terms and conditions that will be printed on the letter and certificate.",
  workflow_assignment: "Assign a verifying officer and a deciding officer, then submit the application.",
  verification: "The verifying officer starts the review and verifies each required document.",
  decision: "The deciding officer approves (with validity dates) or rejects with a reason.",
  generate_document: "Generate the authorization letter (or rejection letter) as a stored PDF.",
  authorization_certificate: "Download the certificate with its verification QR code.",
};

type Row = [string, ReactNode];

export function AuthorizationDetail() {
  const { id } = useParams();
  const { user, can } = useSession();
  const { data: a, error, reload } = useApi(`/authorizations/${id}`);
  const [editing, setEditing] = useState(false);
  const [terms, setTerms] = useState(false);
  const [action, setAction] = useState<AuthAction | null>(null);
  const [deriveError, setDeriveError] = useState<string | null>(null);
  const [selected, setSelected] = useState<WorkflowStep | null>(null);
  const [tab, setTab] = useState("linked");
  const nav = useNavigate();
  if (error) return <ErrorBox message={error} />;
  if (!a) return <Loading />;
  const step: WorkflowStep = selected ?? a.current_step;

  async function derive(kind: "renewal" | "amendment") {
    setDeriveError(null);
    try {
      const child = await api(`/authorizations/${a.id}/derive`, { body: { kind } });
      setSelected(null);
      nav(`/authorizations/${child.id}`);
    } catch (e) {
      setDeriveError((e as Error).message);
    }
  }
  const derivable = can("authorization:write") && canDerive("renewal", a.status, a.has_open_child).ok;

  const actions = availableActions(a.status).map((act) => {
    const check = checkTransition(act, {
      status: a.status,
      createdBy: a.created_by,
      actorId: user!.id,
      canWrite: can("authorization:write"),
      canDecide: can("authorization:decide"),
      validFrom: "x",
      validUntil: "y", // dates and comments are collected in the dialog
      comment: "x",
    });
    // The seven-step rules: complete before submitting, verified before approving.
    if (check.ok && act === "submit" && a.submit_blocker) return { act, check: { ok: false as const, reason: a.submit_blocker as string } };
    if (check.ok && act === "approve" && a.unverified_documents.length)
      return { act, check: { ok: false as const, reason: `Verify the required documents first: ${a.unverified_documents.map((d: any) => d.label).join(", ")}.` } };
    return { act, check };
  });
  const editable = can("authorization:write") && ["draft", "submitted", "under_review"].includes(a.status);
  const termsEditable = can("authorization:write") && a.status === "draft";
  const details: Row[] = [
    ["Practice", a.practice ?? "—"],
    ["Assigned officer", <span data-no-translate>{a.assigned_officer_name ?? "—"}</span>],
    ["Prepared by", <span data-no-translate>{a.created_by_name ?? "—"}</span>],
  ];
  if (a.to_facility_name) details.push(["Receiving facility", <span data-no-translate>{a.to_facility_name} · {label(a.transfer_type)}</span>]);
  if (a.return_due) details.push(["Return due", fmtDate(a.return_due)]);
  if (a.counterpart) details.push(["Counterpart", <span data-no-translate>{a.counterpart}</span>]);
  details.push(["Requested validity", a.valid_from ? `${fmtDate(a.valid_from)} – ${fmtDate(a.valid_until)}` : "Not set"]);
  details.push(["Scope", <span data-no-translate className="whitespace-pre-wrap">{a.scope ?? "—"}</span>]);

  return (
    <>
      <PageHeader
        crumb={{ to: `/authorizations?type=${a.auth_type}`, label: a.type_name }}
        title={
          <span className="flex items-center gap-3">
            <span data-no-translate>{a.ref_no}</span> <Badge value={a.effective_status} />
          </span>
        }
        subtitle={a.type_name}
        actions={
          <>
            {derivable && <Button onClick={() => derive("renewal")}>Renew</Button>}
            {derivable && <Button onClick={() => derive("amendment")}>Amend</Button>}
            {editable && <Button onClick={() => setEditing(true)}>Edit application</Button>}
          </>
        }
      />
      <div className="mb-5 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm sm:grid-cols-4">
        <div>
          <div className="text-xs text-slate-500">Facility</div>
          <Link to={`/facilities/${a.facility_id}`} className="font-medium text-brand-700 hover:underline" data-no-translate>{a.facility_name}</Link>
        </div>
        <div>
          <div className="text-xs text-slate-500">Current process</div>
          <div className="font-mono font-medium" data-no-translate>{a.ref_no}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Trigger</div>
          <div className="font-medium">
            {kindLabel(a.request_kind)}
            {a.parent_ref && <span data-no-translate className="ms-1 font-mono text-xs text-slate-500">({a.parent_ref})</span>}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Status</div>
          <Badge value={a.effective_status} />
        </div>
      </div>
      <ErrorBox message={deriveError} />

      <Stepper progress={a.progress} current={a.current_step} selected={step} onSelect={setSelected} />
      <p className="-mt-3 mb-5 text-sm text-slate-500">
        <span className="font-medium text-slate-700">{WORKFLOW_STEP_LABELS[step]}:</span> {STEP_HINT[step]}
      </p>

      {can("authorization:write") && actions.length > 0 && (
        <Card title="Workflow actions" className="mb-5">
          <div className="flex flex-wrap gap-2">
            {actions.map(({ act, check }) => (
              <Button
                key={act}
                variant={act === "approve" || act === "submit" || act === "start_review" || act === "reinstate" ? "primary" : act === "reject" || act === "revoke" || act === "withdraw" ? "danger" : "secondary"}
                disabled={!check.ok}
                title={check.ok ? undefined : check.reason}
                onClick={() => setAction(act)}
              >
                {act === "withdraw" ? "Withdrawal" : ACTION_LABELS[act]}
              </Button>
            ))}
          </div>
          {[...new Set(actions.flatMap((x) => (x.check.ok ? [] : [x.check.reason])))].map((reason) => (
            <p key={reason} className="mt-2 text-xs text-slate-500">
              {reason}
            </p>
          ))}
        </Card>
      )}

      <div className="space-y-5">
        {(step === "application_details" || step === "verification") && <RequiredDocuments a={a} reload={reload} />}
        {step === "application_details" && (
          <Card title="Application details">
            <DetailList items={details} />
            <div className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">Items covered ({a.sources.length + a.workers.length})</div>
            <Table
              rows={[...a.sources.map((s: any) => ({ ...s, _t: "s" })), ...a.workers.map((w: any) => ({ ...w, _t: "w" }))]}
              empty="No items listed."
              columns={[
                { header: "Ref.", cell: (r: any) => <Link className="font-mono text-xs text-brand-700 hover:underline" to={r._t === "s" ? `/sources/${r.id}` : `/workers/${r.id}`}>{r.ref_no}</Link> },
                { header: "Item", cell: (r: any) => (r._t === "s" ? label(r.kind) : "Worker") },
                { header: "Description", cell: (r: any) => <span data-no-translate>{r._t === "s" ? r.nuclide ?? r.model ?? "—" : r.full_name}</span> },
                { header: "Detail", cell: (r: any) => <span data-no-translate>{r._t === "s" ? (r.activity_tbq != null ? fmtActivity(r.activity_tbq) : r.serial_no ?? "—") : r.occupation ?? "—"}</span> },
              ]}
            />
          </Card>
        )}
        {step === "authorization_terms" && (
          <Card title="Authorization terms" actions={termsEditable && <Button onClick={() => setTerms(true)}>Edit terms</Button>}>
            <p data-no-translate className="whitespace-pre-wrap text-sm text-slate-700">{a.conditions || "—"}</p>
            {a.request_type.validity_months && (
              <p className="mt-3 text-xs text-slate-500">
                Standard validity for this type: <span data-no-translate>{a.request_type.validity_months}</span> months.
              </p>
            )}
          </Card>
        )}
        {(step === "workflow_assignment" || step === "verification" || step === "decision") && <Assignments a={a} reload={reload} />}
        {step === "decision" && (
          <Card title="Decision">
            <DetailList
              items={[
                ["Decision", a.decided_by_name ? <span><Badge value={a.status} /> <span data-no-translate>{a.decided_by_name}, {fmtDateTime(a.decided_at)}</span></span> : "Pending"],
                ["Validity", a.valid_from ? `${fmtDate(a.valid_from)} – ${fmtDate(a.valid_until)}` : "Not set"],
              ]}
            />
          </Card>
        )}
        {step === "generate_document" && <GeneratedDocuments a={a} reload={reload} />}
        {step === "authorization_certificate" && (
          <Card title="Authorization certificate">
            {a.verification_code ? (
              <div className="flex flex-wrap items-center gap-3">
                <a href={`/api/authorizations/${a.id}/certificate.pdf`} target="_blank" rel="noreferrer">
                  <Button variant="primary">Download certificate</Button>
                </a>
                <span className="text-sm text-slate-500">Anyone can check it by scanning the QR code.</span>
              </div>
            ) : (
              <p className="text-sm text-slate-400">The certificate is issued once the application is approved.</p>
            )}
          </Card>
        )}
      </div>

      <div className="mt-6 border-b border-slate-200">
        <nav className="-mb-px flex flex-wrap gap-4 text-sm">
          {[
            ["linked", "Linked processes"],
            ["history", "History"],
            ["generated", "Generated documents"],
            ["assignments", "Workflow assignments"],
            ["documents", "Documents"],
          ].map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={cx("border-b-2 px-1 pb-2", tab === k ? "border-brand-700 font-medium text-brand-800" : "border-transparent text-slate-500 hover:text-slate-700")}
            >
              {l}
            </button>
          ))}
        </nav>
      </div>
      <div className="mt-4">
        {tab === "linked" && <LinkedProcesses a={a} />}
        {tab === "history" && (
          <Card title="Workflow history">
            <ol className="space-y-3 text-sm">
              {a.events.map((e: any) => (
                <li key={e.id} className="border-s-2 border-brand-100 ps-3">
                  <div className="font-medium text-slate-800">{e.action === "create" ? "Application created" : ACTION_LABELS[e.action as AuthAction] ?? label(e.action)}</div>
                  <div className="text-xs text-slate-500">
                    <span data-no-translate>{e.actor_name ?? "—"}</span> · {fmtDateTime(e.created_at)}
                  </div>
                  {e.comment && <div data-no-translate className="mt-1 text-slate-600">“{e.comment}”</div>}
                </li>
              ))}
            </ol>
            {can("audit:read") && <div className="mt-5"><AuditPanel entityType="authorization" entityId={a.id} /></div>}
          </Card>
        )}
        {tab === "generated" && <GeneratedDocuments a={a} reload={reload} />}
        {tab === "assignments" && <Assignments a={a} reload={reload} />}
        {tab === "documents" && <DocumentsPanel entityType="authorization" entityId={a.id} />}
      </div>

      <Modal title="Edit application" open={editing} onClose={() => setEditing(false)} wide>
        <AuthorizationForm initial={a} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
      </Modal>
      <Modal title="Authorization terms" open={terms} onClose={() => setTerms(false)} wide>
        <TermsForm auth={a} onCancel={() => setTerms(false)} onDone={() => { setTerms(false); reload(); }} />
      </Modal>
      <Modal title={action ? (action === "withdraw" ? "Withdrawal" : ACTION_LABELS[action]) : ""} open={!!action} onClose={() => setAction(null)}>
        {action && <TransitionDialog auth={a} action={action} onCancel={() => setAction(null)} onDone={() => { setAction(null); reload(); }} />}
      </Modal>
    </>
  );
}
