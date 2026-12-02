import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AUTH_TYPE_LABELS, label, NUCLIDES, SOURCE_KIND_LABELS, SOURCE_KINDS, SOURCE_STATUSES, type AuthType } from "@radreg/shared";
import { api, fmtActivity, fmtDate, fmtDateTime, todayIso, useApi } from "../api";
import {
  Badge, Button, Card, CategoryBadge, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced,
} from "../components/ui";
import { useSession } from "../session";
import { AuditPanel } from "./Audit";

const UNITS: Record<string, number> = { TBq: 1, GBq: 1e-3, MBq: 1e-6, kBq: 1e-9 };

export function SourcesPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data, error, loading, reload } = useApi<any[]>(`/sources?q=${encodeURIComponent(dq)}`);
  const [open, setOpen] = useState(false);

  return (
    <>
      <PageHeader
        title="Radiation sources"
        subtitle="National register of sealed and unsealed radioactive sources and radiation generators, with cradle-to-grave history."
        actions={can("source:write") && <Button variant="primary" onClick={() => setOpen(true)}>Register source</Button>}
      />
      <Card>
        <div className="mb-3">
          <SearchBox value={q} onChange={setQ} placeholder="Search ref., serial, nuclide, maker, facility…" />
        </div>
        <ErrorBox message={error} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            onRowClick={(r) => nav(`/sources/${r.id}`)}
            columns={[
              { header: "Ref.", cell: (r) => <span className="font-mono text-xs">{r.ref_no}</span> },
              { header: "Type", cell: (r) => label(r.kind) },
              { header: "Nuclide", cell: (r) => r.nuclide ?? "—" },
              { header: "Make / model / serial", cell: (r) => [r.manufacturer, r.model, r.serial_no].filter(Boolean).join(" · ") || "—" },
              { header: "Activity today", cell: (r) => (r.kind === "generator" ? (r.max_kv ? `${r.max_kv} kV` : "—") : fmtActivity(r.current_activity_tbq)) },
              { header: "Cat.", cell: (r) => <CategoryBadge category={r.category} /> },
              { header: "Location", cell: (r) => r.current_facility_name ?? "—" },
              { header: "Status", cell: (r) => <Badge value={r.current_status} /> },
            ]}
          />
        )}
      </Card>
      <Modal title="Register source" open={open} onClose={() => setOpen(false)} wide>
        <SourceForm
          onCancel={() => setOpen(false)}
          onSaved={(s) => {
            setOpen(false);
            reload();
            nav(`/sources/${s.id}`);
          }}
        />
      </Modal>
    </>
  );
}

function useFacilityOptions() {
  const { data } = useApi<any[]>("/facilities");
  return (data ?? []).map((f) => ({ value: f.id, label: `${f.ref_no} · ${f.name}` }));
}

