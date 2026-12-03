import { useState } from "react";
import { api, fmtDate, useApi } from "../api";
import { Badge, Button, Card, ErrorBox, Field, Form, Input, Loading, Modal, PageHeader, Select, Table } from "../components/ui";
import { useSession } from "../session";

function useRoleOptions() {
  const { data } = useApi<any[]>("/roles");
  return (data ?? []).map((r) => ({ value: r.key, label: r.name }));
}

export function UsersPage() {
  const { user: me } = useSession();
  const { data, error, loading, reload } = useApi<any[]>("/users");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<any>(null);

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Accounts are created here by administrators; there is no self-registration. Every change is recorded in the audit trail."
        actions={<Button variant="primary" onClick={() => setCreating(true)}>New user</Button>}
      />
      <Card>
        <ErrorBox message={error} />
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={data ?? []}
            columns={[
              { header: "Name", cell: (u) => <span className="font-medium"><span data-no-translate>{u.full_name}</span>{u.id === me!.id && <span className="ms-1 text-xs text-slate-400">(you)</span>}</span> },
              { header: "Email", cell: (u) => <span data-no-translate>{u.email}</span> },
              { header: "Role", cell: (u) => u.role_name },
              { header: "Status", cell: (u) => <Badge tone={u.active ? "green" : "slate"}>{u.active ? "Active" : "Deactivated"}</Badge> },
              { header: "Created", cell: (u) => fmtDate(u.created_at) },
              { header: "", cell: (u) => <Button variant="ghost" onClick={() => setEditing(u)}>Edit</Button>, className: "text-end" },
            ]}
          />
        )}
      </Card>
      <Modal title="New user" open={creating} onClose={() => setCreating(false)}>
        <UserForm onCancel={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />
      </Modal>
      <Modal title="Edit user" open={!!editing} onClose={() => setEditing(null)}>
        {editing && <UserForm initial={editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      </Modal>
    </>
  );
}

function UserForm({ initial, onSaved, onCancel }: { initial?: any; onSaved: () => void; onCancel: () => void }) {
  const roleOptions = useRoleOptions();
  const [v, setV] = useState<any>(initial ? { ...initial, national_id: initial.national_id ?? "", password: "" } : { email: "", full_name: "", national_id: "", role: "viewer", password: "", active: true });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Form
      onCancel={onCancel}
      onSubmit={async () => {
        if (initial) {
          const body: any = { full_name: v.full_name, national_id: v.national_id, role: v.role, active: v.active };
          if (v.password) body.password = v.password;
          await api(`/users/${initial.id}`, { method: "PATCH", body });
        } else {
          await api("/users", { body: { email: v.email, full_name: v.full_name, national_id: v.national_id, role: v.role, password: v.password } });
        }
        onSaved();
      }}
    >
      <Field label="Full name *" wide>
        <Input required value={v.full_name} onChange={set("full_name")} />
      </Field>
      <Field label="Email *">
        <Input type="email" required disabled={!!initial} value={v.email} onChange={set("email")} />
      </Field>
      <Field label="National ID" hint="Used for sign-in through the national identity service.">
        <Input value={v.national_id} onChange={set("national_id")} />
      </Field>
      <Field label="Role *">
        <Select options={roleOptions} value={v.role} onChange={set("role")} />
      </Field>
      {initial && (
        <Field label="Account">
          <Select options={[{ value: "true", label: "Active" }, { value: "false", label: "Deactivated" }]} value={String(v.active)} onChange={(e) => setV({ ...v, active: e.target.value === "true" })} />
        </Field>
      )}
      <Field label={initial ? "New password (leave blank to keep)" : "Initial password *"} hint="At least 10 characters. Share it with the user through a secure channel." wide>
        <Input type="password" autoComplete="new-password" required={!initial} minLength={10} value={v.password} onChange={set("password")} />
      </Field>
    </Form>
  );
}
