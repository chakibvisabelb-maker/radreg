import { useState } from "react";
import { label } from "@radreg/shared";
import { fmtDateTime, useApi } from "../api";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Select } from "../components/ui";

const ENTITY_TYPES = ["facility", "source", "authorization", "inspection", "finding", "enforcement", "user", "system"];

function Changes({ before, after }: { before: any; after: any }) {
  if (!after && !before) return <span className="text-slate-400">—</span>;
  const keys = [...new Set([...Object.keys(after ?? {}), ...Object.keys(before ?? {})])].filter(
    (k) => !["id", "created_at", "updated_at", "created_by"].includes(k),
  );
  const show = (v: unknown) => (v === null || v === undefined || v === "" ? "∅" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <ul className="space-y-0.5 text-xs">
      {keys.slice(0, 8).map((k) => (
        <li key={k}>
          <span className="text-slate-500">{k}:</span>{" "}
          {before && k in before && <span className="text-red-600 line-through">{show(before[k])}</span>} {after && k in after && <span className="text-emerald-700">{show(after[k])}</span>}
        </li>
      ))}
      {keys.length > 8 && <li className="text-slate-400">+{keys.length - 8} more fields</li>}
    </ul>
  );
}

function AuditTable({ rows }: { rows: any[] }) {
  if (rows.length === 0) return <Empty>No audit entries.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-start text-xs uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2 font-medium">When</th>
            <th className="px-3 py-2 font-medium">Who</th>
            <th className="px-3 py-2 font-medium">Action</th>
            <th className="px-3 py-2 font-medium">Record</th>
            <th className="px-3 py-2 font-medium">Changes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id} className="align-top">
              <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">{fmtDateTime(r.at)}</td>
              <td className="px-3 py-2 text-xs">{r.user_email ?? "—"}</td>
              <td className="px-3 py-2">
                <Badge tone={r.action === "login_failed" ? "red" : r.action === "transition" || r.action === "status_change" ? "violet" : r.action === "create" ? "green" : "slate"}>{label(r.action)}</Badge>
              </td>
              <td className="px-3 py-2 text-xs">
                {label(r.entity_type)} <span className="font-mono">{r.entity_ref}</span>
              </td>
              <td className="px-3 py-2">
                <Changes before={r.before} after={r.after} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditPage() {
  const [entityType, setEntityType] = useState("");
  const { data, error, loading } = useApi<any[]>(`/audit?limit=500&entity_type=${entityType}`);
  return (
    <>
      <PageHeader title="Audit trail" subtitle="Every change, decision and sign-in, recorded at the time it happened. Entries cannot be edited or deleted." />
      <Card>
        <div className="mb-3 max-w-xs">
          <Select placeholder="All record types" options={ENTITY_TYPES} value={entityType} onChange={(e) => setEntityType(e.target.value)} />
        </div>
        <ErrorBox message={error} />
        {loading && !data ? <Loading /> : <AuditTable rows={data ?? []} />}
      </Card>
    </>
  );
}

/** Per-record audit history, shown at the bottom of detail pages for users allowed to read the audit trail. */
export function AuditPanel({ entityType, entityId }: { entityType: string; entityId: string }) {
  const { data, error } = useApi<any[]>(`/audit?entity_type=${entityType}&entity_id=${entityId}&limit=100`);
  return (
    <Card title="Audit trail for this record">
      <ErrorBox message={error} />
      {data ? <AuditTable rows={data} /> : <Loading />}
    </Card>
  );
}
