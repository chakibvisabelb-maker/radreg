import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AUTH_TYPE_LABELS, FACILITY_STATUSES, label, PRACTICES, type AuthType } from "@radreg/shared";
import { api, fmtActivity, fmtDate, todayIso, useApi } from "../api";
import {
  Badge, Button, Card, CategoryBadge, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced,
} from "../components/ui";
import { useSession } from "../session";
import { DocumentsPanel } from "../components/Documents";
import { AuditPanel } from "./Audit";

export function FacilitiesPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data, error, loading, reload } = useApi<any[]>(`/facilities?q=${encodeURIComponent(dq)}`);
  const [open, setOpen] = useState(false);
  const today = todayIso();

  return (
    <>
      <PageHeader
        title="Facilities"
        subtitle="Organisations and sites that hold radiation sources or carry out regulated practices."
        actions={can("facility:write") && <Button variant="primary" onClick={() => setOpen(true)}>New facility</Button>}
      />
      <Card>
        <div className="mb-3">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, reference or region…" />
        </div>
        <ErrorBox message={error} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            onRowClick={(r) => nav(`/facilities/${r.id}`)}
            columns={[
              { header: "Ref.", cell: (r) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Name", cell: (r) => <span className="font-medium">{r.name}</span> },
              { header: "Practice", cell: (r) => r.practice },
              { header: "Region", cell: (r) => r.region ?? "—" },
              { header: "Sources", cell: (r) => r.source_count, className: "text-end" },
              {
                header: "Licensed until",
                cell: (r) => (r.licensed_until ? <span className={r.licensed_until < today ? "text-red-600" : ""}>{fmtDate(r.licensed_until)}</span> : <span className="text-slate-400">none</span>),
              },
              { header: "Last inspected", cell: (r) => fmtDate(r.last_inspected) },
              { header: "Status", cell: (r) => <Badge value={r.status} /> },
            ]}
          />
        )}
      </Card>
      <Modal title="New facility" open={open} onClose={() => setOpen(false)} wide>
        <FacilityForm
          onCancel={() => setOpen(false)}
          onSaved={(f) => {
            setOpen(false);
            reload();
            nav(`/facilities/${f.id}`);
          }}
        />
      </Modal>
    </>
  );
}

function FacilityForm({ initial, onSaved, onCancel }: { initial?: any; onSaved: (f: any) => void; onCancel: () => void }) {
  const [v, setV] = useState<any>(
    initial ?? { name: "", legal_person: "", practice: PRACTICES[0], status: "in_operation", region: "", address: "", contact_name: "", contact_email: "", contact_phone: "", cr_number: "", notes: "" },
  );
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const fields = ["name", "legal_person", "practice", "status", "region", "address", "contact_name", "contact_email", "contact_phone", "cr_number", "notes"];
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body = Object.fromEntries(fields.map((k) => [k, v[k] ?? ""]));
        const saved = initial ? await api(`/facilities/${initial.id}`, { method: "PATCH", body }) : await api("/facilities", { body });
        onSaved(saved);
      }}
    >
      <Field label="Facility name *" wide>
        <Input required value={v.name} onChange={set("name")} />
      </Field>
      <Field label="Legal person / operator">
        <Input value={v.legal_person ?? ""} onChange={set("legal_person")} />
      </Field>
      <Field label="Practice *">
        <Select options={[...new Set([...PRACTICES, v.practice])].map((p) => ({ value: p, label: p }))} value={v.practice} onChange={set("practice")} />
      </Field>
      <Field label="Status">
        <Select options={FACILITY_STATUSES} value={v.status} onChange={set("status")} />
      </Field>
      <Field label="Region">
        <Input value={v.region ?? ""} onChange={set("region")} />
      </Field>
      <Field label="Address" wide>
        <Input value={v.address ?? ""} onChange={set("address")} />
      </Field>
      <Field label="Contact person (radiation protection officer)">
        <Input value={v.contact_name ?? ""} onChange={set("contact_name")} />
      </Field>
      <Field label="Contact email">
        <Input type="email" value={v.contact_email ?? ""} onChange={set("contact_email")} />
      </Field>
      <Field label="Contact phone">
        <Input value={v.contact_phone ?? ""} onChange={set("contact_phone")} />
      </Field>
      <Field label="Commercial registration (CR) no." hint="Verify it against the Commercial Registry from the facility page.">
        <Input value={v.cr_number ?? ""} onChange={set("cr_number")} />
      </Field>
      <Field label="Notes" wide>
        <Textarea value={v.notes ?? ""} onChange={set("notes")} />
      </Field>
    </Form>
  );
}