function SourceForm({ initial, onSaved, onCancel }: { initial?: any; onSaved: (s: any) => void; onCancel: () => void }) {
  const facilities = useFacilityOptions();
  const [v, setV] = useState<any>(() => {
    if (initial) return { ...initial, activity_value: initial.activity_tbq ?? "", unit: "TBq" };
    return { kind: "sealed", nuclide: "", activity_value: "", unit: "GBq", reference_date: todayIso(), serial_no: "", manufacturer: "", model: "", max_kv: "", max_ma: "", description: "", status: "in_use", facility_id: "", status_date: todayIso() };
  });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const radioactive = v.kind !== "generator";

  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const body: any = {
          kind: v.kind,
          nuclide: radioactive ? v.nuclide : "",
          activity_tbq: radioactive && v.activity_value !== "" ? Number(v.activity_value) * UNITS[v.unit] : null,
          reference_date: radioactive ? v.reference_date : "",
          serial_no: v.serial_no ?? "",
          manufacturer: v.manufacturer ?? "",
          model: v.model ?? "",
          max_kv: radioactive ? null : v.max_kv ?? "",
          max_ma: radioactive ? null : v.max_ma ?? "",
          description: v.description ?? "",
        };
        if (initial) {
          onSaved(await api(`/sources/${initial.id}`, { method: "PATCH", body }));
        } else {
          body.initial = { status: v.status, facility_id: v.facility_id, status_date: v.status_date };
          onSaved(await api("/sources", { body }));
        }
      }}
    >
      <Field label="Type *">
        <Select options={SOURCE_KINDS.map((k) => ({ value: k, label: SOURCE_KIND_LABELS[k] }))} value={v.kind} onChange={set("kind")} disabled={!!initial} />
      </Field>
      {radioactive ? (
        <>
          <Field label="Nuclide *" hint="Category is computed only for nuclides in the reference table.">
            <Input list="nuclides" required value={v.nuclide ?? ""} onChange={set("nuclide")} placeholder="e.g. Cs-137" />
            <datalist id="nuclides">
              {NUCLIDES.map((n) => (
                <option key={n.symbol} value={n.symbol} />
              ))}
            </datalist>
          </Field>
          <Field label="Activity at reference date *">
            <div className="flex gap-2">
              <Input type="number" step="any" min="0" required value={v.activity_value} onChange={set("activity_value")} />
              <Select className="w-24" options={Object.keys(UNITS).map((u) => ({ value: u, label: u }))} value={v.unit} onChange={set("unit")} />
            </div>
          </Field>
          <Field label="Activity reference date *">
            <Input type="date" required value={v.reference_date ?? ""} onChange={set("reference_date")} />
          </Field>
        </>
      ) : (
        <>
          <Field label="Max voltage (kV)">
            <Input type="number" step="any" min="0" value={v.max_kv ?? ""} onChange={set("max_kv")} />
          </Field>
          <Field label="Max current (mA)">
            <Input type="number" step="any" min="0" value={v.max_ma ?? ""} onChange={set("max_ma")} />
          </Field>
        </>
      )}
      <Field label="Manufacturer">
        <Input value={v.manufacturer ?? ""} onChange={set("manufacturer")} />
      </Field>
      <Field label="Model">
        <Input value={v.model ?? ""} onChange={set("model")} />
      </Field>
      <Field label="Serial number">
        <Input value={v.serial_no ?? ""} onChange={set("serial_no")} />
      </Field>
      <Field label="Description" wide>
        <Textarea value={v.description ?? ""} onChange={set("description")} />
      </Field>
      {!initial && (
        <>
          <div className="pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:col-span-2">Initial status</div>
          <Field label="Status *">
            <Select options={SOURCE_STATUSES} value={v.status} onChange={set("status")} />
          </Field>
          <Field label="Status date *">
            <Input type="date" required value={v.status_date} onChange={set("status_date")} />
          </Field>
          <Field label="Facility holding the source" wide>
            <Select options={facilities} placeholder="— none —" value={v.facility_id} onChange={set("facility_id")} />
          </Field>
        </>
      )}
    </Form>
  );
}

function StatusForm({ source, onSaved, onCancel }: { source: any; onSaved: () => void; onCancel: () => void }) {
  const facilities = useFacilityOptions();
  const [v, setV] = useState({ status: source.current_status ?? "in_use", facility_id: source.current_facility_id ?? "", status_date: todayIso(), note: "" });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form
      submitLabel="Record status"
      onCancel={onCancel}
      onSubmit={async () => {
        await api(`/sources/${source.id}/history`, { body: v });
        onSaved();
      }}
    >
      <Field label="New status *">
        <Select options={SOURCE_STATUSES} value={v.status} onChange={set("status")} />
      </Field>
      <Field label="Status date *">
        <Input type="date" required value={v.status_date} onChange={set("status_date")} />
      </Field>
      <Field label="Facility (holder after this change)" wide>
        <Select options={facilities} placeholder="— none —" value={v.facility_id} onChange={set("facility_id")} />
      </Field>
      <Field label="Note" wide hint="History records cannot be edited later. To correct a mistake, add a new record explaining it.">
        <Textarea value={v.note} onChange={set("note")} />
      </Field>
    </Form>
  );
}

