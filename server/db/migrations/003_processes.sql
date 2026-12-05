-- Phase 3: process catalogue with per-type requirements, workflow steps, follow-up actions,
-- notifications, departments, worker qualifications, security events, lookups and the file library.

-- ---------- Request (process) catalogue ----------
create table request_types (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  grp text not null check (grp in ('authorization','registration','service')),
  name text not null,
  prefix text not null check (prefix ~ '^[A-Z]{2,6}$'),
  -- Which inventory items an application of this type can cover.
  items text[] not null default '{}',
  validity_months int check (validity_months between 1 and 120),
  -- [{ "key": "...", "label": "...", "required": true }]
  required_documents jsonb not null default '[]',
  default_terms text,
  follow_up text check (follow_up in ('import','export','transfer')),
  active boolean not null default true,
  sort int not null default 0
);

insert into request_types (key, grp, name, prefix, items, validity_months, follow_up, sort, default_terms, required_documents) values
('use_licence','authorization','Institutional authorization','AINS','{sealed,unsealed,generator,equipment}',36,null,10,
 'Use only the items listed in this authorization, at the authorized facility. Keep a radiation protection officer appointed. Report any loss, theft or incident within 24 hours.',
 '[{"key":"cr_copy","label":"Commercial registration copy","required":true},{"key":"rpo_appointment","label":"Radiation protection officer appointment letter","required":true},{"key":"radiation_protection_programme","label":"Radiation protection programme","required":true},{"key":"emergency_plan","label":"Emergency plan","required":true},{"key":"site_plan","label":"Site and shielding plan","required":false}]'),
('import','authorization','Authorization of import','AIMP','{sealed,unsealed,generator,equipment}',6,'import',20,
 'Import only the items and quantities listed. Present this authorization to Customs. Record the arrival within 7 days.',
 '[{"key":"proforma_invoice","label":"Proforma invoice","required":true},{"key":"supplier_certificate","label":"Source certificate from the supplier","required":true},{"key":"return_agreement","label":"Return agreement for disused sources","required":true},{"key":"end_user_licence","label":"End user''s valid licence","required":true}]'),
('export','authorization','Authorization of export','AEXP','{sealed,unsealed,generator,equipment}',6,'export',30,
 'Export only the items listed. Confirm receipt by the foreign recipient.',
 '[{"key":"recipient_authorization","label":"Recipient''s authorization in the receiving country","required":true},{"key":"transport_documents","label":"Transport documents","required":true}]'),
('transfer','authorization','Authorization of transfer','ATRF','{sealed,unsealed,generator,equipment}',3,'transfer',40,
 'Transfer only to the receiving facility named. Both facilities update their inventory.',
 '[{"key":"receiver_licence","label":"Receiving facility''s licence","required":true},{"key":"transfer_agreement","label":"Transfer agreement","required":true}]'),
('transport','authorization','Authorization of transport','ATRN','{sealed,unsealed,vehicle}',3,null,50,
 'Transport in approved packages, with placarded vehicles and trained drivers. Carry this authorization during transport.',
 '[{"key":"package_certificate","label":"Package approval certificate","required":true},{"key":"route_plan","label":"Route and security plan","required":true},{"key":"driver_training","label":"Driver training certificate","required":true}]'),
('vehicle','authorization','Authorization of vehicle','AVEH','{vehicle}',12,null,60,
 'The vehicle may carry radioactive material only while placarded and fitted with the approved safety equipment.',
 '[{"key":"vehicle_registration","label":"Vehicle registration (Istimara)","required":true},{"key":"vehicle_inspection","label":"Vehicle technical inspection","required":true},{"key":"vehicle_photos","label":"Photos of placards and securing points","required":false}]'),
('worker','authorization','Authorization of worker','AWRK','{worker}',24,null,70,
 'The worker may perform radiation work only under the facility''s radiation protection programme, wearing a personal dosimeter.',
 '[{"key":"training_course","label":"Radiation protection training course certificate","required":true},{"key":"academic_qualification","label":"Academic qualification","required":true},{"key":"medical_fitness","label":"Medical fitness certificate","required":true},{"key":"qid_copy","label":"Qatar ID copy","required":true}]'),
('registration','registration','Registration','REG','{sealed,generator,equipment}',60,null,80,
 'Registered for low-risk use only. Notify any change of location or ownership.',
 '[{"key":"cr_copy","label":"Commercial registration copy","required":true},{"key":"device_certificate","label":"Device or source certificate","required":true}]'),