export function FacilityDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useSession();
  const { data: f, error, reload } = useApi(`/facilities/${id}`);
  const [editing, setEditing] = useState(false);
  const [cr, setCr] = useState<any>(null);
  const [crError, setCrError] = useState<string | null>(null);
  if (error) return <ErrorBox message={error} />;
  if (!f) return <Loading />;

  async function verifyCr() {
    setCrError(null);
    try {
      setCr(await api("/integrations/cr-lookup", { body: { cr_number: f.cr_number, facility_id: f.id } }));
      reload();
    } catch (e) {
      setCrError((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        crumb={{ to: "/facilities", label: "Facilities" }}
        title={<span data-no-translate>{f.name}</span>}
        subtitle={
          <span className="flex items-center gap-2">
            <span data-no-translate className="font-mono">{f.ref_no}</span> · {f.practice} <Badge value={f.status} />
          </span>
        }
        actions={
          <>
            {can("facility:write") && <Button onClick={() => setEditing(true)}>Edit</Button>}
            {can("authorization:write") && <Button onClick={() => nav(`/authorizations?new=${f.id}`)}>New application</Button>}
            {can("inspection:write") && <Button onClick={() => nav(`/inspections?new=${f.id}`)}>Plan inspection</Button>}
          </>
        }
      />
      <div className="grid gap-5">
        <Card title="Details">
          <DetailList
            items={[
              ["Legal person / operator", <span data-no-translate>{f.legal_person ?? "—"}</span>],
              ["Region", <span data-no-translate>{f.region ?? "—"}</span>],
              ["Address", <span data-no-translate>{f.address ?? "—"}</span>],
              ["Contact", <span data-no-translate>{[f.contact_name, f.contact_email, f.contact_phone].filter(Boolean).join(" · ") || "—"}</span>],
              [
                "Commercial registration",
                f.cr_number ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span data-no-translate className="font-mono">{f.cr_number}</span>
                    {f.cr_verified_at ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
                    {can("integration:use") && <Button variant="ghost" onClick={verifyCr}>Verify with Commercial Registry</Button>}
                  </span>
                ) : "—",
              ],
              ["Notes", <span data-no-translate>{f.notes ?? "—"}</span>],
            ]}
          />
          <div className="mt-3"><ErrorBox message={crError} /></div>
          {cr && (
            <div className={`mt-3 rounded-md border px-3 py-2 text-sm ${cr.found ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
              {cr.found ? (
                <span>Commercial Registry (simulated): <span data-no-translate>{cr.legal_name} · {cr.status} · {cr.expiry_date}</span></span>
              ) : "No company found with this CR number (simulated)."}
            </div>
          )}
        </Card>
        <Card title="Sources and devices held">
          <Table
            rows={f.sources}
            empty="No sources currently recorded at this facility."
            onRowClick={(r: any) => nav(`/sources/${r.id}`)}
            columns={[
              { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Type", cell: (r: any) => label(r.kind) },
              { header: "Nuclide / model", cell: (r: any) => r.nuclide ?? r.model ?? "—" },
              { header: "Current activity", cell: (r: any) => <span data-no-translate>{fmtActivity(r.current_activity_tbq)}</span> },
              { header: "Category", cell: (r: any) => <CategoryBadge category={r.category} /> },
              { header: "Status", cell: (r: any) => <Badge value={r.current_status} /> },
            ]}
          />
        </Card>
        <Card title="Licences">
          <Table
            rows={f.authorizations}
            empty="No authorizations."
            onRowClick={(r: any) => nav(`/authorizations/${r.id}`)}
            columns={[
              { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Type", cell: (r: any) => AUTH_TYPE_LABELS[r.auth_type as AuthType] },
              { header: "Valid", cell: (r: any) => (r.valid_from ? `${fmtDate(r.valid_from)} – ${fmtDate(r.valid_until)}` : "—") },
              { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
            ]}
          />
        </Card>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Inspections">
            <Table
              rows={f.inspections}
              empty="No inspections."
              onRowClick={(r: any) => nav(`/inspections/${r.id}`)}
              columns={[
                { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
                { header: "Date", cell: (r: any) => fmtDate(r.conducted_date ?? r.scheduled_date) },
                { header: "Open findings", cell: (r: any) => r.open_findings },
                { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
              ]}
            />
          </Card>
          <Card title="Enforcement actions">
            <Table
              rows={f.enforcement}
              empty="No enforcement actions."
              columns={[
                { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
                { header: "Action", cell: (r: any) => label(r.action_type) },
                { header: "Issued", cell: (r: any) => fmtDate(r.issued_date) },
                { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
              ]}
            />
          </Card>
        </div>
        {f.workers?.length > 0 && (
          <Card title="Registered workers">
            <Table
              rows={f.workers}
              onRowClick={(r: any) => nav(`/workers/${r.id}`)}
              columns={[
                { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
                { header: "Name", cell: (r: any) => <span data-no-translate>{r.full_name}</span> },
                { header: "Occupation", cell: (r: any) => <span data-no-translate>{r.occupation ?? "—"}</span> },
                { header: "Class", cell: (r: any) => r.classification },
              ]}
            />
          </Card>
        )}
        {f.events?.length > 0 && (
          <Card title="Radiological events">
            <Table
              rows={f.events}
              onRowClick={(r: any) => nav(`/events/${r.id}`)}
              columns={[
                { header: "Ref.", cell: (r: any) => <span className="font-mono text-xs">{r.ref_no}</span> },
                { header: "Type", cell: (r: any) => label(r.event_type) },
                { header: "Occurred", cell: (r: any) => fmtDate(r.occurred_at) },
                { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
              ]}
            />
          </Card>
        )}
        <DocumentsPanel entityType="facility" entityId={f.id} />
        {can("audit:read") && <AuditPanel entityType="facility" entityId={f.id} />}
      </div>
      <Modal title="Edit facility" open={editing} onClose={() => setEditing(false)} wide>
        <FacilityForm
          initial={f}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      </Modal>
    </>
  );
}
