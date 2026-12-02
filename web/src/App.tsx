import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { ROLE_LABELS, type Permission } from "@radreg/shared";
import { Logo } from "./components/Logo";
import { cx, Loading } from "./components/ui";
import { AuditPage } from "./pages/Audit";
import { AuthorizationDetail, AuthorizationsPage } from "./pages/Authorizations";
import { DashboardPage } from "./pages/Dashboard";
import { EnforcementPage } from "./pages/Enforcement";
import { FacilitiesPage, FacilityDetail } from "./pages/Facilities";
import { InspectionDetail, InspectionsPage } from "./pages/Inspections";
import { LoginPage } from "./pages/Login";
import { SourceDetail, SourcesPage } from "./pages/Sources";
import { UsersPage } from "./pages/Users";
import { useSession } from "./session";

const NAV: { to: string; label: string; perm?: Permission; section?: string }[] = [
  { to: "/", label: "Dashboard" },
  { to: "/facilities", label: "Facilities", section: "Register" },
  { to: "/sources", label: "Radiation sources" },
  { to: "/authorizations", label: "Authorizations", section: "Regulatory processes" },
  { to: "/inspections", label: "Inspections" },
  { to: "/enforcement", label: "Enforcement" },
  { to: "/audit", label: "Audit trail", perm: "audit:read", section: "Administration" },
  { to: "/users", label: "Users", perm: "user:manage" },
];

export function App() {
  const { user, ready, can, signOut } = useSession();
  if (!ready) return <Loading />;
  if (!user) return <LoginPage />;

  const items = NAV.filter((n) => !n.perm || can(n.perm));
  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-brand-900 text-brand-100">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <Logo />
          <div>
            <div className="text-base font-semibold tracking-tight text-white">RadReg</div>
            <div className="text-[11px] leading-tight text-brand-100/70">Radiation source regulatory register</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 text-sm">
          {items.map((n) => (
            <div key={n.to}>
              {n.section && <div className="px-2 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-brand-100/50">{n.section}</div>}
              <NavLink
                to={n.to}
                end={n.to === "/"}
                className={({ isActive }) => cx("block rounded-md px-2.5 py-1.5", isActive ? "bg-white/12 font-medium text-white" : "hover:bg-white/6 hover:text-white")}
              >
                {n.label}
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="border-t border-white/10 px-5 py-4 text-sm">
          <div className="font-medium text-white">{user.full_name}</div>
          <div className="text-xs text-brand-100/70">{ROLE_LABELS[user.role]}</div>
          <button onClick={signOut} className="mt-2 text-xs text-brand-100/80 underline-offset-2 hover:text-white hover:underline">
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-7">
        <div className="mx-auto max-w-6xl">
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/facilities" element={<FacilitiesPage />} />
            <Route path="/facilities/:id" element={<FacilityDetail />} />
            <Route path="/sources" element={<SourcesPage />} />
            <Route path="/sources/:id" element={<SourceDetail />} />
            <Route path="/authorizations" element={<AuthorizationsPage />} />
            <Route path="/authorizations/:id" element={<AuthorizationDetail />} />
            <Route path="/inspections" element={<InspectionsPage />} />
            <Route path="/inspections/:id" element={<InspectionDetail />} />
            <Route path="/enforcement" element={<EnforcementPage />} />
            {can("audit:read") && <Route path="/audit" element={<AuditPage />} />}
            {can("user:manage") && <Route path="/users" element={<UsersPage />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}
