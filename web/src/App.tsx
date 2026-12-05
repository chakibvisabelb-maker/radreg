import { useEffect, useRef, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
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
import { useApi } from "./api";
import {
  DepartmentsPage, ExposedWorkersPage, FollowUpsPage, LibraryPage, QualificationsPage, SecurityEventsPage, StatisticsPage, SystemSettingsPage,
} from "./pages/Processes";

interface MenuItem { to: string; label: string; perm?: Permission }
interface MenuGroup { title: string; items: MenuItem[] }
interface Menu { label: string; to?: string; groups?: MenuGroup[]; perm?: Permission }

function useMenus(): Menu[] {
  const { data: types } = useApi<any[]>("/request-types");
  const byGroup = (g: string): MenuItem[] =>
    (types ?? []).filter((t) => t.grp === g && t.active).map((t) => ({ to: `/authorizations?type=${t.key}`, label: t.name }));
  return [
    { label: "Dashboard", to: "/" },
    {
      label: "Regulatory processes",
      groups: [
        { title: "Authorizations", items: [...byGroup("authorization"), ...byGroup("registration"), { to: "/authorizations", label: "All regulatory processes" }] },
        { title: "Services", items: byGroup("service") },
        {
          title: "Follow-up actions",
          items: [
            { to: "/follow-ups?kind=import", label: "Import authorization follow up action" },
            { to: "/follow-ups?kind=export", label: "Export authorization follow up action" },
            { to: "/follow-ups?kind=permanent_transfer", label: "Permanent transfer authorization follow up action" },
            { to: "/follow-ups?kind=temporary_transfer", label: "Temporary transfer authorization follow up action" },
          ],
        },
        {
          title: "Inspections and events",
          items: [
            { to: "/inspections", label: "Inspections" },
            { to: "/programme", label: "Inspection programme" },
            { to: "/enforcement", label: "Enforcement" },
            { to: "/events", label: "Radiological events" },
            { to: "/security-events", label: "Nuclear security events" },
            { to: "/exposed-workers", label: "Exposed workers" },
          ],
        },
      ],
    },
    {
      label: "Inventory",
      groups: [
        {
          title: "Infrastructure",
          items: [
            { to: "/facilities", label: "Facilities" },
            { to: "/departments", label: "Departments" },
            { to: "/workers", label: "Workers and doses" },
          ],
        },
        {
          title: "Sources and equipment",
          items: [
            { to: "/sources?kind=sealed", label: "Sealed sources" },
            { to: "/sources?kind=unsealed", label: "Unsealed sources" },
            { to: "/sources?kind=generator", label: "Radiation generators" },
            { to: "/sources?kind=equipment", label: "Associated equipment" },
            { to: "/sources?kind=instrument", label: "RadMeters and instruments" },
            { to: "/sources?kind=vehicle", label: "Vehicles" },
            { to: "/sources", label: "All register items" },
          ],
        },
        {
          title: "Toolkit",
          items: [
            { to: "/qualifications?kind=academic_degree", label: "Academic degrees" },
            { to: "/qualifications?kind=training_course", label: "Attended courses" },
            { to: "/qualifications?kind=professional_degree", label: "Professional degrees" },
            { to: "/qualifications?kind=medical_fitness", label: "Medical fitness certificates" },
          ],
        },
      ],
    },
    { label: "Reports", to: "/reports" },
    { label: "Statistics", to: "/statistics" },
    {
      label: "Regulatory system settings",
      groups: [
        { title: "Reference data", items: [{ to: "/system-settings", label: "Lists and process types" }, { to: "/integrations", label: "Integrations" }] },
        {
          title: "Administration",
          items: [
            { to: "/users", label: "Users", perm: "user:manage" },
            { to: "/roles", label: "Roles and permissions", perm: "user:manage" },
            { to: "/settings", label: "Upload rules and checklists", perm: "settings:manage" },
            { to: "/audit", label: "Audit trail", perm: "audit:read" },
          ],
        },
      ],
    },
    { label: "File library", to: "/library" },
  ];
}

function isActive(menu: Menu, pathname: string, search: string) {
  const here = pathname + search;
  if (menu.to) return menu.to === "/" ? pathname === "/" : pathname.startsWith(menu.to);
  return (menu.groups ?? []).some((g) => g.items.some((i) => here === i.to || pathname === i.to.split("?")[0]));
}

function TopNav({ menus, onNavigate }: { menus: Menu[]; onNavigate: () => void }) {
  const { can } = useSession();
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(null);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => setOpen(null), [pathname, search]);
  return (
    <div ref={ref} className="flex flex-col gap-0.5 lg:flex-row lg:items-center lg:gap-1">
      {menus.map((m) => {
        const active = isActive(m, pathname, search);
        const cls = cx("rounded-md px-3 py-2 text-sm whitespace-nowrap", active ? "bg-white/15 font-medium text-white" : "text-brand-100 hover:bg-white/10 hover:text-white");
        if (m.to) {
          return (
            <Link key={m.label} to={m.to} className={cls} onClick={onNavigate}>
              {m.label}
            </Link>
          );
        }
        const groups = (m.groups ?? []).map((g) => ({ ...g, items: g.items.filter((i) => !i.perm || can(i.perm)) })).filter((g) => g.items.length);
        return (
          <div key={m.label} className="relative">
            <button className={cx(cls, "flex w-full items-center justify-between gap-1")} onClick={() => setOpen(open === m.label ? null : m.label)} aria-expanded={open === m.label}>
              {m.label} <span className="text-[10px] opacity-70">▾</span>
            </button>
            {open === m.label && (
              <div className="z-50 mt-1 rounded-lg bg-white p-4 text-slate-700 shadow-xl ring-1 ring-slate-200 lg:fixed lg:left-1/2 lg:top-[3.4rem] lg:w-max lg:max-w-[min(96vw,72rem)] lg:-translate-x-1/2">
                <div className={cx("grid gap-x-8 gap-y-4", groups.length > 2 ? "lg:grid-cols-4" : groups.length === 2 ? "lg:grid-cols-2" : "")}>
                  {groups.map((g) => (
                    <div key={g.title} className="min-w-48">
                      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g.title}</div>
                      <ul className="space-y-0.5">
                        {g.items.map((i) => (
                          <li key={i.to}>
                            <Link
                              to={i.to}
                              onClick={() => { setOpen(null); onNavigate(); }}
                              className={cx("block rounded px-2 py-1 text-sm hover:bg-brand-50 hover:text-brand-800", pathname + search === i.to && "bg-brand-50 font-medium text-brand-800")}
                            >
                              {i.label}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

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
  const { user, ready } = useSession();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  if (!ready) return <Loading />;
  if (!user) return <LoginPage />;
  return <SignedIn menuOpen={menuOpen} setMenuOpen={setMenuOpen} />;
}

function SignedIn({ menuOpen, setMenuOpen }: { menuOpen: boolean; setMenuOpen: (v: boolean) => void }) {
  const { user: u, can, signOut } = useSession();
  const user = u!;
  const menus = useMenus();

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-40 bg-brand-900 text-white shadow print:hidden">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5 py-1">
            <Logo />
            <div className="leading-tight">
              <div className="text-base font-semibold tracking-tight">RadReg</div>
              <div className="hidden text-[10px] text-brand-100/70 xl:block">National register of radiation sources</div>
            </div>
          </Link>
          <nav className="hidden flex-1 lg:block">
            <TopNav menus={menus} onNavigate={() => undefined} />
          </nav>
          <div className="ms-auto hidden items-center gap-3 text-sm lg:flex">
            <div className="text-end leading-tight">
              <div className="font-medium" data-no-translate>{user.full_name}</div>
              <div className="text-[11px] text-brand-100/70">{user.role_name}</div>
            </div>
            <LanguageToggle className="rounded px-2 py-1 text-brand-100/80 hover:bg-white/10 hover:text-white" />
            <button onClick={signOut} className="rounded px-2 py-1 text-xs text-brand-100/80 hover:bg-white/10 hover:text-white">Sign out</button>
          </div>
          <button aria-label="Menu" onClick={() => setMenuOpen(!menuOpen)} className="ms-auto rounded px-2 py-1 text-xl leading-none hover:bg-white/10 lg:hidden">☰</button>
        </div>
        {menuOpen && (
          <div className="max-h-[80vh] overflow-y-auto border-t border-white/10 px-4 pb-4 pt-2 lg:hidden">
            <TopNav menus={menus} onNavigate={() => setMenuOpen(false)} />
            <div className="mt-3 flex items-center gap-4 border-t border-white/10 pt-3 text-sm">
              <span data-no-translate>{user.full_name}</span>
              <LanguageToggle className="text-brand-100/80 hover:text-white" />
              <button onClick={signOut} className="text-xs text-brand-100/80 hover:text-white">Sign out</button>
            </div>
          </div>
        )}
      </header>
      <main className="px-4 pb-10 pt-6 sm:px-6 print:p-0">
        <div className="mx-auto max-w-7xl">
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
            <Route path="/follow-ups" element={<FollowUpsPage />} />
            <Route path="/departments" element={<DepartmentsPage />} />
            <Route path="/qualifications" element={<QualificationsPage />} />
            <Route path="/security-events" element={<SecurityEventsPage />} />
            <Route path="/exposed-workers" element={<ExposedWorkersPage />} />
            <Route path="/statistics" element={<StatisticsPage />} />
            <Route path="/system-settings" element={<SystemSettingsPage />} />
            <Route path="/library" element={<LibraryPage />} />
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
