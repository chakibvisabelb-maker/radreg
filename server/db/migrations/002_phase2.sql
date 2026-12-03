-- Phase 2: custom roles, documents, licence lifecycle, devices and entry tracking,
-- workers and doses, radiological events, risk-based inspections with checklists, settings and integrations.

-- ---------- Custom roles ----------
create table roles (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null,
  description text,
  permissions text[] not null default '{}',
  built_in boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into roles (key, name, description, permissions, built_in) values
  ('admin', 'Administrator', 'Full access, including users, roles, settings and the audit trail',
    array['facility:write','source:write','authorization:write','authorization:decide','inspection:write','enforcement:write',
          'worker:write','event:write','document:upload','integration:use','settings:manage','user:manage','audit:read'], true),
  ('registry_officer', 'Registry officer', 'Maintains the national register of facilities, sources and devices',
    array['facility:write','source:write','document:upload','integration:use'], true),
  ('licensing_officer', 'Licensing officer', 'Prepares, reviews and decides on authorizations',
    array['authorization:write','authorization:decide','facility:write','document:upload','integration:use'], true),
  ('inspector', 'Inspector', 'Plans and carries out inspections, records findings and enforcement',
    array['inspection:write','enforcement:write','event:write','document:upload'], true),
  ('dosimetry_officer', 'Dosimetry officer', 'Maintains the occupational dose register',
    array['worker:write','document:upload','integration:use'], true),
  ('viewer', 'Viewer (read-only)', 'Read-only access to registers and processes', '{}', true);

alter table users drop constraint users_role_check;
alter table users add constraint users_role_fk foreign key (role) references roles(key);
alter table users add column national_id text unique;

-- ---------- Settings (file upload rules, integration configuration) ----------
create table settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);
insert into settings (key, value) values
  ('uploads', '{"allowed_types": ["pdf", "docx", "jpg", "png"], "max_mb": 10}'),
  ('integrations', '{"nas": {"enabled": false, "issuer": "", "client_id": ""},
                     "ldap": {"enabled": false, "url": "", "base_dn": ""},
                     "mode": "simulated"}');

-- ---------- Documents ----------
create table documents (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id uuid not null,
  filename text not null,
  extension text not null,
  mime text not null,
  size_bytes int not null,
  sha256 text not null,
  content bytea not null,
  uploaded_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index on documents (entity_type, entity_id);

-- ---------- Licence lifecycle ----------
alter table authorizations drop constraint authorizations_status_check;
alter table authorizations add constraint authorizations_status_check
  check (status in ('draft','submitted','under_review','approved','rejected','withdrawn','suspended','revoked','superseded'));
alter table authorizations add column request_kind text not null default 'new'
  check (request_kind in ('new','renewal','amendment'));
alter table authorizations add column parent_id uuid references authorizations(id);
alter table authorizations add column verification_code text unique;
create unique index one_open_child_per_licence on authorizations (parent_id)
  where parent_id is not null and status in ('draft','submitted','under_review');

-- ---------- Devices, entry tracking, manual category ----------
alter table sources drop constraint sources_kind_check;
alter table sources add constraint sources_kind_check
  check (kind in ('sealed','unsealed','generator','equipment','instrument','vehicle'));
alter table sources drop constraint radioactive_needs_nuclide;
alter table sources add constraint radioactive_needs_nuclide
  check (kind not in ('sealed','unsealed') or nuclide is not null);
alter table sources add column plate_no text;
alter table sources add column calibration_due date;
alter table sources add column category_override int check (category_override between 1 and 5);
alter table sources add column category_override_reason text;
alter table sources add constraint override_needs_reason
  check (category_override is null or coalesce(trim(category_override_reason), '') <> '');

alter table source_history drop constraint source_history_status_check;
alter table source_history add constraint source_history_status_check
  check (status in ('imported','in_use','in_storage','disused','transferred','exported','disposed','decommissioned','lost','stolen','recovered'));
alter table source_history add column reference text;

-- ---------- Occupational exposure ----------
create table workers (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  national_id text unique,
  full_name text not null,
  birth_date date,
  gender text check (gender in ('female','male')),
  facility_id uuid references facilities(id),
  occupation text,
  classification text not null default 'A' check (classification in ('A','B')),
  active boolean not null default true,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table dose_records (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references workers(id),
  facility_id uuid references facilities(id),
  period_start date not null,
  period_end date not null,
  effective_msv numeric not null check (effective_msv >= 0),
  skin_msv numeric check (skin_msv >= 0),
  lens_msv numeric check (lens_msv >= 0),
  dosimetry_service text,
  origin text not null default 'manual' check (origin in ('manual','import','ndr')),
  note text,
  created_by uuid references users(id),
  created_at timestamptz not null default clock_timestamp(),
  constraint period_order check (period_end >= period_start)
);
create unique index dose_period_unique on dose_records (worker_id, period_start, period_end, coalesce(facility_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------- Radiological events ----------
create table radiological_events (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  event_type text not null check (event_type in ('lost_source','stolen_source','found_source','overexposure','contamination','transport','equipment_failure','unauthorized_possession','other')),
  severity text not null default 'low' check (severity in ('low','medium','high')),
  status text not null default 'open' check (status in ('open','under_investigation','closed')),
  occurred_at date not null,
  reported_at date not null,
  facility_id uuid references facilities(id),
  source_id uuid references sources(id),
  location text,
  description text not null,
  actions_taken text,
  persons_exposed int,
  itdb_relevant boolean not null default false,
  itdb_reference text,
  closed_at date,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Risk-based inspections and electronic checklists ----------
create table checklist_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  practice text,
  items jsonb not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table inspections add column checklist_template_id uuid references checklist_templates(id);
alter table inspections add column checklist_answers jsonb not null default '{}';

alter table enforcement_actions drop constraint enforcement_actions_action_type_check;
alter table enforcement_actions add constraint enforcement_actions_action_type_check
  check (action_type in ('warning','notice_of_violation','directive','fine','suspension_order','revocation','facility_closure'));
alter table enforcement_actions add column authorization_id uuid references authorizations(id);

-- ---------- Integrations ----------
create table integration_log (
  id bigserial primary key,
  at timestamptz not null default clock_timestamp(),
  system text not null,
  direction text not null check (direction in ('outbound','inbound')),
  operation text not null,
  entity_type text,
  entity_id text,
  request jsonb,
  response jsonb,
  ok boolean not null,
  simulated boolean not null default true,
  user_id uuid references users(id)
);
create trigger integration_log_append_only before update or delete on integration_log
  for each row execute function forbid_change();

alter table facilities add column cr_number text;
alter table facilities add column cr_verified_at timestamptz;
