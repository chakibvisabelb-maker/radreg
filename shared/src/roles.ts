// Roles and permissions. Pure data, shared by the API (enforcement) and the UI (hiding controls).

export const ROLES = [
  "admin",
  "registry_officer",
  "licensing_officer",
  "inspector",
  "viewer",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrator",
  registry_officer: "Registry officer",
  licensing_officer: "Licensing officer",
  inspector: "Inspector",
  viewer: "Viewer (read-only)",
};

export const PERMISSIONS = [
  "facility:write",
  "source:write",
  "authorization:write",
  "authorization:decide",
  "inspection:write",
  "enforcement:write",
  "user:manage",
  "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MATRIX: Record<Role, Permission[]> = {
  admin: [...PERMISSIONS],
  registry_officer: ["facility:write", "source:write"],
  licensing_officer: ["authorization:write", "authorization:decide", "facility:write"],
  inspector: ["inspection:write", "enforcement:write"],
  viewer: [],
};

export function can(role: Role | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[role]?.includes(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return [...MATRIX[role]];
}
