import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { permissionsFor } from "@radreg/shared";
import { audit } from "../audit";
import { COOKIE, issueSession, requireUser } from "../auth";
import { pool } from "../db";
import { h, HttpError } from "../http";

export const authRouter = Router();

// Simple in-memory throttle: 5 failed attempts per email per 15 minutes.
const failures = new Map<string, { count: number; first: number }>();
const WINDOW_MS = 15 * 60 * 1000;

function throttled(email: string) {
  const f = failures.get(email);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW_MS) {
    failures.delete(email);
    return false;
  }
  return f.count >= 5;
}

authRouter.post(
  "/login",
  h(async (req, res) => {
    const { email, password } = z
      .object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) })
      .parse(req.body);
    if (throttled(email)) throw new HttpError(429, "Too many failed attempts. Try again in 15 minutes.");
    const { rows } = await pool.query("select * from users where lower(email) = $1", [email]);
    const user = rows[0];
    const ok = user && user.active && (await bcrypt.compare(password, user.password_hash));
    if (!ok) {
      const f = failures.get(email) ?? { count: 0, first: Date.now() };
      f.count += 1;
      failures.set(email, f);
      await audit(pool, req, "login_failed", "user", { id: user?.id ?? null, ref: email });
      throw new HttpError(401, "Wrong email or password, or the account is deactivated.");
    }
    failures.delete(email);
    issueSession(res, user.id);
    req.user = { id: user.id, email: user.email, full_name: user.full_name, role: user.role };
    await audit(pool, req, "login", "user", { id: user.id, ref: user.email });
    res.json({ user: req.user, permissions: permissionsFor(user.role) });
  }),
);

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

authRouter.get("/me", requireUser, (req, res) => {
  res.json({ user: req.user, permissions: permissionsFor(req.user!.role) });
});
