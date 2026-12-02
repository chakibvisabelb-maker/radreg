# RadReg

RadReg is a regulatory information system for radiation sources. It is for a national regulator that
licenses, registers and inspects users of radioactive sources and radiation generators. It keeps a national register of
facilities and sources, with full cradle-to-grave history. Licensing, inspection and enforcement run through it, and every change is recorded in an
append-only audit trail.

It is an independent, original application. It is not affiliated with or endorsed by any international organisation.

## What the MVP covers

| Area | What you can do |
| --- | --- |
| **Dashboard** | Sources reported lost or stolen, applications waiting for action, authorizations expiring within 90 days, upcoming inspections, overdue findings, sources by security category |
| **Facilities** | Register of licensees/sites with practice, region, contact; one page per facility showing its sources, authorizations, inspections and enforcement |
| **Radiation sources** | Sealed and unsealed sources and radiation generators. Activity is decay-corrected to today and the security category (1–5) is computed from A/D. Status history is append-only (in use, in storage, disused, transferred, exported, disposed, lost, stolen, recovered) |
| **Authorizations** | Registrations, licences, import/export/transfer/disposal. Workflow: draft → submitted → under review → approved / rejected, then suspend, reinstate or revoke. Includes a four-eyes rule, reasons required for negative decisions, a validity period required for approval, terms locked after the decision, and expiry shown automatically |
| **Inspections** | Planning, results, findings with severity and due dates, closure with a resolution note, overdue flags |
| **Enforcement** | Warnings, notices of violation, directives, fines, suspension and revocation orders, linked to findings and tracked to compliance |
| **Users & roles** | Admin-managed accounts with no self-registration. Five roles. The last active admin cannot be removed |
| **Audit trail** | Who changed what, when, with before/after values, including sign-ins and failed sign-ins. The database refuses updates and deletes |

### Roles

| Role | Can |
| --- | --- |
| Administrator | Everything, including users and the audit trail |
| Registry officer | Facilities and sources (register, edit, record status changes) |
| Licensing officer | Authorizations (prepare, review, decide) and facility details |
| Inspector | Inspections, findings, enforcement actions |
| Viewer | Read-only access to the register and processes |

Permissions live in `shared/src/roles.ts` and are enforced by the API. The UI only hides controls.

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
| viewer@radreg.test | Viewer |

Two licensing officers exist so you can try the four-eyes rule. Whoever prepared an application cannot approve it.
All demo organisations, people and serial numbers are fictional.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests for roles, workflow rules, decay and categorization |
| `npm run typecheck` | Type-check API and web |
| `npm run db:reset` | Drop everything, re-migrate, re-seed |
| `npm run db:down` | Stop Postgres (data is kept in a Docker volume) |

## Project layout

```
shared/   Pure domain rules used by both API and UI: roles, authorization workflow, source physics
server/   Express + TypeScript API, SQL migrations (server/db/migrations), seed script
web/      React + TypeScript + Tailwind single-page app (Vite)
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

## Not yet included (candidate next steps)

- Occupationally exposed workers and dose records, with dose-limit reports
- Radiological incidents and events register
- Licensee portal (external users submitting applications online), document attachments, generated certificates
- Import/export notifications between regulators, source manufacturers/models catalogue
- Configurable master data (regions, practices, nuclide table) from the UI, translations, MFA / directory sign-in
- Printable reports and statistics exports

## Security notes for anything beyond local use

- Set a long random `JWT_SECRET` and serve over HTTPS (the session cookie is `Secure` when `NODE_ENV=production`).
- Replace the demo accounts. Seeding is skipped when users already exist.
- The sign-in throttle is in memory. Use a shared store if you run several API instances.
