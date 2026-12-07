-- =====================================================================
--  FITBOOK update (Dec 2026): attendance, class schedule, member profiles.
--  Paste into Supabase > SQL Editor > New query > Run. Safe to run again.
--  (The same rules are also in fitbook_schema.sql for new installs.)
-- =====================================================================
insert into public.app_collection_rules (name, read_min, write_min, own_only) values
  ('gtg_class_catalog',         'guest',  'admin',  false),  -- class list from Class Management
  ('gtg_class_schedule_v1',     'guest',  'admin',  false),  -- timetable / "On-going Class" card
  ('gtg_attendance_channel_v1', 'member', 'member', false),  -- shared check-in / out log (members only see their own rows on the page)
  ('gtg_synced_enrollments',    'admin',  'admin',  false),  -- admin bookkeeping (memberdata.js)
  ('gtg_audit_logs',            'admin',  'member', false),  -- audit log on the admin dashboard
  ('gtg_attendance_qr',         'member', 'member', true)    -- each member's QR code; members see only their own, staff check them when scanning
on conflict (name) do update
  set read_min = excluded.read_min, write_min = excluded.write_min, own_only = excluded.own_only;

-- gtg_attendance_v2 (member's own attendance log) is saved per person by gtg-db.js ("<name>@<user id>"),
-- so it needs no rule here.

-- Check: select * from public.app_collection_rules order by name;
