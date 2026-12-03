// Permissions. Roles are stored in the database (admins can create custom roles);
// each role is a named set of these permissions. The API enforces them; the UI only hides controls.

export const PERMISSIONS = [
  "facility:write",
  "source:write",
  "authorization:write",
  "authorization:decide",
  "inspection:write",
  "enforcement:write",
  "worker:write",
  "event:write",
  "document:upload",
  "integration:use",
  "settings:manage",
  "user:manage",
  "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  "facility:write": "Register and edit facilities",
  "source:write": "Register sources and devices, record status changes",
  "authorization:write": "Prepare and process authorizations",
  "authorization:decide": "Take licensing decisions (approve, reject, suspend, cancel)",
  "inspection:write": "Plan and record inspections and findings",
  "enforcement:write": "Issue and update enforcement actions",
  "worker:write": "Maintain workers and dose records",
  "event:write": "Record and follow up radiological events",
  "document:upload": "Attach documents",
  "integration:use": "Run checks against external systems",
  "settings:manage": "Manage settings, checklists and integrations",
  "user:manage": "Manage users and roles",
  "audit:read": "Read the audit trail",
};

/** Role keys are free-form (custom roles); built-in keys are listed for seeding and defaults. */
export type Role = string;

export function can(permissions: readonly string[] | undefined | null, permission: Permission): boolean {
  return !!permissions && permissions.includes(permission);
}

export function isPermission(p: string): p is Permission {
  return (PERMISSIONS as readonly string[]).includes(p);
}
