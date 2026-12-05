# RadReg

RadReg is a regulatory information system for radiation sources. It is for a national regulator that
licenses, registers and inspects users of radioactive sources and radiation generators. It keeps a national register of
facilities and sources, with full cradle-to-grave history. Licensing, inspection and enforcement run through it, and every change is recorded in an
append-only audit trail.

It is an independent, original application. It is not affiliated with or endorsed by any international organisation.

## What it covers

The scope follows the regulator's project card (translated in [docs/requirements.md](docs/requirements.md), with the status of each objective).
Mission: track radiation-emitting devices and sources from entry until they leave service, protecting people, the public, workers and the environment.

| Area | What you can do |
| --- | --- |
| **Dashboard** | Notification inbox by category (amendments, notifications and updates, renewal requests, data approval/validation requests, withdrawals) with read/unread and period filters. Alerts: lost or stolen sources, Category 1–3 sources without a valid licence, licences expiring, calibration due, doses above the investigation level or limits, overdue inspections with none planned, open high-severity events. Plus key counts and work queues |
| **Facilities** | Licensees and sites with practice, region, contact and Commercial Registration number (verified against the Commercial Registry). Each facility page shows its sources, licences, inspections, enforcement, workers, events and documents |
| **Sources and devices** | Sealed and unsealed sources, radiation generators, associated equipment, measuring instruments (with calibration due date) and transport vehicles (with plate number). Activity is decay-corrected and the category (1–5) computed from A/D; a manual category needs a recorded reason. Security level A/B/C follows the category. Append-only history from import (with the customs declaration number) to export, disposal or decommissioning. Recording a loss or theft notifies the Ministry of Interior |
| **Regulatory processes** | A catalogue of 16 process types: institutional, import, export, transfer, transport, vehicle, worker and disposal authorizations, registration, and seven services (calibration, consultancy, import/export, maintenance and QC, personal dose monitoring, waste management, worker training). Each type has its own required documents, items it covers, standard validity and default terms, all editable under **Regulatory system settings**. Every application follows seven steps: application details (practice, items, required documents) → authorization terms → workflow assignment (verifying and deciding officer) → verification (each document verified or rejected) → decision → generated authorization or rejection letter (stored PDF) → certificate. Tabs show linked processes, history, generated documents, assignments and documents |
| **Follow-up actions** | Import, export, permanent transfer and temporary transfer actions recorded against an approved, valid authorization; each one updates the register history of the items (temporary transfers stay open until the return is recorded) |
| **Licence lifecycle** | Draft → submitted → under review → approved / rejected; then renew, amend, withdraw, suspend, reinstate or cancel. Four-eyes rule, reasons required for negative decisions. A renewal or amendment is a linked request; once approved it supersedes the old licence, which stays valid until the new one starts. Approved licences get a PDF certificate with a QR code and a public verification page (`/verify/<code>`) |
| **Inspections** | Risk-based programme (interval from the highest source category and the practice), planning, electronic checklists (administrator-defined) whose non-compliant items raise findings, corrective actions with due dates and closure notes |
| **Enforcement** | Warnings, notices, directives, fines, suspension and revocation orders, facility closure; linked to findings and the licence concerned; referral to the Ministry of Justice |
| **Radiological events** | Lost, stolen and found sources, overexposure, contamination, transport and other events, from report to closure, with an ITDB relevance flag and reference |
| **Departments** | Units of a facility, each with its own radiation protection officer |
| **Toolkit** | Worker qualifications: academic degrees, attended courses, professional degrees and medical fitness certificates (expired ones highlighted); exposed workers per event; nuclear security events |
| **Statistics** | Counts by type, status, practice, nuclide, dose band and more, as bar charts with CSV export |
| **File library** | Every document in the system in one place, plus reference files (regulations, guides, forms) |
| **Workers and doses** | Occupationally exposed workers (Category A/B) and dose records (effective, lens, skin). Annual and 5-year totals graded against the investigation level (6 mSv) and limits (20 mSv average, 50 mSv in one year, lens 20, skin 500). CSV import matched by national ID, CSV export, exchange with the National Dose Registry |
| **Reports** | Nine ready-made reports (expiring licences, register by category, lost/stolen, entries and exits, doses, inspection programme, enforcement, events, calibration due) with CSV export for Excel and print-to-PDF |
| **Integrations** | Commercial Registry, Customs, Ministry of Interior, Ministry of Justice, National Dose Registry, IAEA ITDB (receive only); settings for national-ID sign-in (Tawtheeq/NAS, OIDC) and Active Directory/LDAP. Every call is logged. **All connectors are simulated**: they answer locally and are marked as simulated until production access over the government network is configured |
| **Documents** | Attach files to facilities, sources, licences, inspections, enforcement actions, workers and events. The administrator sets allowed types and maximum size; the content must match the file type |
| **Regulatory system settings** | About 40 reference lists (practices, regions, transport modes, non-compliance categories, manufacturers and models, …) with Arabic names, and the process catalogue with its required documents |
| **Administration** | Users (admin-managed, no self-registration), custom roles with a permission matrix, upload rules, inspection checklists |
| **Audit trail** | Who changed what, when, with before/after values, including sign-ins and failed sign-ins. The database refuses updates and deletes |
| **Arabic** | The whole interface switches between English and Arabic (right-to-left) from the top bar or login page |

