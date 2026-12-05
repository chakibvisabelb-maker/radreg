import { Link } from "react-router-dom";
import { AUTH_TYPE_LABELS, label, type AuthType } from "@radreg/shared";
import { fmtDate, todayIso, useApi } from "../api";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";
import { useSession } from "../session";
import { NotificationInbox } from "./Processes";

const ALERT_LABELS: Record<string, string> = {
  out_of_control: "Lost or stolen",
  unlicensed: "Not covered by a licence",
  calibration: "Calibration due",
  licence_expiry: "Licence expiry",
  event: "Open high-severity event",
  dose: "Dose level",
  inspection_due: "Inspection overdue",
};

export function DashboardPage() {
  const { user } = useSession();
  const { data, error, loading } = useApi("/dashboard");
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox message={error} />;
  const d = data!;
  const today = todayIso();
  const stats: [string, number, string][] = [
    ["Facilities in operation", d.counts.facilities, "/facilities"],
    ["Sources under control", d.counts.sources, "/sources"],
    ["Valid licences", d.counts.valid_authorizations, "/authorizations"],
    ["Inspections, last 12 months", d.counts.inspections_12m, "/inspections"],
    ["Open enforcement actions", d.counts.open_enforcement, "/enforcement"],
    ["Registered workers", d.counts.workers, "/workers"],
    ["Open radiological events", d.counts.open_events, "/events"],
  ];
  const cats = ["1", "2", "3", "4", "5"];
  const maxCat = Math.max(1, ...cats.map((c) => d.byCategory[c]));

  return (
    <>
      <PageHeader title={`Good day, ${user!.full_name.split(" ")[0]}`} subtitle={`Regulatory overview for ${fmtDate(today)}`} />
      <div className="mb-6">
        <NotificationInbox />
      </div>

      {d.alerts.length > 0 && (
        <Card title={`Alerts (${d.alerts.length})`} className="mb-6">
          <ul className="divide-y divide-slate-100 text-sm">
            {d.alerts.map((a: any, n: number) => (
              <li key={n} className="flex flex-wrap items-center gap-2 py-2">
                <Badge tone={a.level === "critical" ? "red" : a.level === "warning" ? "amber" : "slate"}>{ALERT_LABELS[a.kind] ?? a.kind}</Badge>
                <Link to={a.link} className="font-mono text-xs text-brand-700 hover:underline" data-no-translate>{a.ref}</Link>
                <span className="text-slate-600" data-no-translate>{a.message}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {stats.map(([title, n, to]) => (
          <Link key={title} to={to} className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs hover:border-brand-600">
            <div className="text-2xl font-semibold text-slate-900" data-no-translate>{n}</div>
            <div className="mt-1 text-xs text-slate-500">{title}</div>
          </Link>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Applications awaiting action">
          {d.pending.length === 0 ? (
            <Empty>No applications waiting.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {d.pending.map((a: any) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <Link to={`/authorizations/${a.id}`} className="font-medium text-brand-700 hover:underline">
                      {a.ref_no}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {AUTH_TYPE_LABELS[a.auth_type as AuthType]} · {a.facility_name}
                    </div>
                  </div>
                  <Badge value={a.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Authorizations expiring (next 90 days)">
          {d.expiring.length === 0 ? (
            <Empty>Nothing expiring soon.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {d.expiring.map((a: any) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <Link to={`/authorizations/${a.id}`} className="font-medium text-brand-700 hover:underline">
                      {a.ref_no}
                    </Link>
                    <div className="text-xs text-slate-500">{a.facility_name}</div>
                  </div>
                  <Badge tone={a.valid_until < today ? "red" : "amber"}>{a.valid_until < today ? "Expired" : "Until"} {fmtDate(a.valid_until)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Upcoming inspections">
          {d.upcoming.length === 0 ? (
            <Empty>No inspections planned.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {d.upcoming.map((i: any) => (
                <li key={i.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <Link to={`/inspections/${i.id}`} className="font-medium text-brand-700 hover:underline">
                      {i.ref_no}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {label(i.inspection_type)} · {i.facility_name} · {i.lead_inspector_name ?? "unassigned"}
                    </div>
                  </div>
                  <span className={i.scheduled_date < today ? "text-xs font-medium text-red-600" : "text-xs text-slate-600"}>{fmtDate(i.scheduled_date)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Overdue inspection findings">
          {d.overdueFindings.length === 0 ? (
            <Empty>No overdue findings.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {d.overdueFindings.map((f: any) => (
                <li key={f.id} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`/inspections/${f.inspection_id}`} className="font-medium text-brand-700 hover:underline">
                      {f.inspection_ref} · {f.facility_name}
                    </Link>
                    <Badge value={f.severity} />
                  </div>
                  <div className="text-xs text-slate-500">
                    {f.description} — due {fmtDate(f.due_date)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Radioactive sources by security category" className="lg:col-span-2">
          <div className="space-y-2">
            {cats.map((c) => (
              <div key={c} className="flex items-center gap-3 text-sm">
                <div className="w-14 text-slate-600">Cat {c}</div>
                <div className="h-4 flex-1 rounded bg-slate-100">
                  <div className="h-4 rounded bg-brand-600" style={{ width: `${(d.byCategory[c] / maxCat) * 100}%` }} />
                </div>
                <div className="w-8 text-end font-medium">{d.byCategory[c]}</div>
              </div>
            ))}
            {d.byCategory.unassessed > 0 && <div className="text-xs text-slate-500">{d.byCategory.unassessed} source(s) not assessed (nuclide missing from reference table).</div>}
            <p className="pt-1 text-xs text-slate-400">Category 1 is the most dangerous. Computed from decay-corrected activity ÷ D-value; verify the reference values before regulatory use.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