('disposal','authorization','Authorization of disposal','ADSP','{sealed,unsealed,generator,equipment}',3,null,90,
 'Dispose only through the authorized waste route; keep the disposal certificate.',
 '[{"key":"waste_route","label":"Waste route / receiving waste facility agreement","required":true}]'),
('service_calibration','service','Service - Calibration','SCAL','{}',24,null,110,null,
 '[{"key":"lab_accreditation","label":"Laboratory accreditation","required":true},{"key":"reference_instruments","label":"Reference instrument calibration certificates","required":true},{"key":"staff_qualifications","label":"Staff qualifications","required":true}]'),
('service_consultancy','service','Service - Consultancy','SCON','{}',24,null,120,null,
 '[{"key":"academic_qualification","label":"Academic qualification","required":true},{"key":"experience_cv","label":"CV with relevant experience","required":true},{"key":"professional_degree","label":"Professional certification","required":false}]'),
('service_import_export','service','Service - Import Export','SIMX','{}',24,null,130,null,
 '[{"key":"cr_copy","label":"Commercial registration copy","required":true},{"key":"supplier_agreements","label":"Supplier agreements","required":true}]'),
('service_maintenance_qc','service','Service - Maintenance and Quality Control','SMQC','{}',24,null,140,null,
 '[{"key":"manufacturer_authorization","label":"Manufacturer''s service authorization","required":true},{"key":"qc_procedures","label":"Quality control procedures","required":true},{"key":"staff_training","label":"Staff training certificates","required":true}]'),
('service_dose_monitoring','service','Service - Personal Dose Monitoring','SPDM','{}',24,null,150,null,
 '[{"key":"lab_accreditation","label":"Dosimetry laboratory accreditation","required":true},{"key":"intercomparison","label":"Latest intercomparison results","required":true}]'),
('service_waste_management','service','Service - Radioactive Waste Management','SRWM','{}',24,null,160,null,
 '[{"key":"waste_facility","label":"Waste storage facility description","required":true},{"key":"safety_assessment","label":"Safety assessment","required":true}]'),
('service_worker_training','service','Service - Worker Training in Radiation','SWTR','{}',24,null,170,null,
 '[{"key":"training_programme","label":"Training programme and syllabus","required":true},{"key":"trainer_qualifications","label":"Trainers'' qualifications","required":true}]');

alter table authorizations drop constraint authorizations_auth_type_check;
alter table authorizations add constraint authorizations_auth_type_fk foreign key (auth_type) references request_types(key);

alter table authorizations add column trigger text not null default 'manual' check (trigger in ('manual','renewal','amendment','system'));
alter table authorizations add column to_facility_id uuid references facilities(id);
alter table authorizations add column transfer_type text check (transfer_type in ('permanent','temporary'));
alter table authorizations add column counterpart text;
alter table authorizations add column return_due date;
update authorizations set trigger = request_kind where request_kind in ('renewal','amendment');

create table authorization_workers (
  authorization_id uuid not null references authorizations(id) on delete cascade,
  worker_id uuid not null references workers(id),
  primary key (authorization_id, worker_id)
);

-- Workflow assignment: who verifies and who decides, with a due date.
create table authorization_assignments (
  id uuid primary key default gen_random_uuid(),
  authorization_id uuid not null references authorizations(id),
  step text not null check (step in ('verification','decision')),
  assignee uuid not null references users(id),
  due_date date,
  status text not null default 'pending' check (status in ('pending','done')),
  note text,
  assigned_by uuid references users(id),
  assigned_at timestamptz not null default now(),
  completed_at timestamptz
);
create index on authorization_assignments (authorization_id);
create index on authorization_assignments (assignee, status);

