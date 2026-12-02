import { useState } from "react";
import { Link } from "react-router-dom";
import { ENFORCEMENT_STATUSES, label } from "@radreg/shared";
import { api, fmtDate, useApi } from "../api";
import { Badge, Button, Card, ErrorBox, Field, Form, Loading, Modal, PageHeader, Select, Table } from "../components/ui";
import { useSession } from "../session";
import { EnforcementForm } from "./Inspections";

export function EnforcementPage() {
  const { can } = useSession();
  const { data, error, loading, reload } = useApi<any[]>("/enforcement");
  const { data: facilities } = useApi<any[]>("/facilities");
  const [editing, setEditing] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const [facilityId, setFacilityId] = useState("");

  return (
    <>
      <PageHeader
        title="Enforcement"
        subtitle="Warnings, directives, fines, suspensions and revocations, tracked to compliance."
        actions={can("enforcement:write") && <Button variant="primary" onClick={() => setCreating(true)}>New action</Button>}
      />
      <Card>
        <ErrorBox message={error} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            columns={[
              { header: "Ref.", cell: (r) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Facility", cell: (r) => <Link className="text-brand-700 hover:underline" to={`/facilities/${r.facility_id}`}>{r.facility_name}</Link> },
              { header: "Action", cell: (r) => label(r.action_type) },
              { header: "Description", cell: (r) => <div className="max-w-sm">{r.description}</div> },
              { header: "From inspection", cell: (r) => (r.inspection_id ? <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/inspections/${r.inspection_id}`}>{r.inspection_ref}</Link> : "—") },
              { header: "Issued", cell: (r) => fmtDate(r.issued_date) },
              { header: "Due", cell: (r) => <span className={r.overdue ? "font-medium text-red-600" : ""}>{fmtDate(r.due_date)}</span> },
              { header: "Status", cell: (r) => <Badge value={r.status} /> },
              { header: "", cell: (r) => can("enforcement:write") && <Button variant="ghost" onClick={() => setEditing(r)}>Update</Button>, className: "text-right" },
            ]}
          />
        )}
      </Card>
      <Modal title="Update enforcement status" open={!!editing} onClose={() => setEditing(null)}>
        {editing && <StatusForm action={editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      </Modal>
      <Modal title="New enforcement action" open={creating} onClose={() => setCreating(false)}>
        <div className="mb-4">
          <Field label="Facility *">
            <Select placeholder="— choose facility —" options={(facilities ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }))} value={facilityId} onChange={(e) => setFacilityId(e.target.value)} />
          </Field>
        </div>
        {facilityId && <EnforcementForm key={facilityId} facilityId={facilityId} onCancel={() => setCreating(false)} onSaved={() => { setCreating(false); setFacilityId(""); reload(); }} />}
      </Modal>
    </>
  );
}

function StatusForm({ action, onSaved, onCancel }: { action: any; onSaved: () => void; onCancel: () => void }) {
  const [status, setStatus] = useState(action.status);
  return (
    <Form onCancel={onCancel} onSubmit={async () => { await api(`/enforcement/${action.id}`, { method: "PATCH", body: { status } }); onSaved(); }}>
      <p className="text-sm text-slate-600 sm:col-span-2">
        {action.ref_no}: {action.description}
      </p>
      <Field label="Status">
        <Select options={ENFORCEMENT_STATUSES} value={status} onChange={(e) => setStatus(e.target.value)} />
      </Field>
    </Form>
  );
}