### Roles

Roles are stored in the database and edited on **Roles and permissions**. The built-in roles are:

| Role | Can |
| --- | --- |
| Administrator | Everything |
| Registry officer | Facilities, sources and devices, documents, external checks |
| Licensing officer | Licences (prepare, review, decide) and documents |
| Inspector | Inspections, checklists, findings, enforcement, events, documents |
| Dosimetry officer | Workers, dose records, NDR exchange |
| Viewer | Read-only access |

Permissions are enforced by the API (`requirePermission`) from the role stored in the database. The UI only hides controls.
At least one active user must keep the right to manage users.

## Run it locally

Requirements: Node.js 20+ and Docker.

```bash
cp .env.example .env
```

```bash
npm install
```

```bash
npm run db:up
```

```bash
npm run db:migrate && npm run db:seed
```

```bash
npm run dev
```

Open http://localhost:5173. The API runs on http://localhost:4000, and Postgres on localhost:5544.

The demo accounts all use the password `radreg-demo-2026`:

| Email | Role |
| --- | --- |
| admin@radreg.test | Administrator |
| registry@radreg.test | Registry officer |
| licensing@radreg.test | Licensing officer (Sofia) |
| licensing2@radreg.test | Licensing officer (Rahul) |
| inspector@radreg.test | Inspector |
| dosimetry@radreg.test | Dosimetry officer |
| viewer@radreg.test | Viewer |

Two licensing officers exist so you can try the four-eyes rule. Whoever prepared an application cannot approve it.
All demo organisations, people and serial numbers are fictional.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests for permissions, licence lifecycle and validity, decay, categories, security levels, dose levels and inspection intervals |
| `npm run typecheck` | Type-check API and web |
| `npm run db:reset` | Drop everything, re-migrate, re-seed |
| `npm run db:down` | Stop Postgres (data is kept in a Docker volume) |

## Put it online

See [docs/deploy.md](docs/deploy.md): a Render Blueprint (`render.yaml`) deploys the app and a Postgres database
from this repository, with generated secrets and a non-public password for the demo accounts.

## Project layout

```
shared/   Pure domain rules used by both API and UI: permissions, licence workflow, source physics, doses, inspections
server/   Express + TypeScript API, SQL migrations (server/db/migrations), seed script
web/      React + TypeScript + Tailwind single-page app (Vite); web/src/i18n-dict.json holds the Arabic translations
docs/     requirements.md: English translation of the project card and status per objective
```

Design notes:

- **Reference numbers** (`FAC-0001`, `SRC-0003`, `AUTH-2026-0004`, `INS-2026-0001`, `ENF-2026-0001`) come from a
  database counter (`next_ref`), so they are unique and never reused.
- **Source history** is a separate append-only table. The current status and holder are the latest history row
  (`source_current` view). To correct a mistake, add a new record.
- **Audit entries** are written in the same transaction as the change they describe, so a change cannot be saved without its audit row.
- **Categories** are computed, not stored. The D-values and half-lives in `shared/src/sources.ts` are a starter
  reference table. A regulator must check them against its official reference data before relying on them.
  Unknown nuclides are shown as "not assessed" and are never guessed.

- **Integrations** live in `server/src/integrations.ts`, one function per operation. Replacing a simulated body with the
  real government API does not change routes or screens.
- **Translations** are applied to the page text at runtime from an English→Arabic dictionary. Areas holding user data
  are marked `data-no-translate`. Add new interface text to `web/src/i18n-dict.json`.

## Not yet included (candidate next steps)

- Live connections to the national systems (needs GOVNET/GDX access and credentials); real NAS/LDAP sign-in
- Digitally signed certificates (currently verified by QR lookup), and an Arabic version of the PDF certificate
- Report designer, configurable workflows and custom screens/entities (objective 14)
- Licensee portal, email notifications, MFA, encryption at rest, native mobile apps, AI-assisted analysis

## Security notes for anything beyond local use

- Set a long random `JWT_SECRET` and serve over HTTPS (the session cookie is `Secure` when `NODE_ENV=production`).
- Replace the demo accounts. Seeding is skipped when users already exist.
- The sign-in throttle is in memory. Use a shared store if you run several API instances.
