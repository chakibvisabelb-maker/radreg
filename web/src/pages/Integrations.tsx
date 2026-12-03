import { useState } from "react";
import { api, fmtDateTime, useApi } from "../api";
import { Badge, Button, Card, ErrorBox, Field, Form, Input, Loading, PageHeader, Select, Table } from "../components/ui";
import { useSession } from "../session";

export function IntegrationsPage() {
  const { can } = useSession();
  const { data, error, reload } = useApi<any>("/integrations");
  const log = useApi<any[]>(can("integration:use") ? "/integrations/log" : null);
  const refresh = () => { reload(); log.reload(); };
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title="Integrations" subtitle="Connections to national systems through the government network. Each connector can be switched to the live service once access is granted." />
      <div className="mb-5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        All connectors run in simulated mode: answers are generated locally and marked as simulated. No data leaves this system.
      </div>
      <div className="grid gap-5">
        <Card title="Connected systems">
          <Table
            rows={data.systems.map((s: any) => ({ ...s, id: s.key }))}
            columns={[
              { header: "System", cell: (s: any) => <span className="font-medium">{s.name}</span> },
              { header: "Direction", cell: (s: any) => s.direction },
              { header: "Protocol", cell: (s: any) => s.protocol },
              { header: "Purpose", cell: (s: any) => s.purpose },
              { header: "Last call", cell: (s: any) => (s.last_call ? <span><span data-no-translate>{fmtDateTime(s.last_call.at)}</span> <Badge tone={s.last_call.ok ? "green" : "amber"}>{s.last_call.ok ? "OK" : "Not found"}</Badge></span> : "—") },
              { header: "Mode", cell: () => <Badge tone="amber">Simulated</Badge> },
            ]}
          />
        </Card>
        {can("integration:use") && (
          <div className="grid gap-5 lg:grid-cols-3">
            <Lookup title="Commercial Registry" field="CR number" path="/integrations/cr-lookup" bodyKey="cr_number" onDone={refresh} />
            <Lookup title="Customs declaration" field="Declaration number" path="/integrations/customs-check" bodyKey="declaration_no" onDone={refresh} />
            <ItdbCard onDone={refresh} />
          </div>
        )}
        {can("settings:manage") && <SignInConfig config={data.config} onSaved={reload} />}
        {can("integration:use") && (
          <Card title="Exchange log">
            <Table
              rows={log.data ?? []}
              empty="No calls yet."
              columns={[
                { header: "Time", cell: (l: any) => <span data-no-translate>{fmtDateTime(l.at)}</span> },
                { header: "System", cell: (l: any) => <span data-no-translate>{l.system.toUpperCase()}</span> },
                { header: "Operation", cell: (l: any) => <span data-no-translate>{l.operation}</span> },
                { header: "Direction", cell: (l: any) => l.direction },
                { header: "Result", cell: (l: any) => <Badge tone={l.ok ? "green" : "amber"}>{l.ok ? "OK" : "Not found"}</Badge> },
                { header: "User", cell: (l: any) => <span data-no-translate>{l.user_name ?? "—"}</span> },
              ]}
            />
          </Card>
        )}
      </div>
    </>
  );
}

function Lookup({ title, field, path, bodyKey, onDone }: { title: string; field: string; path: string; bodyKey: string; onDone: () => void }) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card title={title}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            setResult(await api(path, { body: { [bodyKey]: value } }));
            onDone();
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <Field label={field}><Input required value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        <Button type="submit">Check</Button>
        <ErrorBox message={error} />
        {result && (result.found ? (
          <dl data-no-translate className="space-y-0.5 text-xs text-slate-700">
            {Object.entries(result).filter(([k]) => k !== "found" && k !== "simulated").map(([k, v]) => <div key={k}><span className="text-slate-400">{k}:</span> {String(v)}</div>)}
          </dl>
        ) : <p className="text-sm text-amber-800">Not found.</p>)}
      </form>
    </Card>
  );
}

function ItdbCard({ onDone }: { onDone: () => void }) {
  const [items, setItems] = useState<any[] | null>(null);
  return (
    <Card title="IAEA ITDB (receive only)">
      <Button onClick={async () => { setItems((await api("/integrations/itdb/fetch", { method: "POST" })).items); onDone(); }}>Fetch latest items</Button>
      {items && (
        <ul className="mt-3 space-y-2 text-xs">
          {items.map((i) => (
            <li key={i.reference} data-no-translate><span className="font-mono">{i.reference}</span> · {i.category} — {i.summary}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SignInConfig({ config, onSaved }: { config: any; onSaved: () => void }) {
  const [v, setV] = useState({
    nas: { enabled: !!config.nas?.enabled, issuer: config.nas?.issuer ?? "", client_id: config.nas?.client_id ?? "" },
    ldap: { enabled: !!config.ldap?.enabled, url: config.ldap?.url ?? "", base_dn: config.ldap?.base_dn ?? "" },
  });
  const yesNo = [{ value: "true", label: "Enabled" }, { value: "false", label: "Disabled" }];
  return (
    <Card title="Sign-in services">
      <Form submitLabel="Save" onSubmit={async () => { await api("/integrations/config", { method: "PUT", body: v }); onSaved(); }}>
        <Field label="National ID sign-in (Tawtheeq / NAS, OIDC)"><Select options={yesNo} value={String(v.nas.enabled)} onChange={(e) => setV({ ...v, nas: { ...v.nas, enabled: e.target.value === "true" } })} /></Field>
        <Field label="OIDC issuer URL"><Input value={v.nas.issuer} onChange={(e) => setV({ ...v, nas: { ...v.nas, issuer: e.target.value } })} /></Field>
        <Field label="OIDC client ID" wide><Input value={v.nas.client_id} onChange={(e) => setV({ ...v, nas: { ...v.nas, client_id: e.target.value } })} /></Field>
        <Field label="Active Directory / LDAP"><Select options={yesNo} value={String(v.ldap.enabled)} onChange={(e) => setV({ ...v, ldap: { ...v.ldap, enabled: e.target.value === "true" } })} /></Field>
        <Field label="LDAP URL"><Input value={v.ldap.url} onChange={(e) => setV({ ...v, ldap: { ...v.ldap, url: e.target.value } })} /></Field>
        <Field label="Base DN" wide><Input value={v.ldap.base_dn} onChange={(e) => setV({ ...v, ldap: { ...v.ldap, base_dn: e.target.value } })} /></Field>
        <p className="text-xs text-slate-500 sm:col-span-2">These settings are stored for the production connection. Until then, users sign in with their RadReg password.</p>
      </Form>
    </Card>
  );
}
