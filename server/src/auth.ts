import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { can, type Permission } from "@radreg/shared";
import { pool } from "./db";

const SECRET = process.env.JWT_SECRET || "dev-only-change-me";
if (process.env.NODE_ENV === "production" && (SECRET === "dev-only-change-me" || SECRET.length < 32)) {
  throw new Error("Set JWT_SECRET to a random value of at least 32 characters in production.");
}
export const COOKIE = "radreg_session";
const TTL_SECONDS = 8 * 60 * 60;

export interface SessionUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  role_name: string;
  permissions: string[];
}

/** Loads an active user with their role's current permissions. */
export async function loadSessionUser(id: string): Promise<SessionUser | undefined> {
  const { rows } = await pool.query(
    `select u.id, u.email, u.full_name, u.role, r.name as role_name, r.permissions
     from users u join roles r on r.key = u.role where u.id = $1 and u.active`,
    [id],
  );
  return rows[0];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export function issueSession(res: Response, userId: string) {
  const token = jwt.sign({ sub: userId }, SECRET, { expiresIn: TTL_SECONDS });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: TTL_SECONDS * 1000,
  });
}

/** Loads the user from the database on every request, so deactivation and role changes apply immediately. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  try {
    const payload = jwt.verify(token, SECRET) as { sub: string };
    const user = await loadSessionUser(payload.sub);
    if (user) req.user = user;
  } catch {
    // invalid or expired token: treated as anonymous
  }
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Please sign in." });
  next();
}

export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Please sign in." });
    if (!can(req.user.permissions, permission)) {
      return res.status(403).json({ error: "Your role does not allow this action." });
    }
    next();
  };
}
