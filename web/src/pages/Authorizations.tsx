import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ACTION_LABELS, AUTH_TYPE_LABELS, AUTH_TYPES, availableActions, canDerive, checkTransition, label, REQUEST_KIND_LABELS, TRANSITIONS, type AuthAction, type AuthType,
} from "@radreg/shared";
import { api, fmtActivity, fmtDate, fmtDateTime, useApi } from "../api";
import {
  Badge, Button, Card, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced,
} from "../components/ui";
import { useSession } from "../session";
import { DocumentsPanel } from "../components/Documents";
import { AuditPanel } from "./Audit";

export function AuthorizationsPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data, error, loading } = useApi<any[]>(`/authorizations?q=${encodeURIComponent(dq)}`);
  const newFor = params.get("new");
  const [open, setOpen] = useState(newFor !== null);
  const close = () => {
    setOpen(false);
    setParams({});
  };

  return (
    <>
      <PageHeader
        title="Licences"
        subtitle="Registrations, licences and import/export permits: application, review, issue, renewal, amendment and cancellation."
        actions={can("authorization:write") && <Button variant="primary" onClick={() => setOpen(true)}>New application</Button>}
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
            onRowClick={(r) => nav(`/authorizations/${r.id}`)}
            columns={[
              { header: "Ref.", cell: (r) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Type", cell: (r) => AUTH_TYPE_LABELS[r.auth_type as AuthType] },
              { header: "Request", cell: (r) => REQUEST_KIND_LABELS[r.request_kind as keyof typeof REQUEST_KIND_LABELS] ?? "—" },
              { header: "Facility", cell: (r) => <span data-no-translate>{r.facility_name}</span> },
              { header: "Officer", cell: (r) => <span data-no-translate>{r.assigned_officer_name ?? "—"}</span> },
              { header: "Valid", cell: (r) => (r.valid_from ? `${fmtDate(r.valid_from)} – ${fmtDate(r.valid_until)}` : "—") },
              { header: "Status", cell: (r) => <Badge value={r.effective_status} /> },
            ]}
          />
        )}
      </Card>
      <Modal title="New authorization application" open={open} onClose={close} wide>
        <AuthorizationForm
          facilityId={newFor ?? undefined}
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

function AuthorizationForm({ initial, facilityId, onSaved, onCancel }: { initial?: any; facilityId?: string; onSaved: (a: any) => void; onCancel: () => void }) {
  const { data: facilities } = useApi<any[]>("/facilities");
  const { data: officers } = useApi<any[]>("/users/directory");
  const [v, setV] = useState<any>(() =>
    initial
      ? { ...initial, source_ids: initial.sources.map((s: any) => s.id) }
      : { facility_id: facilityId ?? "", auth_type: "use_licence", practice: "", scope: "", conditions: "", valid_from: "", valid_until: "", assigned_officer: "", source_ids: [] },
  );
  const { data: facility } = useApi<any>(v.facility_id ? `/facilities/${v.facility_id}` : null);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const toggleSource = (sid: string) =>
    setV({ ...v, source_ids: v.source_ids.includes(sid) ? v.source_ids.filter((x: string) => x !== sid) : [...v.source_ids, sid] });
  const facilitySources = facility && facility.id === v.facility_id ? facility.sources : [];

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
        };
        onSaved(initial ? await api(`/authorizations/${initial.id}`, { method: "PATCH", body }) : await api("/authorizations", { body }));
      }}
    >
      <Field label="Facility *" wide>
        <Select
          required
          disabled={!!initial}
          placeholder="— choose facility —"
          options={(facilities ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }))}
          value={v.facility_id}
          onChange={(e) => {
            const f = facilities?.find((x) => x.id === e.target.value);
            setV({ ...v, facility_id: e.target.value, source_ids: [], practice: v.practice || f?.practice || "" });
          }}
        />
      </Field>
      <Field label="Type *">
        <Select options={AUTH_TYPES.map((t) => ({ value: t, label: AUTH_TYPE_LABELS[t] }))} value={v.auth_type} onChange={set("auth_type")} />
      </Field>
      <Field label="Practice">
        <Input value={v.practice ?? ""} onChange={set("practice")} />
      </Field>
      <Field label="Scope of the authorization" wide>
        <Textarea value={v.scope ?? ""} onChange={set("scope")} />
      </Field>
      <Field label="Conditions" wide>
        <Textarea value={v.conditions ?? ""} onChange={set("conditions")} />
      </Field>
      <Field label="Requested valid from">
        <Input type="date" value={v.valid_from ?? ""} onChange={set("valid_from")} />
      </Field>
      <Field label="Requested valid until">
        <Input type="date" value={v.valid_until ?? ""} onChange={set("valid_until")} />
      </Field>
      <Field label="Assigned licensing officer">
        <Select
          placeholder="— unassigned —"
          options={(officers ?? []).filter((o) => o.role === "licensing_officer" || o.role === "admin").map((o) => ({ value: o.id, label: o.full_name }))}
          value={v.assigned_officer ?? ""}
          onChange={set("assigned_officer")}
        />
      </Field>
      <div className="sm:col-span-2">
        <div className="mb-1 text-xs font-medium text-slate-600">Sources covered</div>
        {!v.facility_id ? (
          <div className="text-sm text-slate-400">Choose a facility first.</div>
        ) : facilitySources.length === 0 ? (
          <div className="text-sm text-slate-400">No sources recorded at this facility.</div>
        ) : (
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
            {facilitySources.map((s: any) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={v.source_ids.includes(s.id)} onChange={() => toggleSource(s.id)} />
                <span className="font-mono text-xs">{s.ref_no}</span> {s.nuclide ?? s.model} {s.current_activity_tbq != null && `· ${fmtActivity(s.current_activity_tbq)}`}
              </label>
            ))}
          </div>
        )}
      </div>
    </Form>
  );
}

