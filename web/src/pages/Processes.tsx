import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  FOLLOW_UP_KINDS,
  FOLLOW_UP_LABELS,
  isSecurityEvent,
  label,
  LOOKUP_LISTS,
  LOOKUP_SECTIONS,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_DURATION_LABELS,
  NOTIFICATION_DURATIONS,
  NOTIFICATION_LABELS,
  QUALIFICATION_KINDS,
  QUALIFICATION_LABELS,
  REQUEST_GROUP_LABELS,
  type FollowUpKind,
  type NotificationCategory,
  type QualificationKind,
  type RequestGroup,
} from "@radreg/shared";
import { api, ApiError, fmtDate, fmtDateTime, todayIso, useApi } from "../api";
import { downloadCsv, toCsv } from "../csv";
import { Badge, Button, Card, cx, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced } from "../components/ui";
import { useSession } from "../session";

// ======================= Notification inbox (dashboard) =======================
export function NotificationInbox() {
  const nav = useNavigate();
  const [category, setCategory] = useState<NotificationCategory | "">("");
  const [status, setStatus] = useState("all");
  const [duration, setDuration] = useState("all");
  const { data, error, reload } = useApi<{ counts: any[]; items: any[] }>(`/notifications?status=${status}&duration=${duration}${category ? `&category=${category}` : ""}`);
  const count = (c: string) => data?.counts.find((x) => x.category === c);
  const totalUnread = (data?.counts ?? []).reduce((s, c) => s + c.unread, 0);

  async function open(n: any) {
    await api(`/notifications/${n.id}/read`, { body: {} }).catch(() => undefined);
    if (n.entity_type === "authorization" && n.entity_id) nav(`/authorizations/${n.entity_id}`);
    else if (n.entity_type === "facility" && n.entity_id) nav(`/facilities/${n.entity_id}`);
    else reload();
  }

  return (
    <Card title="Notifications" actions={totalUnread > 0 && <Button variant="ghost" onClick={() => api("/notifications/read-all", { body: { category: category || null } }).then(reload)}>Mark all as read</Button>}>
      <ErrorBox message={error} />
      <div className="grid gap-4 md:grid-cols-[15rem_1fr]">
        <ul className="space-y-1 text-sm">
          <li>
            <button onClick={() => setCategory("")} className={cx("flex w-full items-center justify-between rounded-md px-2.5 py-2 text-start", category === "" ? "bg-brand-50 font-medium text-brand-800" : "hover:bg-slate-50")}>
              <span>All notifications</span>
              {totalUnread > 0 && <span className="rounded-full bg-brand-700 px-2 text-xs text-white">{totalUnread}</span>}
            </button>
          </li>
          {NOTIFICATION_CATEGORIES.map((c) => {
            const n = count(c);
            return (
              <li key={c}>
                <button onClick={() => setCategory(c)} className={cx("flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-start", category === c ? "bg-brand-50 font-medium text-brand-800" : "hover:bg-slate-50")}>
                  <span>{NOTIFICATION_LABELS[c]}</span>
                  <span className={cx("rounded-full px-2 text-xs", n?.unread ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-500")}>{n?.unread ? n.unread : n?.total ?? 0}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div>
          <div className="mb-3 flex flex-wrap gap-2">
            <div className="w-48"><Select value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "all", label: "All" }, { value: "unread", label: "Unread" }, { value: "read", label: "Read" }]} /></div>
            <div className="w-48"><Select value={duration} onChange={(e) => setDuration(e.target.value)} options={NOTIFICATION_DURATIONS.map((d) => ({ value: d, label: NOTIFICATION_DURATION_LABELS[d] }))} /></div>
          </div>
          {!data ? (
            <Loading />
          ) : data.items.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">No notifications.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
              {data.items.map((n) => (
                <li key={n.id}>
                  <button onClick={() => open(n)} className={cx("block w-full px-3 py-2.5 text-start hover:bg-slate-50", !n.read_at && "bg-sky-50/50")}>
                    <div className="flex items-start justify-between gap-3">
                      <span className={cx("text-sm", !n.read_at ? "font-semibold text-slate-900" : "text-slate-700")} data-no-translate>{n.title}</span>
                      <span className="shrink-0 text-xs text-slate-400">{fmtDateTime(n.created_at)}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <Badge tone="slate">{NOTIFICATION_LABELS[n.category as NotificationCategory]}</Badge>
                      {n.body && <span data-no-translate>{n.body}</span>}
                      {n.created_by_name && <span data-no-translate>· {n.created_by_name}</span>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}

// ======================= Follow-up actions =======================
export function FollowUpsPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const kind = (params.get("kind") ?? "import") as FollowUpKind;
  const { data, error, reload } = useApi<any[]>(`/follow-ups?kind=${kind}`);
  const [open, setOpen] = useState(false);
  const [returning, setReturning] = useState<any>(null);
  return (
    <>
      <PageHeader
        title={FOLLOW_UP_LABELS[kind]}
        subtitle="What actually happened under an approved authorization: items received, shipped or moved. Each action updates the register history of the items."
        actions={can("source:write") && <Button variant="primary" onClick={() => setOpen(true)}>Record follow-up action</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {FOLLOW_UP_KINDS.map((k) => (
          <Button key={k} variant={k === kind ? "primary" : "secondary"} onClick={() => setParams({ kind: k })}>
            {label(k)}
          </Button>
        ))}
      </div>
      <Card>
        <ErrorBox message={error} />
        <Table
          rows={data ?? []}
          empty="No follow-up actions recorded."
          columns={[
            { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
            { header: "Authorization", cell: (r: any) => <Link data-no-translate className="font-mono text-xs text-brand-700 hover:underline" to={`/authorizations/${r.authorization_id}`}>{r.authorization_ref}</Link> },
            { header: "Facility", cell: (r: any) => <span data-no-translate>{r.facility_name}{r.to_facility_name ? ` → ${r.to_facility_name}` : ""}</span> },
            { header: "Date", cell: (r: any) => fmtDate(r.action_date) },
            { header: "Reference", cell: (r: any) => <span data-no-translate>{r.reference ?? "—"}</span> },
            { header: "Items", cell: (r: any) => <span data-no-translate className="text-xs">{(r.items ?? []).map((i: any) => i.ref_no).join(", ")}</span> },
            {
              header: "Status",
              cell: (r: any) =>
                r.status === "open" ? (
                  <span className="flex items-center gap-2">
                    <Badge value="open" /> <span className="text-xs text-slate-500">return by {fmtDate(r.return_due)}</span>
                    {can("source:write") && <Button onClick={() => setReturning(r)}>Record return</Button>}
                  </span>
                ) : (
                  <Badge value="completed" />
                ),
            },
          ]}
        />
      </Card>
      <Modal title={FOLLOW_UP_LABELS[kind]} open={open} onClose={() => setOpen(false)} wide>
        <FollowUpForm kind={kind} onCancel={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />
      </Modal>
      <Modal title="Record return" open={!!returning} onClose={() => setReturning(null)}>
        {returning && <ReturnForm fu={returning} onCancel={() => setReturning(null)} onDone={() => { setReturning(null); reload(); }} />}
      </Modal>
    </>
  );
}

function ReturnForm({ fu, onDone, onCancel }: { fu: any; onDone: () => void; onCancel: () => void }) {
  const [date, setDate] = useState(todayIso());
  return (
    <Form submitLabel="Record return" onCancel={onCancel} onSubmit={async () => { await api(`/follow-ups/${fu.id}/return`, { body: { returned_on: date } }); onDone(); }}>
      <Field label="Returned on *">
        <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
    </Form>
  );
}

function FollowUpForm({ kind, onDone, onCancel }: { kind: FollowUpKind; onDone: () => void; onCancel: () => void }) {
  const { data: eligible } = useApi<any[]>(`/follow-ups/eligible?kind=${kind}`);
  const [v, setV] = useState<any>({ authorization_id: "", action_date: todayIso(), reference: "", counterpart: "", notes: "", return_due: "", source_ids: [] });
  const a = eligible?.find((x) => x.id === v.authorization_id);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form onCancel={onCancel} onSubmit={async () => { await api("/follow-ups", { body: { ...v, kind } }); onDone(); }}>
      <Field label="Approved authorization *" wide>
        <Select
          required
          placeholder={eligible?.length === 0 ? "— no valid authorization of this type —" : "— choose —"}
          options={(eligible ?? []).map((x) => ({ value: x.id, label: `${x.ref_no} · ${x.facility_name} (until ${x.valid_until ?? "—"})` }))}
          value={v.authorization_id}
          onChange={(e) => {
            const pick = eligible?.find((x) => x.id === e.target.value);
            setV({ ...v, authorization_id: e.target.value, counterpart: pick?.counterpart ?? "", source_ids: (pick?.sources ?? []).map((s: any) => s.id) });
          }}
        />
      </Field>
      <Field label="Action date *">
        <Input type="date" required max={todayIso()} value={v.action_date} onChange={set("action_date")} />
      </Field>
      <Field label={kind === "import" || kind === "export" ? "Customs declaration no." : "Transport document no."}>
        <Input value={v.reference} onChange={set("reference")} />
      </Field>
      <Field label="Counterpart">
        <Input value={v.counterpart} onChange={set("counterpart")} />
      </Field>
      {kind === "temporary_transfer" && (
        <Field label="Return due *">
          <Input type="date" value={v.return_due} onChange={set("return_due")} />
        </Field>
      )}
      <div className="sm:col-span-2">
        <div className="mb-1 text-xs font-medium text-slate-600">Items *</div>
        {!a ? (
          <div className="text-sm text-slate-400">Choose an authorization first.</div>
        ) : (
          <div className="space-y-1 rounded-md border border-slate-200 p-2">
            {(a.sources ?? []).map((s: any) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={v.source_ids.includes(s.id)}
                  onChange={() => setV({ ...v, source_ids: v.source_ids.includes(s.id) ? v.source_ids.filter((x: string) => x !== s.id) : [...v.source_ids, s.id] })}
                />
                <span className="font-mono text-xs">{s.ref_no}</span> <span data-no-translate>{s.nuclide ?? label(s.kind)} {s.serial_no ? `s/n ${s.serial_no}` : ""}</span>
              </label>
            ))}
          </div>
        )}
      </div>
      <Field label="Notes" wide>
        <Textarea value={v.notes} onChange={set("notes")} />
      </Field>
    </Form>
  );
}

// ======================= Departments =======================
export function DepartmentsPage() {
  const { can } = useSession();
  const { data, error, reload } = useApi<any[]>("/departments");
  const [edit, setEdit] = useState<any>(null);
  return (
    <>
      <PageHeader
        title="Departments"
        subtitle="Units of a facility (for example the radiotherapy department of a hospital), each with its own radiation protection officer."
        actions={can("facility:write") && <Button variant="primary" onClick={() => setEdit({})}>New department</Button>}
      />
      <Card>
        <ErrorBox message={error} />
        <Table
          rows={data ?? []}
          onRowClick={can("facility:write") ? (r) => setEdit(r) : undefined}
          columns={[
            { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
            { header: "Department", cell: (r: any) => <span data-no-translate>{r.name}</span> },
            { header: "Facility", cell: (r: any) => <Link onClick={(e) => e.stopPropagation()} className="text-brand-700 hover:underline" to={`/facilities/${r.facility_id}`} data-no-translate>{r.facility_name}</Link> },
            { header: "Practice", cell: (r: any) => r.practice ?? "—" },
            { header: "Radiation protection officer", cell: (r: any) => <span data-no-translate>{r.rpo_name ?? "—"}{r.rpo_phone ? ` · ${r.rpo_phone}` : ""}</span> },
            { header: "Items", cell: (r: any) => r.item_count },
            { header: "Status", cell: (r: any) => <Badge tone={r.active ? "green" : "slate"}>{r.active ? "Active" : "Inactive"}</Badge> },
          ]}
        />
      </Card>
      <Modal title={edit?.id ? "Edit department" : "New department"} open={!!edit} onClose={() => setEdit(null)} wide>
        {edit && <DepartmentForm initial={edit} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      </Modal>
    </>
  );
}

function DepartmentForm({ initial, onDone, onCancel }: { initial: any; onDone: () => void; onCancel: () => void }) {
  const { data: facilities } = useApi<any[]>("/facilities");
  const { data: practices } = useApi<any[]>("/lookups?list=practices");
  const [v, setV] = useState<any>({ facility_id: "", name: "", practice: "", rpo_name: "", rpo_email: "", rpo_phone: "", active: true, ...initial });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body = { facility_id: v.facility_id, name: v.name, practice: v.practice ?? "", rpo_name: v.rpo_name ?? "", rpo_email: v.rpo_email ?? "", rpo_phone: v.rpo_phone ?? "", active: v.active };
        await (initial.id ? api(`/departments/${initial.id}`, { method: "PATCH", body }) : api("/departments", { body }));
        onDone();
      }}
    >
      <Field label="Facility *" wide>
        <Select required disabled={!!initial.id} placeholder="— choose —" options={(facilities ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }))} value={v.facility_id} onChange={set("facility_id")} />
      </Field>
      <Field label="Department name *">
        <Input required value={v.name} onChange={set("name")} />
      </Field>
      <Field label="Practice">
        <Select placeholder="—" options={(practices ?? []).map((p) => ({ value: p.name, label: p.name }))} value={v.practice ?? ""} onChange={set("practice")} />
      </Field>
      <Field label="Radiation protection officer">
        <Input value={v.rpo_name ?? ""} onChange={set("rpo_name")} />
      </Field>
      <Field label="RPO e-mail">
        <Input type="email" value={v.rpo_email ?? ""} onChange={set("rpo_email")} />
      </Field>
      <Field label="RPO phone">
        <Input value={v.rpo_phone ?? ""} onChange={set("rpo_phone")} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active
      </label>
    </Form>
  );
}

// ======================= Inventory toolkit: qualifications =======================
export function QualificationsPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const kind = (params.get("kind") ?? "") as QualificationKind | "";
  const { data, error, reload } = useApi<any[]>(`/qualifications${kind ? `?kind=${kind}` : ""}`);
  const [open, setOpen] = useState(false);
  const today = todayIso();
  return (
    <>
      <PageHeader
        title={kind ? QUALIFICATION_LABELS[kind] : "Worker qualifications"}
        subtitle="Academic degrees, attended courses, professional degrees and medical fitness certificates of occupationally exposed workers."
        actions={can("worker:write") && <Button variant="primary" onClick={() => setOpen(true)}>Add qualification</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant={!kind ? "primary" : "secondary"} onClick={() => setParams({})}>All</Button>
        {QUALIFICATION_KINDS.map((k) => (
          <Button key={k} variant={k === kind ? "primary" : "secondary"} onClick={() => setParams({ kind: k })}>{QUALIFICATION_LABELS[k]}</Button>
        ))}
      </div>
      <Card>
        <ErrorBox message={error} />
        <Table
          rows={data ?? []}
          empty="No qualifications recorded."
          columns={[
            { header: "Worker", cell: (r: any) => <Link className="text-brand-700 hover:underline" to={`/workers/${r.worker_id}`} data-no-translate>{r.worker_name}</Link> },
            { header: "Facility", cell: (r: any) => <span data-no-translate>{r.facility_name ?? "—"}</span> },
            { header: "Kind", cell: (r: any) => QUALIFICATION_LABELS[r.kind as QualificationKind] },
            { header: "Title", cell: (r: any) => <span data-no-translate>{r.title}</span> },
            { header: "Institution", cell: (r: any) => <span data-no-translate>{r.institution ?? "—"}</span> },
            { header: "Obtained", cell: (r: any) => fmtDate(r.obtained_on) },
            { header: "Valid until", cell: (r: any) => (r.valid_until ? <span className={r.valid_until < today ? "font-medium text-red-700" : ""}>{fmtDate(r.valid_until)}{r.valid_until < today && " · expired"}</span> : "—") },
            ...(can("worker:write")
              ? [{ header: "", cell: (r: any) => <Button variant="ghost" onClick={() => confirm("Delete this qualification?") && api(`/qualifications/${r.id}`, { method: "DELETE" }).then(reload)}>Delete</Button> }]
              : []),
          ]}
        />
      </Card>
      <Modal title="Add qualification" open={open} onClose={() => setOpen(false)} wide>
        <QualificationForm kind={kind || "training_course"} onCancel={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />
      </Modal>
    </>
  );
}

export function QualificationForm({ kind, workerId, onDone, onCancel }: { kind: QualificationKind; workerId?: string; onDone: () => void; onCancel: () => void }) {
  const { data: workers } = useApi<any[]>("/workers");
  const [v, setV] = useState<any>({ worker_id: workerId ?? "", kind, title: "", institution: "", obtained_on: "", valid_until: "", notes: "" });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form onCancel={onCancel} onSubmit={async () => { await api("/qualifications", { body: v }); onDone(); }}>
      <Field label="Worker *" wide>
        <Select required disabled={!!workerId} placeholder="— choose —" options={(workers ?? []).map((w) => ({ value: w.id, label: `${w.ref_no} · ${w.full_name}` }))} value={v.worker_id} onChange={set("worker_id")} />
      </Field>
      <Field label="Kind *">
        <Select options={QUALIFICATION_KINDS.map((k) => ({ value: k, label: QUALIFICATION_LABELS[k] }))} value={v.kind} onChange={set("kind")} />
      </Field>
      <Field label="Title *">
        <Input required value={v.title} onChange={set("title")} />
      </Field>
      <Field label="Institution">
        <Input value={v.institution} onChange={set("institution")} />
      </Field>
      <Field label="Obtained on">
        <Input type="date" value={v.obtained_on} onChange={set("obtained_on")} />
      </Field>
      <Field label="Valid until">
        <Input type="date" value={v.valid_until} onChange={set("valid_until")} />
      </Field>
      <Field label="Notes" wide>
        <Textarea value={v.notes} onChange={set("notes")} />
      </Field>
    </Form>
  );
}

// ======================= Events toolkit: exposed workers and security events =======================
export function ExposedWorkersPage() {
  const { can } = useSession();
  const { data, error, reload } = useApi<any[]>("/event-workers");
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="Exposed workers"
        subtitle="Workers involved in radiological events, with the dose received in each event."
        actions={can("event:write") && <Button variant="primary" onClick={() => setOpen(true)}>Add exposed worker</Button>}
      />
      <Card>
        <ErrorBox message={error} />
        <Table
          rows={(data ?? []).map((r) => ({ ...r, id: `${r.event_id}:${r.worker_id}` }))}
          empty="No exposed workers recorded."
          columns={[
            { header: "Event", cell: (r: any) => <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/events/${r.event_id}`}>{r.event_ref}</Link> },
            { header: "Type", cell: (r: any) => label(r.event_type) },
            { header: "Date", cell: (r: any) => fmtDate(r.occurred_at) },
            { header: "Worker", cell: (r: any) => <Link className="text-brand-700 hover:underline" to={`/workers/${r.worker_id}`} data-no-translate>{r.worker_name}</Link> },
            { header: "Dose (mSv)", cell: (r: any) => <span data-no-translate>{r.dose_msv ?? "—"}</span> },
            { header: "Notes", cell: (r: any) => <span data-no-translate>{r.notes ?? "—"}</span> },
            ...(can("event:write")
              ? [{ header: "", cell: (r: any) => <Button variant="ghost" onClick={() => confirm("Remove this worker from the event?") && api(`/event-workers/${r.event_id}/${r.worker_id}`, { method: "DELETE" }).then(reload)}>Remove</Button> }]
              : []),
          ]}
        />
      </Card>
      <Modal title="Add exposed worker" open={open} onClose={() => setOpen(false)} wide>
        <ExposedWorkerForm onCancel={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />
      </Modal>
    </>
  );
}

function ExposedWorkerForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { data: events } = useApi<any[]>("/events");
  const { data: workers } = useApi<any[]>("/workers");
  const [v, setV] = useState<any>({ event_id: "", worker_id: "", dose_msv: "", notes: "" });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form onCancel={onCancel} onSubmit={async () => { await api("/event-workers", { body: v }); onDone(); }}>
      <Field label="Event *" wide>
        <Select required placeholder="— choose —" options={(events ?? []).map((e) => ({ value: e.id, label: `${e.ref_no} · ${label(e.event_type)}` }))} value={v.event_id} onChange={set("event_id")} />
      </Field>
      <Field label="Worker *" wide>
        <Select required placeholder="— choose —" options={(workers ?? []).map((w) => ({ value: w.id, label: `${w.ref_no} · ${w.full_name}` }))} value={v.worker_id} onChange={set("worker_id")} />
      </Field>
      <Field label="Dose received (mSv)">
        <Input type="number" step="any" min="0" value={v.dose_msv} onChange={set("dose_msv")} />
      </Field>
      <Field label="Notes" wide>
        <Textarea value={v.notes} onChange={set("notes")} />
      </Field>
    </Form>
  );
}

export function SecurityEventsPage() {
  const nav = useNavigate();
  const { data, error } = useApi<any[]>("/events");
  const rows = (data ?? []).filter((e) => isSecurityEvent(e.event_type));
  return (
    <>
      <PageHeader title="Nuclear security events" subtitle="Loss, theft, unauthorized possession or access, sabotage and security breaches involving radioactive material." />
      <Card>
        <ErrorBox message={error} />
        <Table
          rows={rows}
          onRowClick={(r) => nav(`/events/${r.id}`)}
          empty="No nuclear security events recorded."
          columns={[
            { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
            { header: "Type", cell: (r: any) => label(r.event_type) },
            { header: "Date", cell: (r: any) => fmtDate(r.occurred_at) },
            { header: "Facility", cell: (r: any) => <span data-no-translate>{r.facility_name ?? "—"}</span> },
            { header: "Severity", cell: (r: any) => <Badge value={r.severity} /> },
            { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
          ]}
        />
      </Card>
    </>
  );
}

// ======================= Statistics =======================
export function StatisticsPage() {
  const [params, setParams] = useSearchParams();
  const { data: list } = useApi<any[]>("/statistics");
  const key = params.get("key") ?? "authorizations_by_type";
  const { data, error } = useApi<any>(`/statistics/${key}`);
  const groups = useMemo(() => [...new Set((list ?? []).map((s) => s.group))], [list]);
  const max = Math.max(1, ...(data?.rows ?? []).map((r: any) => r.value));
  const total = (data?.rows ?? []).reduce((s: number, r: any) => s + r.value, 0);
  return (
    <>
      <PageHeader title="Statistics" subtitle="Counts across the register and the regulatory processes. Choose a statistic on the left." />
      <div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
        <Card>
          {groups.map((g) => (
            <div key={g} className="mb-3">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g}</div>
              {(list ?? []).filter((s) => s.group === g).map((s) => (
                <button key={s.key} onClick={() => setParams({ key: s.key })} className={cx("block w-full rounded-md px-2 py-1.5 text-start text-sm", s.key === key ? "bg-brand-50 font-medium text-brand-800" : "hover:bg-slate-50")}>
                  {s.label}
                </button>
              ))}
            </div>
          ))}
        </Card>
        <Card
          title={data?.label}
          actions={data && <Button onClick={() => downloadCsv(`${key}.csv`, toCsv([{ key: "label", label: "Category" }, { key: "value", label: "Count" }], data.rows))}>Export CSV</Button>}
        >
          <ErrorBox message={error} />
          {!data ? (
            <Loading />
          ) : data.rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">No data yet.</p>
          ) : (
            <>
              <div className="space-y-2">
                {data.rows.map((r: any) => (
                  <div key={r.label} className="grid grid-cols-[minmax(8rem,14rem)_1fr_3rem] items-center gap-3 text-sm">
                    <span className="truncate text-slate-700">{r.label}</span>
                    <div className="h-5 rounded bg-slate-100">
                      <div className="h-5 rounded bg-brand-600" style={{ width: `${(r.value / max) * 100}%` }} />
                    </div>
                    <span className="text-end font-medium tabular-nums" data-no-translate>{r.value}</span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Total: <span data-no-translate>{total}</span>
              </p>
            </>
          )}
        </Card>
      </div>
    </>
  );
}

// ======================= Regulatory system settings =======================
export function SystemSettingsPage() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const list = params.get("list") ?? "request_types";
  const { data: counts } = useApi<any[]>("/lookups");
  const count = (k: string) => counts?.find((c) => c.list === k)?.count ?? 0;
  return (
    <>
      <PageHeader title="Regulatory system settings" subtitle="Reference lists used across the system, and the catalogue of regulatory processes with their required documents." />
      <div className="grid gap-5 lg:grid-cols-[17rem_1fr]">
        <Card className="max-h-[75vh] overflow-y-auto">
          <button onClick={() => setParams({ list: "request_types" })} className={cx("mb-3 block w-full rounded-md px-2 py-1.5 text-start text-sm", list === "request_types" ? "bg-brand-50 font-medium text-brand-800" : "hover:bg-slate-50")}>
            Process types and required documents
          </button>
          {LOOKUP_SECTIONS.map((s) => (
            <div key={s} className="mb-3">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{s}</div>
              {LOOKUP_LISTS.filter((l) => l.section === s).map((l) => (
                <button key={l.key} onClick={() => setParams({ list: l.key })} className={cx("flex w-full items-center justify-between rounded-md px-2 py-1 text-start text-sm", l.key === list ? "bg-brand-50 font-medium text-brand-800" : "hover:bg-slate-50")}>
                  <span>{l.label}</span>
                  <span className="text-xs text-slate-400" data-no-translate>{count(l.key)}</span>
                </button>
              ))}
            </div>
          ))}
        </Card>
        {list === "request_types" ? <RequestTypesEditor editable={can("settings:manage")} /> : <LookupEditor list={list} editable={can("settings:manage")} />}
      </div>
    </>
  );
}

function LookupEditor({ list, editable }: { list: string; editable: boolean }) {
  const def = LOOKUP_LISTS.find((l) => l.key === list);
  const { data, error, reload } = useApi<any[]>(`/lookups?list=${list}`);
  const [edit, setEdit] = useState<any>(null);
  return (
    <Card title={def?.label ?? list} actions={editable && <Button variant="primary" onClick={() => setEdit({})}>Add entry</Button>}>
      <ErrorBox message={error} />
      <Table
        rows={data ?? []}
        onRowClick={editable ? (r) => setEdit(r) : undefined}
        columns={[
          { header: "Name", cell: (r: any) => <span data-no-translate>{r.name}</span> },
          { header: "Arabic name", cell: (r: any) => <span data-no-translate dir="rtl">{r.name_ar ?? "—"}</span> },
          { header: "Code", cell: (r: any) => <span data-no-translate className="font-mono text-xs text-slate-500">{r.code}</span> },
          { header: "Status", cell: (r: any) => <Badge tone={r.active ? "green" : "slate"}>{r.active ? "Active" : "Inactive"}</Badge> },
        ]}
      />
      <Modal title={edit?.id ? "Edit entry" : "Add entry"} open={!!edit} onClose={() => setEdit(null)}>
        {edit && <LookupForm list={list} initial={edit} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      </Modal>
    </Card>
  );
}

function LookupForm({ list, initial, onDone, onCancel }: { list: string; initial: any; onDone: () => void; onCancel: () => void }) {
  const [v, setV] = useState<any>({ name: "", name_ar: "", active: true, ...initial });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body = { name: v.name, name_ar: v.name_ar ?? "", active: v.active };
        await (initial.id ? api(`/lookups/${initial.id}`, { method: "PATCH", body }) : api("/lookups", { body: { ...body, list } }));
        onDone();
      }}
    >
      <Field label="Name *" wide>
        <Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <Field label="Arabic name" wide>
        <Input dir="rtl" value={v.name_ar ?? ""} onChange={(e) => setV({ ...v, name_ar: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active
      </label>
    </Form>
  );
}

function RequestTypesEditor({ editable }: { editable: boolean }) {
  const { data, error, reload } = useApi<any[]>("/request-types");
  const [edit, setEdit] = useState<any>(null);
  return (
    <Card title="Process types and required documents">
      <p className="mb-3 text-sm text-slate-500">Each request type has its own list of documents the applicant must upload (for example training courses, academic qualification or a medical fitness certificate).</p>
      <ErrorBox message={error} />
      <Table
        rows={(data ?? []).map((r) => ({ ...r, id: r.key }))}
        onRowClick={editable ? (r) => setEdit(r) : undefined}
        columns={[
          { header: "Group", cell: (r: any) => REQUEST_GROUP_LABELS[r.grp as RequestGroup] },
          { header: "Process", cell: (r: any) => r.name },
          { header: "Prefix", cell: (r: any) => <span className="font-mono text-xs" data-no-translate>{r.prefix}</span> },
          { header: "Validity", cell: (r: any) => (r.validity_months ? <span><span data-no-translate>{r.validity_months}</span> months</span> : "—") },
          { header: "Required documents", cell: (r: any) => <span className="text-xs">{r.required_documents.filter((d: any) => d.required).length} / {r.required_documents.length}</span> },
          { header: "Status", cell: (r: any) => <Badge tone={r.active ? "green" : "slate"}>{r.active ? "Active" : "Inactive"}</Badge> },
        ]}
      />
      <Modal title={edit?.name ?? ""} open={!!edit} onClose={() => setEdit(null)} wide>
        {edit && <RequestTypeForm initial={edit} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      </Modal>
    </Card>
  );
}

const ITEM_OPTIONS = ["sealed", "unsealed", "generator", "equipment", "instrument", "vehicle", "worker"];

function RequestTypeForm({ initial, onDone, onCancel }: { initial: any; onDone: () => void; onCancel: () => void }) {
  const [v, setV] = useState<any>({ ...initial, validity_months: initial.validity_months ?? "", default_terms: initial.default_terms ?? "" });
  const docs: any[] = v.required_documents;
  const setDoc = (i: number, patch: any) => setV({ ...v, required_documents: docs.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const required_documents = docs
          .filter((d) => d.label.trim())
          .map((d) => ({ ...d, key: d.key || d.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "document" }));
        await api(`/request-types/${initial.key}`, {
          method: "PUT",
          body: { name: v.name, validity_months: v.validity_months, items: v.items, required_documents, default_terms: v.default_terms, active: v.active },
        });
        onDone();
      }}
    >
      <Field label="Name *" wide>
        <Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <Field label="Standard validity (months)">
        <Input type="number" min="1" max="120" value={v.validity_months} onChange={(e) => setV({ ...v, validity_months: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 self-end text-sm">
        <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Offered (active)
      </label>
      <div className="sm:col-span-2">
        <div className="mb-1 text-xs font-medium text-slate-600">Items an application can cover</div>
        <div className="flex flex-wrap gap-3">
          {ITEM_OPTIONS.map((k) => (
            <label key={k} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={v.items.includes(k)} onChange={() => setV({ ...v, items: v.items.includes(k) ? v.items.filter((x: string) => x !== k) : [...v.items, k] })} />
              {label(k)}
            </label>
          ))}
        </div>
      </div>
      <div className="sm:col-span-2">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-600">Required documents</span>
          <Button type="button" onClick={() => setV({ ...v, required_documents: [...docs, { key: "", label: "", required: true }] })}>Add document</Button>
        </div>
        <div className="space-y-2">
          {docs.map((d, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input value={d.label} placeholder="Document name" onChange={(e) => setDoc(i, { label: e.target.value })} />
              <label className="flex shrink-0 items-center gap-1 text-xs">
                <input type="checkbox" checked={d.required} onChange={(e) => setDoc(i, { required: e.target.checked })} /> Required
              </label>
              <Button type="button" variant="ghost" onClick={() => setV({ ...v, required_documents: docs.filter((_, j) => j !== i) })}>✕</Button>
            </div>
          ))}
          {docs.length === 0 && <p className="text-sm text-slate-400">No documents required.</p>}
        </div>
      </div>
      <Field label="Default authorization terms" wide>
        <Textarea rows={4} value={v.default_terms} onChange={(e) => setV({ ...v, default_terms: e.target.value })} />
      </Field>
    </Form>
  );
}

// ======================= File library =======================
const ENTITY_LINKS: Record<string, string> = {
  facility: "/facilities", source: "/sources", authorization: "/authorizations", inspection: "/inspections", worker: "/workers", event: "/events", enforcement: "/enforcement",
};
const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function LibraryPage() {
  const { can } = useSession();
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const dq = useDebounced(q);
  const { data, error, reload } = useApi<any[]>(`/documents/library?q=${encodeURIComponent(dq)}&entity_type=${type}`);
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="File library"
        subtitle="Every document in the system in one place, plus reference files such as regulations, guides and forms."
        actions={can("document:upload") && <Button variant="primary" onClick={() => setOpen(true)}>Upload reference file</Button>}
      />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <div className="min-w-64 flex-1">
            <SearchBox value={q} onChange={setQ} placeholder="Search file name, title or category…" />
          </div>
          <div className="w-56"><Select
            placeholder="All records"
            value={type}
            onChange={(e) => setType(e.target.value)}
            options={["library", "facility", "source", "authorization", "inspection", "worker", "event", "enforcement"].map((t) => ({ value: t, label: t === "library" ? "Reference files" : label(t) }))}
          /></div>
        </div>
        <ErrorBox message={error} />
        <Table
          rows={data ?? []}
          empty="No files."
          columns={[
            { header: "File", cell: (d: any) => <a data-no-translate className="text-brand-700 hover:underline" href={`/api/documents/${d.id}`}>{d.title || d.filename}</a> },
            { header: "Category", cell: (d: any) => <span data-no-translate>{d.category ?? (d.requirement_key ? label(d.requirement_key) : "—")}</span> },
            {
              header: "Attached to",
              cell: (d: any) =>
                d.entity_type === "library" ? (
                  "Reference files"
                ) : (
                  <Link className="text-brand-700 hover:underline" to={`${ENTITY_LINKS[d.entity_type] ?? "/"}/${d.entity_id}`}>
                    {label(d.entity_type)} <span data-no-translate className="font-mono text-xs">{d.entity_ref}</span>
                  </Link>
                ),
            },
            { header: "Size", cell: (d: any) => <span data-no-translate>{fmtSize(d.size_bytes)}</span> },
            { header: "Uploaded", cell: (d: any) => <span data-no-translate>{fmtDateTime(d.created_at)} · {d.uploaded_by_name ?? "—"}</span> },
          ]}
        />
      </Card>
      <Modal title="Upload reference file" open={open} onClose={() => setOpen(false)}>
        <LibraryUpload onCancel={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />
      </Modal>
    </>
  );
}

function LibraryUpload({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Regulations");
  return (
    <Form
      submitLabel="Upload"
      onCancel={onCancel}
      onSubmit={async () => {
        const f = file.current?.files?.[0];
        if (!f) throw new Error("Choose a file.");
        const res = await fetch(`/api/documents?entity_type=library&filename=${encodeURIComponent(f.name)}&title=${encodeURIComponent(title)}&category=${encodeURIComponent(category)}`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: f,
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new ApiError(res.status, body.error ?? `Upload failed (${res.status}).`);
        onDone();
      }}
    >
      <Field label="File *" wide>
        <input ref={file} type="file" required className="text-sm" />
      </Field>
      <Field label="Title" wide>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Category">
        <Select options={["Regulations", "Guides", "Forms", "Codes of practice", "Other"].map((c) => ({ value: c, label: c }))} value={category} onChange={(e) => setCategory(e.target.value)} />
      </Field>
    </Form>
  );
}
