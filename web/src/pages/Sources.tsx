import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AUTH_TYPE_LABELS, isRadioactive, label, NUCLIDES, SOURCE_KIND_LABELS, SOURCE_KINDS, SOURCE_STATUSES, type AuthType } from "@radreg/shared";
import { api, fmtActivity, fmtDate, fmtDateTime, todayIso, useApi } from "../api";
import {
  Badge, Button, Card, CategoryBadge, DetailList, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, SearchBox, Select, Table, Textarea, useDebounced,
} from "../components/ui";
import { useSession } from "../session";
import { DocumentsPanel } from "../components/Documents";
import { AuditPanel } from "./Audit";

const hasBeam = (kind: string) => kind === "generator" || kind === "equipment";

function SecurityBadge({ level }: { level: string | null }) {
  if (!level) return null;
  return <Badge tone={level === "A" ? "red" : level === "B" ? "amber" : level === "C" ? "violet" : "slate"}>{level === "prudent" ? "Prudent management" : `Security level ${level}`}</Badge>;
}

function MoiNotice({ result }: { result: any }) {
  if (!result) return null;
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      The Ministry of Interior was notified automatically (simulated). Reference: <span data-no-translate className="font-mono">{result.reference}</span>
    </div>
  );
}

const UNITS: Record<string, number> = { TBq: 1, GBq: 1e-3, MBq: 1e-6, kBq: 1e-9 };

export function SourcesPage() {
  const { can } = useSession();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [kindParams, setKindParams] = useSearchParams();
  const kind = kindParams.get("kind") ?? "";
  const setKind = (k: string) => {
    const next = new URLSearchParams(kindParams);
    if (k) next.set("kind", k);
    else next.delete("kind");
    setKindParams(next);
  };
  const { data, error, loading, reload } = useApi<any[]>(`/sources?q=${encodeURIComponent(dq)}&kind=${kind}`);
  const [open, setOpen] = useState(false);

  return (
    <>
      <PageHeader
        title="Sources and devices"
        subtitle="Radioactive sources, radiation-emitting devices, equipment, instruments and vehicles, tracked from entry until they leave service."
        actions={can("source:write") && <Button variant="primary" onClick={() => setOpen(true)}>Register item</Button>}
      />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Search ref., serial, plate, nuclide, maker, facility…" />
          <div className="w-56"><Select placeholder="All types" options={SOURCE_KINDS.map((k) => ({ value: k, label: SOURCE_KIND_LABELS[k] }))} value={kind} onChange={(e) => setKind(e.target.value)} /></div>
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
              { header: "Nuclide", cell: (r) => <span data-no-translate>{r.nuclide ?? (r.plate_no ? `Plate ${r.plate_no}` : "—")}</span> },
              { header: "Make / model / serial", cell: (r) => <span data-no-translate>{[r.manufacturer, r.model, r.serial_no].filter(Boolean).join(" · ") || "—"}</span> },
              { header: "Activity today", cell: (r) => <span data-no-translate>{isRadioactive(r.kind) ? fmtActivity(r.current_activity_tbq) : hasBeam(r.kind) && r.max_kv ? `${r.max_kv} kV` : r.calibration_due ? `cal. ${fmtDate(r.calibration_due)}` : "—"}</span> },
              { header: "Cat.", cell: (r) => (isRadioactive(r.kind) ? <CategoryBadge category={r.category} /> : <span className="text-xs text-slate-400">—</span>) },
              { header: "Location", cell: (r) => <span data-no-translate>{r.current_facility_name ?? "—"}</span> },
              { header: "Status", cell: (r) => <Badge value={r.current_status} /> },
            ]}
          />
        )}
      </Card>
      <Modal title="Register item" open={open} onClose={() => setOpen(false)} wide>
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
    if (initial) return { ...initial, activity_value: initial.activity_tbq ?? "", unit: "TBq", category_override: initial.category_override ?? "" };
    return { kind: "sealed", nuclide: "", activity_value: "", unit: "GBq", reference_date: todayIso(), serial_no: "", manufacturer: "", model: "", max_kv: "", max_ma: "", plate_no: "", calibration_due: "", category_override: "", category_override_reason: "", description: "", status: "in_use", facility_id: "", status_date: todayIso(), reference: "" };
  });
  const [moi, setMoi] = useState<any>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const radioactive = isRadioactive(v.kind);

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
          max_kv: hasBeam(v.kind) ? v.max_kv ?? "" : null,
          max_ma: hasBeam(v.kind) ? v.max_ma ?? "" : null,
          plate_no: v.kind === "vehicle" ? v.plate_no ?? "" : "",
          calibration_due: v.kind === "instrument" ? v.calibration_due ?? "" : "",
          category_override: radioactive ? v.category_override ?? "" : "",
          category_override_reason: radioactive && v.category_override !== "" ? v.category_override_reason ?? "" : "",
          description: v.description ?? "",
        };
        if (initial) {
          onSaved(await api(`/sources/${initial.id}`, { method: "PATCH", body }));
        } else {
          body.initial = { status: v.status, facility_id: v.facility_id, status_date: v.status_date, reference: v.reference };
          const created = await api("/sources", { body });
          if (created.moi_notification) setMoi(created.moi_notification);
          onSaved(created);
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
      ) : hasBeam(v.kind) ? (
        <>
          <Field label="Max voltage (kV)">
            <Input type="number" step="any" min="0" value={v.max_kv ?? ""} onChange={set("max_kv")} />
          </Field>
          <Field label="Max current (mA)">
            <Input type="number" step="any" min="0" value={v.max_ma ?? ""} onChange={set("max_ma")} />
          </Field>
        </>
      ) : v.kind === "instrument" ? (
        <Field label="Calibration due">
          <Input type="date" value={v.calibration_due ?? ""} onChange={set("calibration_due")} />
        </Field>
      ) : (
        <Field label="Plate number">
          <Input value={v.plate_no ?? ""} onChange={set("plate_no")} />
        </Field>
      )}
      {radioactive && (
        <>
          <Field label="Manual category (optional)" hint="Leave empty to use the computed category.">
            <Select placeholder="Computed" options={["1", "2", "3", "4", "5"].map((c) => ({ value: c, label: `Category ${c}` }))} value={String(v.category_override ?? "")} onChange={set("category_override")} />
          </Field>
          {v.category_override !== "" && v.category_override != null && (
            <Field label="Reason for manual category *">
              <Input required value={v.category_override_reason ?? ""} onChange={set("category_override_reason")} />
            </Field>
          )}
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
          <Field label="Facility holding the item">
            <Select options={facilities} placeholder="— none —" value={v.facility_id} onChange={set("facility_id")} />
          </Field>
          {(v.status === "imported" || v.status === "exported") && (
            <Field label="Customs declaration or permit no. *">
              <Input required value={v.reference} onChange={set("reference")} />
            </Field>
          )}
        </>
      )}
      <div className="sm:col-span-2"><MoiNotice result={moi} /></div>
    </Form>
  );
}

