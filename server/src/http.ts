import type { NextFunction, Request, Response } from "express";
import { ZodError, z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found.`);

/** Wraps async route handlers so thrown errors reach the error middleware. */
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return res.status(400).json({ error: `${first.path.join(".") || "input"}: ${first.message}`, issues: err.issues });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  const pgErr = err as { code?: string; detail?: string; message?: string };
  if (pgErr.code === "23505") return res.status(409).json({ error: `Duplicate value. ${pgErr.detail ?? ""}`.trim() });
  if (pgErr.code === "23503") return res.status(409).json({ error: "This record is referenced by other records." });
  if (pgErr.code === "23514") return res.status(400).json({ error: `Invalid value: ${pgErr.message}` });
  console.error(err);
  res.status(500).json({ error: "Unexpected server error." });
}

// Shared zod helpers: empty strings from forms become null.
const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
export const optText = z.preprocess(emptyToNull, z.string().trim().max(5000).nullable().optional());
export const optDate = z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").nullable().optional());
export const reqDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");
export const optNum = z.preprocess(
  (v) => (v === "" || v === undefined ? null : typeof v === "string" ? Number(v) : v),
  z.number().nonnegative().finite().nullable().optional(),
);
export const optUuid = z.preprocess(emptyToNull, z.string().uuid().nullable().optional());

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
