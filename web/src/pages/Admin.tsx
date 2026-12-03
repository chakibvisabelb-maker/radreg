import { useState } from "react";
import { PERMISSION_LABELS, PERMISSIONS } from "@radreg/shared";
import { api, useApi } from "../api";
import { Badge, Button, Card, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, Select, Table, Textarea } from "../components/ui";

// ---------------- Roles ----------------
export function RolesPage() {
  const { data, error, reload } = useApi<any[]>("/roles");
  const [editing, setEditing] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  return (
    <>
      <PageHeader
        title="Roles and permissions"
        subtitle="Define the roles your organisation needs and choose exactly what each one may do. Changes apply at the user's next request."
        actions={<Button variant="primary" onClick={() => setCreating(true)}>New role</Button>}
      />
      <ErrorBox message={error ?? rowError} />
      {!data ? (
        <Loading />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-start text-xs text-slate-500">
                  <th className="px-2 py-2 font-medium">Permission</th>
                  {data.map((r) => (
                    <th key={r.key} className="px-2 py-2 text-center font-medium">
                      <button className="text-brand-700 hover:underline" onClick={() => setEditing(r)}>{r.name}</button>
                      <div className="font-normal text-slate-400"><span data-no-translate>{r.user_count}</span> users</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PERMISSIONS.map((p) => (
                  <tr key={p}>
                    <td className="px-2 py-1.5 text-slate-700">{PERMISSION_LABELS[p]}</td>
                    {data.map((r) => (
                      <td key={r.key} className="px-2 py-1.5 text-center">{r.permissions.includes(p) ? <span className="text-brand-700">●</span> : <span className="text-slate-300">·</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">Select a role name to edit it. Built-in roles can be edited but not deleted; the Administrator role always keeps every permission.</p>
        </Card>
      )}
      <Modal title="New role" open={creating} onClose={() => setCreating(false)} wide>
        <RoleForm onCancel={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />
      </Modal>
      <Modal title="Edit role" open={!!editing} onClose={() => setEditing(null)} wide>
        {editing && (
          <RoleForm
            initial={editing}
            onCancel={() => setEditing(null)}
            onSaved={() => { setEditing(null); reload(); }}
            onDelete={
              !editing.built_in && editing.user_count === 0
                ? async () => {
                    try {
                      await api(`/roles/${editing.key}`, { method: "DELETE" });
                      setEditing(null);
                      reload();
                    } catch (e) {
                      setRowError((e as Error).message);
                    }
                  }
                : undefined
            }
          />
        )}
      </Modal>
    </>
  );
}

function RoleForm({ initial, onSaved, onCancel, onDelete }: { initial?: any; onSaved: () => void; onCancel: () => void; onDelete?: () => void }) {
  const [v, setV] = useState<any>(initial ?? { key: "", name: "", description: "", permissions: [] });
  const locked = initial?.key === "admin";
  const toggle = (p: string) => setV({ ...v, permissions: v.permissions.includes(p) ? v.permissions.filter((x: string) => x !== p) : [...v.permissions, p] });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        if (initial) await api(`/roles/${initial.key}`, { method: "PATCH", body: { name: v.name, description: v.description, ...(locked ? {} : { permissions: v.permissions }) } });
        else await api("/roles", { body: v });
        onSaved();
      }}
    >
      <Field label="Name *">
        <Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <Field label="Key *" hint="Lowercase letters, digits and underscores; cannot be changed later.">
        <Input required disabled={!!initial} pattern="[a-z][a-z0-9_]{1,39}" value={v.key} onChange={(e) => setV({ ...v, key: e.target.value })} />
      </Field>
      <Field label="Description" wide>
        <Textarea rows={2} value={v.description ?? ""} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Field>
      <fieldset className="sm:col-span-2">
        <legend className="mb-2 text-xs font-medium text-slate-600">Permissions</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {PERMISSIONS.map((p) => (
            <label key={p} className="flex items-center gap-2 text-sm">
              <input type="checkbox" disabled={locked} checked={v.permissions.includes(p)} onChange={() => toggle(p)} />
              {PERMISSION_LABELS[p]}
            </label>
          ))}
        </div>
      </fieldset>
      {onDelete && (
        <div className="sm:col-span-2">
          <Button type="button" variant="danger" onClick={onDelete}>Delete role</Button>
        </div>
      )}
    </Form>
  );
}

// ---------------- Settings: uploads and checklists ----------------
export function SettingsPage() {
  const { data: rules, reload } = useApi<any>("/settings/uploads");
  const { data: templates, reload: reloadTemplates } = useApi<any[]>("/checklists");
  const [tpl, setTpl] = useState<any>(null);
  return (
    <>
      <PageHeader title="Settings" subtitle="File upload rules and electronic inspection checklists." />
      <div className="grid gap-5">
        <Card title="File uploads">{rules ? <UploadRules rules={rules} onSaved={reload} /> : <Loading />}</Card>
        <Card title="Inspection checklists" actions={<Button onClick={() => setTpl({ name: "", practice: "", active: true, items: [] })}>New checklist</Button>}>
          <Table
            rows={templates ?? []}
            onRowClick={(t) => setTpl(t)}
            columns={[
              { header: "Name", cell: (t: any) => <span data-no-translate>{t.name}</span> },
              { header: "Practice", cell: (t: any) => t.practice ?? "All practices" },
              { header: "Items", cell: (t: any) => <span data-no-translate>{t.items.length}</span> },
              { header: "Status", cell: (t: any) => <Badge tone={t.active ? "green" : "slate"}>{t.active ? "Active" : "Inactive"}</Badge> },
            ]}
          />
        </Card>
      </div>
      <Modal title="Checklist" open={!!tpl} onClose={() => setTpl(null)} wide>
        {tpl && <ChecklistForm initial={tpl} onCancel={() => setTpl(null)} onSaved={() => { setTpl(null); reloadTemplates(); }} />}
      </Modal>
    </>
  );
}

function UploadRules({ rules, onSaved }: { rules: any; onSaved: () => void }) {
  const [types, setTypes] = useState<string[]>(rules.allowed_types);
  const [maxMb, setMaxMb] = useState(String(rules.max_mb));
  const [saved, setSaved] = useState(false);
  return (
    <Form
      submitLabel="Save upload rules"
      onSubmit={async () => {
        await api("/settings/uploads", { method: "PUT", body: { allowed_types: types, max_mb: Number(maxMb) } });
        setSaved(true);
        onSaved();
      }}
    >
      <fieldset>
        <legend className="mb-2 text-xs font-medium text-slate-600">Allowed file types</legend>
        <div className="flex flex-wrap gap-3">
          {rules.supported_types.map((t: string) => (
            <label key={t} className="flex items-center gap-1.5 text-sm" data-no-translate>
              <input type="checkbox" checked={types.includes(t)} onChange={() => { setSaved(false); setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t]); }} />
              {t.toUpperCase()}
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-400">The file content is checked too, so a renamed file of another type is refused.</p>
      </fieldset>
      <Field label="Maximum size per file (MB)">
        <Input type="number" min={1} max={100} required value={maxMb} onChange={(e) => { setSaved(false); setMaxMb(e.target.value); }} />
        {saved && <span className="mt-1 block text-xs text-emerald-700">Saved.</span>}
      </Field>
    </Form>
  );
}

function ChecklistForm({ initial, onSaved, onCancel }: { initial: any; onSaved: () => void; onCancel: () => void }) {
  const [v, setV] = useState({ name: initial.name, practice: initial.practice ?? "", active: initial.active });
  const [text, setText] = useState((initial.items as any[]).map((i) => `${i.id} | ${i.section} | ${i.text}`).join("\n"));
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        const items = text
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l, n) => {
            const parts = l.split("|").map((p) => p.trim());
            if (parts.length < 3) throw new Error(`Line ${n + 1}: use the form "ID | Section | Requirement".`);
            return { id: parts[0], section: parts[1], text: parts.slice(2).join(" | ") };
          });
        const body = { ...v, items };
        if (initial.id) await api(`/checklists/${initial.id}`, { method: "PATCH", body });
        else await api("/checklists", { body });
        onSaved();
      }}
    >
      <Field label="Name *">
        <Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <Field label="Practice" hint="Leave empty for all practices.">
        <Input value={v.practice} onChange={(e) => setV({ ...v, practice: e.target.value })} />
      </Field>
      <Field label="Items *" hint="One per line: ID | Section | Requirement" wide>
        <Textarea rows={10} className="font-mono text-xs" required value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field label="Status">
        <Select options={[{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }]} value={String(v.active)} onChange={(e) => setV({ ...v, active: e.target.value === "true" })} />
      </Field>
    </Form>
  );
}