-- Documents generated by the system (authorization letters), kept as issued.
create table generated_documents (
  id uuid primary key default gen_random_uuid(),
  authorization_id uuid not null references authorizations(id),
  kind text not null check (kind in ('authorization_letter','rejection_letter')),
  filename text not null,
  sha256 text not null,
  content bytea not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create trigger generated_documents_append_only before update or delete on generated_documents
  for each row execute function forbid_change();

-- ---------- Documents: requirement checklist, verification, file library ----------
alter table documents alter column entity_id drop not null;
alter table documents add constraint documents_entity_check check (entity_type = 'library' or entity_id is not null);
alter table documents add column requirement_key text;
alter table documents add column review_status text not null default 'pending' check (review_status in ('pending','verified','rejected'));
alter table documents add column reviewed_by uuid references users(id);
alter table documents add column reviewed_at timestamptz;
alter table documents add column review_note text;
alter table documents add column title text;
alter table documents add column category text;

-- ---------- Follow-up actions after an approved import / export / transfer ----------
create table follow_up_actions (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  authorization_id uuid not null references authorizations(id),
  kind text not null check (kind in ('import','export','permanent_transfer','temporary_transfer')),
  action_date date not null,
  reference text,
  counterpart text,
  notes text,
  return_due date,
  returned_on date,
  status text not null default 'completed' check (status in ('open','completed')),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create table follow_up_items (
  follow_up_id uuid not null references follow_up_actions(id) on delete cascade,
  source_id uuid not null references sources(id),
  primary key (follow_up_id, source_id)
);

-- ---------- Notifications inbox ----------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('amendment','update','renewal','validation','withdrawal')),
  title text not null,
  body text,
  entity_type text,
  entity_id uuid,
  ref text,
  recipient uuid references users(id),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index on notifications (created_at desc);
create table notification_reads (
  notification_id uuid not null references notifications(id) on delete cascade,
  user_id uuid not null references users(id),
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

-- ---------- Departments and radiation protection officers ----------
create table departments (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  facility_id uuid not null references facilities(id),
  name text not null,
  practice text,
  rpo_name text,
  rpo_email text,
  rpo_phone text,
  active boolean not null default true,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table facilities add column rpo_name text;
alter table facilities add column rpo_email text;
alter table facilities add column rpo_phone text;
alter table facilities add column updated_on_register date;
alter table sources add column department_id uuid references departments(id);
alter table sources add column device_type text;

-- ---------- Workers: qualifications (inventory toolkit) ----------
create table worker_qualifications (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references workers(id),
  kind text not null check (kind in ('academic_degree','training_course','professional_degree','medical_fitness')),
  title text not null,
  institution text,
  obtained_on date,
  valid_until date,
  notes text,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index on worker_qualifications (worker_id);

-- ---------- Events: security event types, exposed workers ----------
alter table radiological_events drop constraint radiological_events_event_type_check;
alter table radiological_events add constraint radiological_events_event_type_check
  check (event_type in ('lost_source','stolen_source','found_source','overexposure','contamination','transport','equipment_failure','unauthorized_possession','security_breach','sabotage','unauthorized_access','other'));
create table event_workers (
  event_id uuid not null references radiological_events(id) on delete cascade,
  worker_id uuid not null references workers(id),
  dose_msv numeric check (dose_msv >= 0),
  notes text,
  primary key (event_id, worker_id)
);

-- ---------- Reference lists (Regulatory System Settings) ----------
create table lookups (
  id uuid primary key default gen_random_uuid(),
  list text not null check (list ~ '^[a-z][a-z0-9_]{1,40}$'),
  code text not null,
  name text not null,
  name_ar text,
  active boolean not null default true,
  sort int not null default 0,
  unique (list, code)
);

create or replace function seed_lookup(p_list text, p_names text[]) returns void language plpgsql as $$
declare i int;
begin
  for i in 1 .. array_length(p_names, 1) loop
    insert into lookups (list, code, name, sort)
    values (p_list, lower(regexp_replace(p_names[i], '[^A-Za-z0-9]+', '_', 'g')), p_names[i], i * 10)
    on conflict do nothing;
  end loop;
end $$;

select seed_lookup('practices', array['Industrial radiography','Industrial gauging','Well logging','Radiotherapy','Nuclear medicine','Diagnostic radiology','Dental radiology','Veterinary radiology','Security screening','Research and education','Calibration services','Radioactive waste management']);
select seed_lookup('practice_categories', array['Medical','Industrial','Research and education','Security','Services']);
select seed_lookup('regions', array['North','Central','South','East','West']);
select seed_lookup('districts', array['Doha','Al Rayyan','Al Wakrah','Al Khor','Al Shamal','Umm Salal','Al Daayen','Al Shahaniya']);
select seed_lookup('authorities_and_organizations', array['Ministry of Interior','General Authority of Customs','Ministry of Justice','Ministry of Commerce and Industry','Ministry of Public Health','Civil Defence']);
select seed_lookup('partner_agencies', array['National Dose Registry','Hamad Medical Corporation','Qatar University']);
select seed_lookup('vehicle_types', array['Van','Pick-up truck','Truck','Trailer']);
select seed_lookup('vehicle_models', array['Toyota Hiace','Nissan Urvan','Ford Transit','Mitsubishi Canter']);
select seed_lookup('vehicle_statuses', array['Active','Out of service','Sold','Scrapped']);
select seed_lookup('officers_and_experts', array['Senior inspector','Inspector','Licensing officer','Radiation protection expert','Medical physics expert']);
select seed_lookup('action_types', array['Warning','Notice of violation','Directive','Fine','Suspension order','Revocation','Facility closure']);
select seed_lookup('inspection_categories', array['Announced','Unannounced','Joint inspection']);
select seed_lookup('inspection_scope', array['Full','Partial','Transport','Security','Waste']);
select seed_lookup('inspection_types', array['Routine','Pre-licensing','Reactive','Follow-up']);
select seed_lookup('non_compliance_major_categories', array['Safety','Security','Administrative','Transport']);
select seed_lookup('non_compliance_categories', array['Dosimetry','Signage','Storage','Records','Training','Emergency preparedness','Shielding']);
select seed_lookup('non_compliances', array['Expired dosimeter','Missing warning signs','Source store not locked','Inventory not up to date','Untrained operator','No emergency plan','Survey meter not calibrated']);
select seed_lookup('transfer_types', array['Permanent','Temporary']);
select seed_lookup('transport_modes', array['Road','Air','Sea']);
select seed_lookup('transporters', array['Gulf Isotope Logistics','Desert Safe Transport']);
select seed_lookup('deterministic_effects', array['Skin erythema','Radiation burn','Cataract','Acute radiation syndrome','Hair loss']);
select seed_lookup('dose_extremity_organs', array['Hands','Fingers','Feet','Eye lens','Skin']);
select seed_lookup('emergency_response_levels', array['Level 1 - facility','Level 2 - local','Level 3 - national']);
select seed_lookup('associated_equipment_types', array['Exposure device (gamma camera)','Gauge housing','Logging tool','Teletherapy head','Brachytherapy afterloader','Source container']);
select seed_lookup('contaminated_material_types', array['Scrap metal','Soil','Liquid waste','Protective clothing']);
select seed_lookup('dosimeter_types', array['TLD','OSL','Electronic personal dosimeter','Ring dosimeter','Film badge']);
select seed_lookup('package_categories', array['I-WHITE','II-YELLOW','III-YELLOW']);
select seed_lookup('package_types', array['Excepted','Industrial (IP-1/2/3)','Type A','Type B(U)','Type B(M)','Type C']);
select seed_lookup('physical_barriers', array['Locked room','Locked container','Fence','Intrusion alarm','CCTV']);
select seed_lookup('physical_forms', array['Solid','Liquid','Gas','Powder','Special form']);
select seed_lookup('containment_areas', array['Controlled area','Supervised area','Hot lab','Waste store']);
select seed_lookup('radiation_generator_types', array['Diagnostic X-ray','CT scanner','Dental X-ray','Industrial X-ray','Linear accelerator','Cargo scanner','Baggage X-ray']);
select seed_lookup('radmeter_types', array['Survey meter','Contamination monitor','Dose rate meter','Personal alarm dosimeter','Portal monitor']);
select seed_lookup('security_groups', array['Security level A','Security level B','Security level C']);
select seed_lookup('wave_forms', array['Constant potential','Single phase','Three phase','High frequency']);
select seed_lookup('manufacturers', array['Isotope Products Ltd','QSA Global','Varian','Siemens Healthineers','Thermo Fisher','Mirion','Berthold','Rapiscan']);
select seed_lookup('associated_equipment_models', array['880 Delta','660 Sentinel','LB 440']);
select seed_lookup('radiation_generator_models', array['TrueBeam','Somatom go.Up','ICX 250']);
select seed_lookup('radmeter_models', array['RDS-31','FH 40 G','Inspector Alert']);
select seed_lookup('sealed_source_models', array['A424-9','X.75','CDC.700']);
select seed_lookup('regulatory_reference_types', array['Law','Decree','Regulation','Guide','Code of practice','Form']);
select seed_lookup('regulatory_reference_statuses', array['In force','Draft','Superseded','Repealed']);
drop function seed_lookup(text, text[]);
