-- RadReg core schema.
create extension if not exists pgcrypto;

-- Users are created by administrators only; there is no self-registration.
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  full_name text not null,
  password_hash text not null,
  role text not null check (role in ('admin','registry_officer','licensing_officer','inspector','viewer')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Reference numbers (e.g. FAC-0001, AUTH-2026-0004) come from a counter per prefix and year,
-- so numbers are unique, gap-tolerant and never reused.
create table ref_counters (
  prefix text not null,
  year int not null,
  last_value int not null default 0,
  primary key (prefix, year)
);

create or replace function next_ref(p_prefix text, p_with_year boolean default false)
returns text language plpgsql as $$
declare
  y int := case when p_with_year then extract(year from now())::int else 0 end;
  v int;
begin
  insert into ref_counters(prefix, year, last_value) values (p_prefix, y, 1)
  on conflict (prefix, year) do update set last_value = ref_counters.last_value + 1
  returning last_value into v;
  if p_with_year then
    return p_prefix || '-' || y || '-' || lpad(v::text, 4, '0');
  end if;
  return p_prefix || '-' || lpad(v::text, 4, '0');
end $$;

create table facilities (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  name text not null,
  legal_person text,
  practice text not null,
  status text not null default 'in_operation' check (status in ('planned','in_operation','suspended','closed')),
  region text,
  address text,
  contact_name text,
  contact_email text,
  contact_phone text,
  notes text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sources (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  kind text not null check (kind in ('sealed','unsealed','generator')),
  nuclide text,
  activity_tbq numeric,
  reference_date date,
  serial_no text,
  manufacturer text,
  model text,
  max_kv numeric,
  max_ma numeric,
  description text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint radioactive_needs_nuclide check (kind = 'generator' or nuclide is not null)
);
create unique index sources_serial_unique on sources (manufacturer, serial_no) where serial_no is not null and manufacturer is not null;

-- Cradle-to-grave history: each status change is a new row. Rows are never edited or deleted.
create table source_history (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references sources(id),
  status text not null check (status in ('in_use','in_storage','disused','transferred','exported','disposed','lost','stolen','recovered')),
  facility_id uuid references facilities(id),
  status_date date not null,
  note text,
  recorded_by uuid references users(id),
  created_at timestamptz not null default clock_timestamp()
);
create index on source_history (source_id, status_date desc, created_at desc);

create view source_current as
select distinct on (h.source_id)
  h.source_id, h.status, h.facility_id, h.status_date
from source_history h
order by h.source_id, h.status_date desc, h.created_at desc;

create table authorizations (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  facility_id uuid not null references facilities(id),
  auth_type text not null check (auth_type in ('registration','use_licence','import','export','transfer','disposal')),
  practice text,
  scope text,
  conditions text,
  status text not null default 'draft' check (status in ('draft','submitted','under_review','approved','rejected','withdrawn','suspended','revoked')),
  valid_from date,
  valid_until date,
  assigned_officer uuid references users(id),
  decided_by uuid references users(id),
  decided_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table authorization_sources (
  authorization_id uuid not null references authorizations(id) on delete cascade,
  source_id uuid not null references sources(id),
  primary key (authorization_id, source_id)
);

-- Workflow trail for authorizations (who moved it, from what, to what, and why).
create table authorization_events (
  id uuid primary key default gen_random_uuid(),
  authorization_id uuid not null references authorizations(id),
  action text not null,
  from_status text,
  to_status text not null,
  comment text,
  actor uuid references users(id),
  created_at timestamptz not null default clock_timestamp()
);

create table inspections (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  facility_id uuid not null references facilities(id),
  inspection_type text not null check (inspection_type in ('routine','pre_licensing','reactive','follow_up')),
  status text not null default 'planned' check (status in ('planned','in_progress','completed','cancelled')),
  scheduled_date date not null,
  conducted_date date,
  lead_inspector uuid references users(id),
  summary text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint completed_has_date check (status <> 'completed' or conducted_date is not null)
);

create table findings (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references inspections(id),
  severity text not null check (severity in ('observation','minor','major','critical')),
  requirement text,
  description text not null,
  due_date date,
  status text not null default 'open' check (status in ('open','closed')),
  closed_at date,
  closure_note text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table enforcement_actions (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  facility_id uuid not null references facilities(id),
  finding_id uuid references findings(id),
  action_type text not null check (action_type in ('warning','notice_of_violation','directive','fine','suspension_order','revocation')),
  status text not null default 'open' check (status in ('open','complied','escalated','closed')),
  issued_date date not null,
  due_date date,
  amount numeric,
  description text not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Audit trail: written by the API in the same transaction as each change.
create table audit_log (
  id bigserial primary key,
  at timestamptz not null default clock_timestamp(),
  user_id uuid references users(id),
  user_email text,
  action text not null,
  entity_type text not null,
  entity_id text,
  entity_ref text,
  before jsonb,
  after jsonb,
  ip text
);
create index on audit_log (entity_type, entity_id);
create index on audit_log (at desc);

-- Append-only guard for history tables: an update or delete raises an error even from SQL clients.
create or replace function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;

create trigger audit_log_append_only before update or delete on audit_log
  for each row execute function forbid_change();
create trigger source_history_append_only before update or delete on source_history
  for each row execute function forbid_change();
create trigger authorization_events_append_only before update or delete on authorization_events
  for each row execute function forbid_change();
