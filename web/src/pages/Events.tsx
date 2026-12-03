import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { EVENT_SEVERITIES, EVENT_STATUSES, EVENT_TYPES, label } from "@radreg/shared";
import { api, fmtDate, todayIso, useApi } from "../api";
import { DocumentsPanel } from "../components/Documents";
import { Badge, Button, Card, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, Select, Table, Textarea } from "../components/ui";
import { useSession } from "../session";
import { AuditPanel } from "./Audit";

const SEV_TONE: Record<string, "slate" | "amber" | "red"> = { low: "slate", medium: "amber", high: "red" };
const SevBadge = ({ v }: { v: string }) => <Badge tone={SEV_TONE[v]}>{label(v)}</Badge>;

export function EventsPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const { data, error, loading } = useApi<any[]>("/events");
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        title="Radiological events"
        subtitle="Incidents, lost and found sources, overexposures and contamination, from report to closure."
        actions={can("event:write") && <Button variant="primary" onClick={() => setCreating(true)}>Report event</Button>}
      />
      <Card>
        <ErrorBox message={error} />
        {loading && !data ? <Loading /> : (
          <Table
            rows={data ?? []}
            onRowClick={(e) => nav(`/events/${e.id}`)}
            columns={[
              { header: "Ref.", cell: (e) => <span className="font-mono text-xs">{e.ref_no}</span> },
              { header: "Occurred", cell: (e) => fmtDate(e.occurred_at) },
              { header: "Type", cell: (e) => label(e.event_type) },
              { header: "Severity", cell: (e) => <SevBadge v={e.severity} /> },
              { header: "Facility", cell: (e) => <span data-no-translate>{e.facility_name ?? "—"}</span> },
              { header: "ITDB", cell: (e) => (e.itdb_relevant ? <Badge tone="violet">ITDB</Badge> : "") },
              { header: "Status", cell: (e) => <Badge value={e.status === "under_investigation" ? "in_progress" : e.status}>{label(e.status)}</Badge> },
            ]}
          />
        )}
      </Card>
      <Modal title="Report event" open={creating} onClose={() => setCreating(false)} wide>
        <EventForm onCancel={() => setCreating(false)} onSaved={(e) => { setCreating(false); nav(`/events/${e.id}`); }} />
      </Modal>
    </>
  );
}

function EventForm({ initial, onSaved, onCancel }: { initial?: any; onSaved: (e: any) => void; onCancel: () => void }) {
  const { data: facilities } = useApi<any[]>("/facilities");
  const { data: sources } = useApi<any[]>("/sources");
  const [v, setV] = useState<any>(
    initial ?? { event_type: "lost_source", severity: "medium", status: "open", occurred_at: todayIso(), reported_at: todayIso(), facility_id: "", source_id: "", location: "", description: "", actions_taken: "", persons_exposed: "", itdb_relevant: false, itdb_reference: "" },
  );
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body: any = {};
        for (const k of ["event_type", "severity", "status", "occurred_at", "reported_at", "facility_id", "source_id", "location", "description", "actions_taken", "persons_exposed", "itdb_relevant", "itdb_reference"]) body[k] = v[k] ?? "";
        body.itdb_relevant = !!v.itdb_relevant;
        onSaved(initial ? await api(`/events/${initial.id}`, { method: "PATCH", body }) : await api("/events", { body }));
      }}
    >
      <Field label="Type *"><Select options={EVENT_TYPES} value={v.event_type} onChange={set("event_type")} /></Field>
      <Field label="Severity *"><Select options={EVENT_SEVERITIES} value={v.severity} onChange={set("severity")} /></Field>
      <Field label="Occurred on *"><Input type="date" required value={v.occurred_at} onChange={set("occurred_at")} /></Field>
      <Field label="Reported on *"><Input type="date" required value={v.reported_at} onChange={set("reported_at")} /></Field>
      <Field label="Facility"><Select placeholder="— none —" options={(facilities ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }))} value={v.facility_id ?? ""} onChange={set("facility_id")} /></Field>
      <Field label="Source or device"><Select placeholder="— none —" options={(sources ?? []).map((s) => ({ value: s.id, label: `${s.ref_no}${s.nuclide ? ` · ${s.nuclide}` : ""}` }))} value={v.source_id ?? ""} onChange={set("source_id")} /></Field>
      <Field label="Location" wide><Input value={v.location ?? ""} onChange={set("location")} /></Field>
      <Field label="Description *" wide><Textarea required value={v.description ?? ""} onChange={set("description")} /></Field>
      <Field label="Actions taken" hint="Required before closing." wide><Textarea value={v.actions_taken ?? ""} onChange={set("actions_taken")} /></Field>
      <Field label="Persons exposed"><Input type="number" min="0" value={v.persons_exposed ?? ""} onChange={set("persons_exposed")} /></Field>
      <Field label="Status"><Select options={EVENT_STATUSES} value={v.status} onChange={set("status")} /></Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={!!v.itdb_relevant} onChange={(e) => setV({ ...v, itdb_relevant: e.target.checked })} /> Relevant to the international incident and trafficking database (ITDB)
      </label>
      {v.itdb_relevant && <Field label="ITDB reference" hint="The register only receives from ITDB; it never sends."><Input value={v.itdb_reference ?? ""} onChange={set("itdb_reference")} /></Field>}
    </Form>
  );
}

