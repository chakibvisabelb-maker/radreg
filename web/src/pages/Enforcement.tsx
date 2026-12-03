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
  const [referral, setReferral] = useState<string | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  async function refer(r: any) {
    setRefError(null);
    try {
      const res = await api("/integrations/moj-referral", { body: { enforcement_id: r.id } });
      setReferral(`${r.ref_no} referred to the Ministry of Justice (simulated). File ${res.file_number}.`);
      reload();
    } catch (e) {
      setRefError((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        title="Enforcement"
        subtitle="Warnings, directives, fines, suspensions, licence cancellations and facility closures, tracked to compliance. Cases can be referred to the Ministry of Justice."
        actions={can("enforcement:write") && <Button variant="primary" onClick={() => setCreating(true)}>New action</Button>}
      />
      {referral && <div className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900" data-no-translate>{referral}</div>}
      <Card>
        <ErrorBox message={error ?? refError} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            columns={[
              { header: "Ref.", cell: (r) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Facility", cell: (r) => <Link data-no-translate className="text-brand-700 hover:underline" to={`/facilities/${r.facility_id}`}>{r.facility_name}</Link> },
              { header: "Action", cell: (r) => <span>{label(r.action_type)}{r.authorization_ref && <Link data-no-translate className="ms-1 font-mono text-xs text-brand-700 hover:underline" to={`/authorizations/${r.authorization_id}`}>{r.authorization_ref}</Link>}</span> },
              { header: "Description", cell: (r) => <div data-no-translate className="max-w-sm">{r.description}</div> },
              { header: "From inspection", cell: (r) => (r.inspection_id ? <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/inspections/${r.inspection_id}`}>{r.inspection_ref}</Link> : "—") },
              { header: "Issued", cell: (r) => fmtDate(r.issued_date) },
              { header: "Due", cell: (r) => <span className={r.overdue ? "font-medium text-red-600" : ""}>{fmtDate(r.due_date)}</span> },
              { header: "Status", cell: (r) => <Badge value={r.status} /> },
              {
                header: "",
                cell: (r) =>
                  can("enforcement:write") && (
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" onClick={() => setEditing(r)}>Update</Button>
                      {(r.status === "open" || r.status === "escalated") && <Button variant="ghost" onClick={() => refer(r)}>Refer to MOJ</Button>}
                    </div>
                  ),
                className: "text-end",
              },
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
        <span data-no-translate>{action.ref_no}: {action.description}</span>
      </p>
      <Field label="Status">
        <Select options={ENFORCEMENT_STATUSES} value={status} onChange={(e) => setStatus(e.target.value)} />
      </Field>
    </Form>
  );
}
