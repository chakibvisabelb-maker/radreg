-- Dose records state which dosimeter technology produced the reading and which approved dosimetry service read it.
alter table dose_records add column dosimeter_type text;
alter table dose_records add column above_investigation boolean not null default false;

-- Approved dosimetry services (labs) the regulator recognises; dose records pick from this list.
insert into lookups (list, code, name, sort) values
  ('dosimetry_services', 'national_dosimetry_laboratory', 'National Dosimetry Laboratory', 10),
  ('dosimetry_services', 'hospital_dosimetry_service', 'Hospital dosimetry service', 20),
  ('dosimetry_services', 'accredited_commercial_dosimetry_service', 'Accredited commercial dosimetry service', 30)
on conflict do nothing;

-- Flag existing records against the period-adjusted investigation level (6 mSv a year, pro-rated).
update dose_records
   set above_investigation = effective_msv > 6.0 * least(greatest(period_end - period_start + 1, 1), 366) / 365.0;
