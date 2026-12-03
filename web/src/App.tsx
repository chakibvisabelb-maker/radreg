import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Permission } from "@radreg/shared";
import { Logo } from "./components/Logo";
import { cx, Loading } from "./components/ui";
import { LanguageToggle } from "./i18n";
import { RolesPage, SettingsPage } from "./pages/Admin";
import { AuditPage } from "./pages/Audit";
import { AuthorizationDetail, AuthorizationsPage } from "./pages/Authorizations";
import { DashboardPage } from "./pages/Dashboard";
import { EnforcementPage } from "./pages/Enforcement";
import { EventDetail, EventsPage } from "./pages/Events";
import { FacilitiesPage, FacilityDetail } from "./pages/Facilities";
import { InspectionDetail, InspectionProgrammePage, InspectionsPage } from "./pages/Inspections";
import { IntegrationsPage } from "./pages/Integrations";
import { LoginPage } from "./pages/Login";
import { ReportsPage } from "./pages/Reports";
import { SourceDetail, SourcesPage } from "./pages/Sources";
import { UsersPage } from "./pages/Users";
import { VerifyPage } from "./pages/Verify";
import { WorkerDetail, WorkersPage } from "./pages/Workers";
import { useSession } from "./session";

const NAV: { to: string; label: string; perm?: Permission; section?: string }[] = [
  { to: "/", label: "Dashboard" },
  { to: "/facilities", label: "Facilities", section: "Register" },
  { to: "/sources", label: "Sources and devices" },
  { to: "/workers", label: "Workers and doses" },
  { to: "/authorizations", label: "Licences", section: "Regulatory processes" },
  { to: "/inspections", label: "Inspections" },
  { to: "/programme", label: "Inspection programme" },
  { to: "/enforcement", label: "Enforcement" },
  { to: "/events", label: "Radiological events" },
  { to: "/reports", label: "Reports", section: "Information" },
  { to: "/integrations", label: "Integrations" },
  { to: "/audit", label: "Audit trail", perm: "audit:read", section: "Administration" },
  { to: "/users", label: "Users", perm: "user:manage" },
  { to: "/roles", label: "Roles and permissions", perm: "user:manage" },
  { to: "/settings", label: "Settings", perm: "settings:manage" },
];

export function App() {
  const { pathname } = useLocation();
  // Certificate verification is public: anyone scanning a QR code can check it without an account.
  if (pathname.startsWith("/verify/")) {
    return (
      <Routes>
        <Route path="/verify/:code" element={<VerifyPage />} />
      </Routes>
    );
  }
  return <Shell />;
}

function Shell() {
  const { user, ready, can, signOut } = useSession();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  if (!ready) return <Loading />;
  if (!user) return <LoginPage />;

  const items = NAV.filter((n) => !n.perm || can(n.perm));
  return (
    <div className="flex min-h-full">
      <div className="fixed inset-x-0 top-0 z-30 flex items-center justify-between bg-brand-900 px-4 py-2.5 text-white lg:hidden print:hidden">
        <div className="flex items-center gap-2"><Logo /><span className="font-semibold">RadReg</span></div>
        <button aria-label="Menu" onClick={() => setMenuOpen(!menuOpen)} className="rounded px-2 py-1 text-xl leading-none hover:bg-white/10">☰</button>
      </div>
      {menuOpen && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setMenuOpen(false)} />}
      <aside
        className={cx(
          "fixed inset-y-0 start-0 z-40 flex h-screen w-64 shrink-0 flex-col bg-brand-900 text-brand-100 transition-transform lg:sticky lg:top-0 print:hidden",
          !menuOpen && "max-lg:-translate-x-full max-lg:rtl:translate-x-full",
        )}
      >
        <div className="flex items-center gap-2.5 px-5 py-5">
          <Logo />
          <div>
            <div className="text-base font-semibold tracking-tight text-white">RadReg</div>
            <div className="text-[11px] leading-tight text-brand-100/70">National register of radiation sources and devices</div>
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
        <p className="px-5 pb-3 text-[11px] italic leading-snug text-brand-100/60">
          Protecting people, the public, workers and the environment from radiation hazards.
        </p>
        <div className="border-t border-white/10 px-5 py-4 text-sm">
          <div className="font-medium text-white" data-no-translate>{user.full_name}</div>
          <div className="text-xs text-brand-100/70">{user.role_name}</div>
          <div className="mt-2 flex gap-4">
            <button onClick={signOut} className="text-xs text-brand-100/80 underline-offset-2 hover:text-white hover:underline">
              Sign out
            </button>
            <LanguageToggle className="text-brand-100/80 hover:text-white" />
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 pb-7 pt-16 sm:px-8 lg:pt-7 print:p-0">
        <div className="mx-auto max-w-6xl">
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/facilities" element={<FacilitiesPage />} />
            <Route path="/facilities/:id" element={<FacilityDetail />} />
            <Route path="/sources" element={<SourcesPage />} />
            <Route path="/sources/:id" element={<SourceDetail />} />
            <Route path="/workers" element={<WorkersPage />} />
            <Route path="/workers/:id" element={<WorkerDetail />} />
            <Route path="/authorizations" element={<AuthorizationsPage />} />
            <Route path="/authorizations/:id" element={<AuthorizationDetail />} />
            <Route path="/inspections" element={<InspectionsPage />} />
            <Route path="/inspections/:id" element={<InspectionDetail />} />
            <Route path="/programme" element={<InspectionProgrammePage />} />
            <Route path="/enforcement" element={<EnforcementPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/:id" element={<EventDetail />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/integrations" element={<IntegrationsPage />} />
            {can("audit:read") && <Route path="/audit" element={<AuditPage />} />}
            {can("user:manage") && <Route path="/users" element={<UsersPage />} />}
            {can("user:manage") && <Route path="/roles" element={<RolesPage />} />}
            {can("settings:manage") && <Route path="/settings" element={<SettingsPage />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}