function StatusForm({ source, onSaved, onCancel }: { source: any; onSaved: () => void; onCancel: () => void }) {
  const facilities = useFacilityOptions();
  const [v, setV] = useState({ status: source.current_status ?? "in_use", facility_id: source.current_facility_id ?? "", status_date: todayIso(), reference: "", note: "" });
  const [moi, setMoi] = useState<any>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  if (moi) {
    return (
      <div className="space-y-4">
        <MoiNotice result={moi} />
        <div className="flex justify-end"><Button variant="primary" onClick={onSaved}>Close</Button></div>
      </div>
    );
  }
  return (
    <Form
      submitLabel="Record status"
      onCancel={onCancel}
      onSubmit={async () => {
        const r = await api(`/sources/${source.id}/history`, { body: v });
        if (r.moi_notification) setMoi(r.moi_notification);
        else onSaved();
      }}
    >
      <Field label="New status *">
        <Select options={SOURCE_STATUSES} value={v.status} onChange={set("status")} />
      </Field>
      <Field label="Status date *">
        <Input type="date" required value={v.status_date} onChange={set("status_date")} />
      </Field>
      <Field label="Facility (holder after this change)">
        <Select options={facilities} placeholder="— none —" value={v.facility_id} onChange={set("facility_id")} />
      </Field>
      <Field label="Customs declaration or permit no." hint="Required for imports and exports.">
        <Input value={v.reference} onChange={set("reference")} required={v.status === "imported" || v.status === "exported"} />
      </Field>
      {(v.status === "lost" || v.status === "stolen") && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 sm:col-span-2">
          Recording a loss or theft notifies the Ministry of Interior automatically.
        </div>
      )}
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
  const radioactive = isRadioactive(s.kind);

  return (
    <>
      <PageHeader
        crumb={{ to: "/sources", label: "Sources and devices" }}
        title={
          <span className="flex items-center gap-3">
            <span data-no-translate>{s.ref_no}</span> {radioactive && <CategoryBadge category={s.category} />} {radioactive && <SecurityBadge level={s.security_level} />}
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
        <Card title="Item data">
          <DetailList
            items={[
              ["Current holder", s.current_facility_id ? <Link className="text-brand-700 hover:underline" to={`/facilities/${s.current_facility_id}`}>{s.current_facility_ref} · {s.current_facility_name}</Link> : "—"],
              ["Manufacturer / model", [s.manufacturer, s.model].filter(Boolean).join(" · ") || "—"],
              ["Serial number", s.serial_no],
              ...(radioactive
                ? ([
                    ["Activity at reference date", `${fmtActivity(s.activity_tbq)} on ${fmtDate(s.reference_date)}`],
                    ["Decay-corrected activity today", fmtActivity(s.current_activity_tbq)],
                    ["A/D ratio → computed category", s.a_over_d != null ? <span data-no-translate>{`${s.a_over_d.toPrecision(3)} → ${s.computed_category}`}</span> : "Not assessed (nuclide not in reference table)"],
                    ["Manual category", s.category_override ? <span>Category <span data-no-translate>{s.category_override}</span> — <span data-no-translate>{s.category_override_reason}</span></span> : "—"],
                    ["Security level", <SecurityBadge level={s.security_level} />],
                  ] as [string, any][])
                : hasBeam(s.kind)
                  ? ([
                      ["Max voltage", s.max_kv != null ? `${s.max_kv} kV` : "—"],
                      ["Max current", s.max_ma != null ? `${s.max_ma} mA` : "—"],
                    ] as [string, any][])
                  : s.kind === "instrument"
                    ? ([["Calibration due", <span className={s.calibration_due && s.calibration_due <= todayIso() ? "font-medium text-red-700" : ""}>{fmtDate(s.calibration_due)}</span>]] as [string, any][])
                    : ([["Plate number", <span data-no-translate>{s.plate_no ?? "—"}</span>]] as [string, any][])),
              ["Description", s.description],
            ]}
          />
        </Card>
        <Card title="Status history (cradle to grave)">
          <ol className="relative ms-2 border-s border-slate-200">
            {s.history.map((h: any) => (
              <li key={h.id} className="mb-4 ms-5">
                <span className="absolute -start-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-600" />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge value={h.status} />
                  <span className="font-medium">{fmtDate(h.status_date)}</span>
                  {h.facility_name && (
                    <span className="text-slate-600">
                      at <Link className="text-brand-700 hover:underline" to={`/facilities/${h.facility_id}`}>{h.facility_name}</Link>
                    </span>
                  )}
                </div>
                {h.reference && <div className="mt-1 text-sm text-slate-600">Customs / permit no.: <span data-no-translate className="font-mono">{h.reference}</span></div>}
                {h.note && <div data-no-translate className="mt-1 text-sm text-slate-600">{h.note}</div>}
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
        {s.events?.length > 0 && (
          <Card title="Radiological events">
            <Table
              rows={s.events}
              columns={[
                { header: "Ref.", cell: (r: any) => <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/events/${r.id}`}>{r.ref_no}</Link> },
                { header: "Type", cell: (r: any) => label(r.event_type) },
                { header: "Occurred", cell: (r: any) => fmtDate(r.occurred_at) },
                { header: "Status", cell: (r: any) => <Badge value={r.status} /> },
              ]}
            />
          </Card>
        )}
        <DocumentsPanel entityType="source" entityId={s.id} />
        {can("audit:read") && <AuditPanel entityType="source" entityId={s.id} />}
      </div>
      <Modal title="Edit item details" open={editing} onClose={() => setEditing(false)} wide>
        <SourceForm initial={s} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
      </Modal>
      <Modal title="Record status change" open={statusOpen} onClose={() => setStatusOpen(false)}>
        <StatusForm source={s} onCancel={() => setStatusOpen(false)} onSaved={() => { setStatusOpen(false); reload(); }} />
      </Modal>
    </>
  );
}
