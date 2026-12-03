import { useState } from "react";
import { label } from "@radreg/shared";
import { fmtDateTime, todayIso, useApi } from "../api";
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select } from "../components/ui";
import { downloadCsv, toCsv } from "../csv";

const yearAgo = () => `${Number(todayIso().slice(0, 4)) - 1}${todayIso().slice(4)}`;
// Values that are codes (statuses, kinds) are shown humanized; everything else as-is.
const CODE_KEYS = new Set(["kind", "status", "auth_type", "action_type", "event_type", "severity", "level", "risk"]);

export function ReportsPage() {
  const { data: list } = useApi<any[]>("/reports");
  const [key, setKey] = useState("expiring_licences");
  const [p, setP] = useState({ from: yearAgo(), to: todayIso(), year: String(new Date().getFullYear()), days: "90" });
  const def = list?.find((r) => r.key === key);
  const qs = new URLSearchParams(Object.fromEntries((def?.params ?? []).map((k: string) => [k, (p as any)[k]]))).toString();
  const { data, error, loading } = useApi<any>(def ? `/reports/${key}?${qs}` : null);

  return (
    <>
      <PageHeader title="Reports" subtitle="Ready-made reports with export to Excel (CSV) and printing to PDF." />
      <Card className="print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Report">
            <Select className="min-w-[18rem]" options={(list ?? []).map((r) => ({ value: r.key, label: r.title }))} value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          {def?.params.includes("from") && <Field label="From"><Input type="date" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /></Field>}
          {def?.params.includes("to") && <Field label="To"><Input type="date" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} /></Field>}
          {def?.params.includes("year") && <Field label="Year"><Input type="number" className="w-24" value={p.year} onChange={(e) => setP({ ...p, year: e.target.value })} /></Field>}
          {def?.params.includes("days") && <Field label="Within (days)"><Input type="number" min="0" className="w-24" value={p.days} onChange={(e) => setP({ ...p, days: e.target.value })} /></Field>}
          <div className="ms-auto flex gap-2">
            <Button disabled={!data} onClick={() => downloadCsv(`${key}-${todayIso()}.csv`, toCsv(data.columns, data.rows))}>Export to Excel (CSV)</Button>
            <Button disabled={!data} onClick={() => window.print()}>Print / PDF</Button>
          </div>
        </div>
      </Card>
      <div className="mt-5">
        <ErrorBox message={error} />
        {loading && !data ? <Loading /> : data && (
          <Card title={data.title} actions={<span className="text-xs text-slate-500">Generated <span data-no-translate>{fmtDateTime(data.generated_at)}</span> · <span data-no-translate>{data.rows.length}</span> rows</span>}>
            {data.rows.length === 0 ? <p className="py-6 text-center text-sm text-slate-400">No records.</p> : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start text-xs text-slate-500">
                      {data.columns.map((c: any) => <th key={c.key} className="px-2 py-2 text-start font-medium">{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.rows.map((r: any, i: number) => (
                      <tr key={i}>
                        {data.columns.map((c: any) => (
                          <td key={c.key} className="px-2 py-1.5">
                            {r[c.key] == null ? "—" : CODE_KEYS.has(c.key) ? label(String(r[c.key])) : <span data-no-translate>{String(r[c.key])}</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
