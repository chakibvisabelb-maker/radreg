import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { can as canPerm, type Permission } from "@radreg/shared";
import { api } from "./api";

export interface SessionUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  role_name: string;
  permissions: string[];
}

interface SessionValue {
  user: SessionUser | null;
  ready: boolean;
  can: (p: Permission) => boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api<{ user: SessionUser }>("/auth/me")
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
    const onSignedOut = () => setUser(null);
    window.addEventListener("radreg:signed-out", onSignedOut);
    return () => window.removeEventListener("radreg:signed-out", onSignedOut);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const r = await api<{ user: SessionUser }>("/auth/login", { body: { email, password } });
    setUser(r.user);
  }, []);

  const signOut = useCallback(async () => {
    await api("/auth/logout", { method: "POST" });
    setUser(null);
  }, []);

  const can = useCallback((p: Permission) => canPerm(user?.permissions, p), [user]);

  return <Ctx.Provider value={{ user, ready, can, signIn, signOut }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}