export function EventDetail() {
  const { id } = useParams();
  const { can } = useSession();
  const { data: e, error, reload } = useApi(`/events/${id}`);
  const [editing, setEditing] = useState(false);
  if (error) return <ErrorBox message={error} />;
  if (!e) return <Loading />;
  return (
    <>
      <PageHeader
        crumb={{ to: "/events", label: "Radiological events" }}
        title={<span data-no-translate>{e.ref_no}</span>}
        subtitle={<span className="flex items-center gap-2">{label(e.event_type)} <SevBadge v={e.severity} /> <Badge value={e.status === "under_investigation" ? "in_progress" : e.status}>{label(e.status)}</Badge></span>}
        actions={can("event:write") && <Button variant="primary" onClick={() => setEditing(true)}>Update</Button>}
      />
      <div className="grid gap-5">
        <Card title="Event">
          <DetailList
            items={[
              ["Occurred", fmtDate(e.occurred_at)],
              ["Reported", fmtDate(e.reported_at)],
              ["Facility", e.facility_id ? <Link data-no-translate className="text-brand-700 hover:underline" to={`/facilities/${e.facility_id}`}>{e.facility_name}</Link> : "—"],
              ["Source or device", e.source_id ? <Link data-no-translate className="text-brand-700 hover:underline" to={`/sources/${e.source_id}`}>{e.source_ref}{e.source_nuclide ? ` · ${e.source_nuclide}` : ""}</Link> : "—"],
              ["Location", <span data-no-translate>{e.location ?? "—"}</span>],
              ["Persons exposed", <span data-no-translate>{e.persons_exposed ?? "—"}</span>],
              ["Description", <span data-no-translate>{e.description}</span>],
              ["Actions taken", <span data-no-translate>{e.actions_taken ?? "—"}</span>],
              ["ITDB", e.itdb_relevant ? <span>Relevant {e.itdb_reference && <span data-no-translate className="font-mono">· {e.itdb_reference}</span>}</span> : "Not relevant"],
              ["Closed", fmtDate(e.closed_at)],
            ]}
          />
        </Card>
        <DocumentsPanel entityType="event" entityId={e.id} />
        {can("audit:read") && <AuditPanel entityType="event" entityId={e.id} />}
      </div>
      <Modal title="Update event" open={editing} onClose={() => setEditing(false)} wide>
        <EventForm initial={e} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
      </Modal>
    </>
  );
}