export function SourceDetail() {
  const { id } = useParams();
  const { can } = useSession();
  const { data: s, error, reload } = useApi(`/sources/${id}`);
  const [editing, setEditing] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  if (error) return <ErrorBox message={error} />;
  if (!s) return <Loading />;
  const radioactive = s.kind !== "generator";

  return (
    <>
      <PageHeader
        crumb={{ to: "/sources", label: "Radiation sources" }}
        title={
          <span className="flex items-center gap-3">
            {s.ref_no} {radioactive && <CategoryBadge category={s.category} />}
          </span>
        }
        subtitle={
          <span className="flex items-center gap-2">
            {SOURCE_KIND_LABELS[s.kind as keyof typeof SOURCE_KIND_LABELS]} {s.nuclide && `· ${s.nuclide}`} <Badge value={s.current_status} />
          </span>
        }
        actions={
          can("source:write") && (
            <>
              <Button onClick={() => setEditing(true)}>Edit details</Button>
              <Button variant="primary" onClick={() => setStatusOpen(true)}>Record status change</Button>
            </>
          )
        }
      />
      <div className="grid gap-5">
        <Card title="Source data">
          <DetailList
            items={[
              ["Current holder", s.current_facility_id ? <Link className="text-brand-700 hover:underline" to={`/facilities/${s.current_facility_id}`}>{s.current_facility_ref} · {s.current_facility_name}</Link> : "—"],
              ["Manufacturer / model", [s.manufacturer, s.model].filter(Boolean).join(" · ") || "—"],
              ["Serial number", s.serial_no],
              ...(radioactive
                ? ([
                    ["Activity at reference date", `${fmtActivity(s.activity_tbq)} on ${fmtDate(s.reference_date)}`],
                    ["Decay-corrected activity today", fmtActivity(s.current_activity_tbq)],
                    ["A/D ratio → category", s.a_over_d != null ? `${s.a_over_d.toPrecision(3)} → Category ${s.category}` : "Not assessed (nuclide not in reference table)"],
                  ] as [string, any][])
                : ([
                    ["Max voltage", s.max_kv != null ? `${s.max_kv} kV` : "—"],
                    ["Max current", s.max_ma != null ? `${s.max_ma} mA` : "—"],
                  ] as [string, any][])),
              ["Description", s.description],
            ]}
          />
        </Card>
        <Card title="Status history (cradle to grave)">
          <ol className="relative ml-2 border-l border-slate-200">
            {s.history.map((h: any) => (
              <li key={h.id} className="mb-4 ml-5">
                <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-600" />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge value={h.status} />
                  <span className="font-medium">{fmtDate(h.status_date)}</span>
                  {h.facility_name && (
                    <span className="text-slate-600">
                      at <Link className="text-brand-700 hover:underline" to={`/facilities/${h.facility_id}`}>{h.facility_name}</Link>
                    </span>
                  )}
                </div>
                {h.note && <div className="mt-1 text-sm text-slate-600">{h.note}</div>}
                <div className="mt-0.5 text-xs text-slate-400">
                  Recorded by {h.recorded_by_name ?? "—"} on {fmtDateTime(h.created_at)}
                </div>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Covered by authorizations">
          <Table
            rows={s.authorizations}
            empty="Not listed in any authorization."
            columns={[
              { header: "Ref.", cell: (r: any) => <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/authorizations/${r.id}`}>{r.ref_no}</Link> },
              { header: "Type", cell: (r: any) => AUTH_TYPE_LABELS[r.auth_type as AuthType] },
              { header: "Valid until", cell: (r: any) => fmtDate(r.valid_until) },
              { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
            ]}
          />
        </Card>
        {can("audit:read") && <AuditPanel entityType="source" entityId={s.id} />}
      </div>
      <Modal title="Edit source details" open={editing} onClose={() => setEditing(false)} wide>
        <SourceForm initial={s} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
      </Modal>
      <Modal title="Record status change" open={statusOpen} onClose={() => setStatusOpen(false)}>
        <StatusForm source={s} onCancel={() => setStatusOpen(false)} onSaved={() => { setStatusOpen(false); reload(); }} />
      </Modal>
    </>
  );
}
