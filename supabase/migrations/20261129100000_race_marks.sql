-- Corpus Christi Bay race marks, so a course can be written as its marks in
-- order ("GAP 5 GAP") and its distance worked out from their positions.
-- Positions are from the CCYC "Corpus Christi Bay Race Course Marks" chart
-- (GPS data by Karl Stein and Owen Hopkins, 2006; SABCO well points
-- recalculated 8-18-09; chart rev. 2/1/2010).
--
-- This file only adds things.

create table public.race_marks (
  id           uuid primary key default gen_random_uuid(),
  code         text not null,                 -- what the sailing instructions call it: "GAP", "THead", "5", "NAS Pier"
  description  text,
  lat          numeric not null check (lat between -90 and 90),     -- decimal degrees, north positive
  lon          numeric not null check (lon between -180 and 180),   -- decimal degrees, east positive (so west is negative)
  sort_order   int not null default 0,
  hidden_at    timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index race_marks_code_key on public.race_marks (upper(code)) where hidden_at is null;
create trigger race_marks_touch before update on public.race_marks for each row execute function public.touch_updated_at();

-- A course can list its marks in order; when distance_from_marks is on, its
-- distance is the sum of the legs (worked out by the app when it is saved).
alter table public.courses add column mark_codes text[];
alter table public.courses add column distance_from_marks boolean not null default false;

alter table public.race_marks enable row level security;
revoke all on public.race_marks from anon, authenticated;
grant select on public.race_marks to anon, authenticated;
grant insert, update on public.race_marks to authenticated;
create policy "marks read" on public.race_marks for select to anon, authenticated using (hidden_at is null or public.is_race_officer());
create policy "marks add" on public.race_marks for insert to authenticated with check (public.is_race_officer());
create policy "marks edit" on public.race_marks for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

-- Degrees and decimal minutes from the chart, converted: 27° 47.5560' N = 27 + 47.5560/60.
insert into public.race_marks (code, description, lat, lon, sort_order) values
  ('THead',    'Race committee starting line mark on T-head; line extends to painted breakwater rock', 27 + 47.5560/60, -(97 + 23.2980/60), 1),
  ('GAP',      'Approx. mid point of red and green day marks (Fl G 2.5s "1" and Fl R 2.5s "2")',       27 + 48.0066/60, -(97 + 23.1783/60), 2),
  ('1',        'Red day mark, Fl R 4s 17ft 4M',                                                          27 + 47.4120/60, -(97 + 22.6980/60), 3),
  ('2',        'Midway between 2 lighted well heads (Fl 1s) 61-1 and 71-1',                             27 + 47.4060/60, -(97 + 21.8680/60), 4),
  ('3',        'Red/white diamond day mark, Fl R 2.5s 17ft 3M "2"',                                     27 + 45.9360/60, -(97 + 21.1800/60), 5),
  ('4',        'Lighted well head (Fl 1s), SABCO #1 St Tr 54',                                          27 + 47.4000/60, -(97 + 19.0020/60), 6),
  ('5',        'Separator platform for Petrohunt 72-1',                                                  27 + 46.7400/60, -(97 + 20.0160/60), 7),
  ('6',        'Lighted well head (Fl 1s), SABCO 53 #7',                                                27 + 46.1580/60, -(97 + 19.0560/60), 8),
  ('7',        'Cut "A" west high range (inbound), Iso G 6s 65ft (light not visible all around)',       27 + 48.3000/60, -(97 + 16.0980/60), 9),
  ('55',       'Lighted well head (Fl 1s), SABCO ST 55 #8',                                             27 + 46.1460/60, -(97 + 20.0754/60), 10),
  ('52',       'Lighted well head (Fl 1s), SABCO ST 52 #7',                                             27 + 45.5220/60, -(97 + 18.4038/60), 11),
  ('10',       'High range, bridge (outbound), Iso G 6s 42ft (light not visible all around)',           27 + 48.4380/60, -(97 + 21.8760/60), 12),
  ('71',       'Lighted well head (Fl 1s), SABCO ST 71 #1',                                             27 + 46.1220/60, -(97 + 20.9430/60), 13),
  ('NAS Pier', 'End of fishing pier, 9 feet depth',                                                     27 + 42.0660/60, -(97 + 15.1620/60), 14),
  ('12',       'White octagon day mark (lighted), "C" Mo(A)',                                           27 + 43.0980/60, -(97 + 13.1220/60), 15),
  ('19',       'Lighted red well head (Fl 1s), no name',                                                27 + 47.4300/60, -(97 + 20.4480/60), 16),
  ('20',       'Lighted well head (Fl 1s), SABCO ST 53 #6',                                             27 + 46.4460/60, -(97 + 18.4680/60), 17),
  ('43',       'CC ship channel green day mark, Q G 17ft 3M "43" (safe channel entry point)',           27 + 48.5850/60, -(97 + 14.1916/60), 18);

update public.courses set description = 'Distance worked out from the May 2025 pursuit start sheet. Add its marks in order to use the chart distance instead.'
 where name in ('A', 'B', 'E', 'F') and description like 'From the May 2025 pursuit start sheet%';