function TransitionDialog({ auth, action, onDone, onCancel }: { auth: any; action: AuthAction; onDone: () => void; onCancel: () => void }) {
  const [comment, setComment] = useState("");
  const [validFrom, setValidFrom] = useState(auth.valid_from ?? "");
  const [validUntil, setValidUntil] = useState(auth.valid_until ?? "");
  const rule = TRANSITIONS[action];
  // Withdrawing an issued licence is a decision and needs a recorded reason.
  const reasonRequired = rule.commentRequired || (action === "withdraw" && (auth.status === "approved" || auth.status === "suspended"));
  return (
    <Form
      submitLabel={ACTION_LABELS[action]}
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
          <Field label="Valid until *">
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

export function AuthorizationDetail() {
  const { id } = useParams();
  const { user, can } = useSession();
  const { data: a, error, reload } = useApi(`/authorizations/${id}`);
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<AuthAction | null>(null);
  const [deriveError, setDeriveError] = useState<string | null>(null);
  const nav = useNavigate();
  if (error) return <ErrorBox message={error} />;
  if (!a) return <Loading />;

  async function derive(kind: "renewal" | "amendment") {
    setDeriveError(null);
    try {
      const child = await api(`/authorizations/${a.id}/derive`, { body: { kind } });
      nav(`/authorizations/${child.id}`);
    } catch (e) {
      setDeriveError((e as Error).message);
    }
  }
  const derivable = can("authorization:write") && canDerive("renewal", a.status, a.has_open_child).ok;

  const actions = availableActions(a.status).map((act) => ({
    act,
    check: checkTransition(act, {
      status: a.status,
      createdBy: a.created_by,
      actorId: user!.id,
      canWrite: can("authorization:write"),
      canDecide: can("authorization:decide"),
      validFrom: "x",
      validUntil: "y", // dates and comments are collected in the dialog
      comment: "x",
    }),
  }));
  const editable = can("authorization:write") && ["draft", "submitted", "under_review"].includes(a.status);

  return (
    <>
      <PageHeader
        crumb={{ to: "/authorizations", label: "Licences" }}
        title={
          <span className="flex items-center gap-3">
            <span data-no-translate>{a.ref_no}</span> <Badge value={a.effective_status} />
            {a.request_kind !== "new" && <Badge tone="blue">{REQUEST_KIND_LABELS[a.request_kind as keyof typeof REQUEST_KIND_LABELS]}</Badge>}
          </span>
        }
        subtitle={
          <>
            {AUTH_TYPE_LABELS[a.auth_type as AuthType]} for{" "}
            <Link to={`/facilities/${a.facility_id}`} className="text-brand-700 hover:underline">
              <span data-no-translate>{a.facility_ref} · {a.facility_name}</span>
            </Link>
          </>
        }
        actions={
          <>
            {a.verification_code && <a href={`/api/authorizations/${a.id}/certificate.pdf`} target="_blank" rel="noreferrer"><Button>Download certificate</Button></a>}
            {derivable && <Button onClick={() => derive("renewal")}>Renew</Button>}
            {derivable && <Button onClick={() => derive("amendment")}>Amend</Button>}
            {editable && <Button onClick={() => setEditing(true)}>Edit application</Button>}
          </>
        }
      />
      <ErrorBox message={deriveError} />
      {(a.parent_id || a.children?.length > 0) && (
        <div className="mb-5 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          {a.parent_id && (
            <div>
              {REQUEST_KIND_LABELS[a.request_kind as keyof typeof REQUEST_KIND_LABELS]} of <Link data-no-translate className="font-mono underline" to={`/authorizations/${a.parent_id}`}>{a.parent_ref}</Link>
            </div>
          )}
          {a.children?.map((c: any) => (
            <div key={c.id}>
              {REQUEST_KIND_LABELS[c.request_kind as keyof typeof REQUEST_KIND_LABELS]}: <Link data-no-translate className="font-mono underline" to={`/authorizations/${c.id}`}>{c.ref_no}</Link> <Badge value={c.status} />
            </div>
          ))}
        </div>
      )}

      {can("authorization:write") && actions.length > 0 && (
        <Card title="Workflow actions" className="mb-5">
          <div className="flex flex-wrap gap-2">
            {actions.map(({ act, check }) => (
              <Button
                key={act}
                variant={act === "approve" || act === "submit" || act === "start_review" || act === "reinstate" ? "primary" : act === "reject" || act === "revoke" || (act === "withdraw" && a.status !== "draft") ? "danger" : "secondary"}
                disabled={!check.ok}
                title={check.ok ? undefined : check.reason}
                onClick={() => setAction(act)}
              >
                {ACTION_LABELS[act]}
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

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Application">
            <DetailList
              items={[
                ["Practice", a.practice],
                ["Validity", a.valid_from ? `${fmtDate(a.valid_from)} – ${fmtDate(a.valid_until)}` : "Not set"],
                ["Assigned officer", <span data-no-translate>{a.assigned_officer_name ?? "—"}</span>],
                ["Prepared by", <span data-no-translate>{a.created_by_name ?? "—"}</span>],
                ["Decision", a.decided_by_name ? `${a.decided_by_name}, ${fmtDateTime(a.decided_at)}` : "—"],
                ["Scope", <span data-no-translate className="whitespace-pre-wrap">{a.scope ?? "—"}</span>],
                ["Conditions", <span data-no-translate className="whitespace-pre-wrap">{a.conditions ?? "—"}</span>],
              ]}
            />
          </Card>
          <Card title={`Sources covered (${a.sources.length})`}>
            <Table
              rows={a.sources}
              empty="No sources listed."
              columns={[
                { header: "Ref.", cell: (r: any) => <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/sources/${r.id}`}>{r.ref_no}</Link> },
                { header: "Type", cell: (r: any) => label(r.kind) },
                { header: "Nuclide", cell: (r: any) => r.nuclide ?? "—" },
                { header: "Activity (ref.)", cell: (r: any) => fmtActivity(r.activity_tbq) },
                { header: "Serial", cell: (r: any) => r.serial_no ?? "—" },
              ]}
            />
          </Card>
        </div>
        <Card title="Workflow history">
          <ol className="space-y-3 text-sm">
            {a.events.map((e: any) => (
              <li key={e.id} className="border-s-2 border-brand-100 ps-3">
                <div className="font-medium text-slate-800">{e.action === "create" ? "Application created" : ACTION_LABELS[e.action as AuthAction] ?? label(e.action)}</div>
                <div className="text-xs text-slate-500">
                  {e.actor_name ?? "—"} · {fmtDateTime(e.created_at)}
                </div>
                {e.comment && <div data-no-translate className="mt-1 text-slate-600">“{e.comment}”</div>}
              </li>
            ))}
          </ol>
        </Card>
      </div>
      <div className="mt-5"><DocumentsPanel entityType="authorization" entityId={a.id} /></div>
      {can("audit:read") && <div className="mt-5"><AuditPanel entityType="authorization" entityId={a.id} /></div>}

      <Modal title="Edit application" open={editing} onClose={() => setEditing(false)} wide>
        <AuthorizationForm initial={a} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
      </Modal>
      <Modal title={action ? ACTION_LABELS[action] : ""} open={!!action} onClose={() => setAction(null)}>
        {action && <TransitionDialog auth={a} action={action} onCancel={() => setAction(null)} onDone={() => { setAction(null); reload(); }} />}
      </Modal>
    </>
  );
}
