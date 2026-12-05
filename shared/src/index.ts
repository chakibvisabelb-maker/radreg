export * from "./roles";
export * from "./authorization-workflow";
export * from "./sources";
export * from "./inspections";
export * from "./doses";

export function label(value: string | null | undefined): string {
  if (!value) return "—";
  const s = value.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export * from "./processes";
