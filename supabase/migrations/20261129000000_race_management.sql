-- Race management for Bay Yacht Club: regattas, entries, races, finishes,
-- results, protests, volunteers and pursuit start times. It is built on the
-- same boat and rating records as the PHRF side, so a boat's current rating
-- comes with its entry and nobody retypes ratings into scoring.
--
-- This file only adds things; nothing that exists is removed or changed
-- except one new column on the activity log and one new role.
--
-- Plain-English overview
--   courses          the club's course library (distance in nautical miles,
--                    marks, chart link) and the pursuit settings per course
--   series           a season series that combines several events
--   events           a regatta or race night: dates, venue, rules, scoring
--   event_classes    classes / fleets within an event (spinnaker, cruising...)
--   event_entries    boats entered in an event, with their rating at entry
--   entry_details    private entry details: crew, emergency contact, waiver
--   event_notices    the online notice board: NOR, SI, amendments, notices
--   races            each race of an event: course, distance, start type
--   race_starts      start time per class for a race
--   race_finishes    finish time or scoring code per boat per race
--   protests         protests and redress requests, hearings and decisions
--   event_volunteers race committee jobs and who signed up, with hours
--
-- Who can do what
--   Anyone (no sign-in): see events that are not drafts, their classes,
--     notices, entry lists and races; results once they are posted; the
--     course library and pursuit start times.
--   Signed-in boat owners: enter their boats, keep their own entry details,
--     withdraw their own entry, file a protest, sign up to volunteer.
--   Race officers (new role) and admins: everything else on this page.

-- ---------------------------------------------------------------------------
-- A new role: race officer (runs events; not part of the rating committee)
-- ---------------------------------------------------------------------------
alter type public.user_role add value if not exists 'race_officer';

-- Written with role::text so this file can run in one go (a new role name
-- can't be used as a value in the same transaction that adds it).
create function public.is_race_officer() returns boolean
  language sql stable security definer set search_path = public
  as $$ select coalesce((select role::text from public.profiles where id = auth.uid()) in ('race_officer', 'admin'), false) $$;

-- The activity log also records race changes (score changes, entries...).
alter table public.activity add column event_id uuid;
create index activity_event_idx on public.activity (event_id);

create function public.log_race_activity(p_action text, p_event uuid, p_boat uuid, p_details jsonb default '{}'::jsonb)
  returns void language sql security definer set search_path = public
  as $$ insert into public.activity (action, event_id, boat_id, details) values (p_action, p_event, p_boat, coalesce(p_details, '{}'::jsonb)) $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.courses (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,            -- "A", "Windward-leeward 2"...
  description        text,
  marks              text,                     -- the marks in order, as text
  distance_nm        numeric check (distance_nm is null or distance_nm > 0),
  chart_url          text,
  -- Pursuit starts on this course: a boat rated pursuit_ref_rating starts at
  -- pursuit_ref_time; every second per mile slower starts distance_nm seconds
  -- earlier, every second per mile faster starts that much later.
  pursuit_ref_rating int not null default 225,
  pursuit_ref_time   time not null default '18:00:00',
  sort_order         int not null default 0,
  hidden_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table public.series (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  season        int,
  description   text,
  -- discards: "4,8" means one discard once 4 races are sailed, two at 8
  discard_rule  text not null default '' check (discard_rule ~ '^(\s*\d+\s*(,\s*\d+\s*)*)?$'),
  hidden_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.events (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (length(trim(name)) > 0),
  series_id            uuid references public.series (id) on delete set null,
  starts_on            date not null,
  ends_on              date,
  venue                text,
  host_club            text default 'Bay Yacht Club',
  organizing_authority text,
  race_officers        text,                   -- PRO and others, as text
  contacts             text,
  description          text,
  entry_fee            text,                   -- e.g. "$40, $50 after Friday; members $30"
  entry_closes_on      date,
  status               text not null default 'draft'
                       check (status in ('draft', 'open', 'closed', 'completed', 'cancelled')),
  -- how corrected times are worked out: time on distance, time on time,
  -- or no handicap (one-design, finish order)
  scoring_method       text not null default 'tod' check (scoring_method in ('tod', 'tot', 'none')),
  tot_a                numeric not null default 650,   -- time on time: corrected = elapsed x A / (B + rating)
  tot_b                numeric not null default 550,
  discard_rule         text not null default '' check (discard_rule ~ '^(\s*\d+\s*(,\s*\d+\s*)*)?$'),
  require_rating       boolean not null default true,  -- flag entries without a current PHRF rating
  protest_minutes      int not null default 60 check (protest_minutes >= 0),
  results_status       text not null default 'hidden' check (results_status in ('hidden', 'provisional', 'final')),
  results_posted_at    timestamptz,
  created_by           uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index events_starts_idx on public.events (starts_on);

create table public.event_classes (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references public.events (id) on delete cascade,
  name           text not null,
  configuration  text not null default 'Spinnaker',  -- which rating to use for entries
  min_rating     int,
  max_rating     int,
  start_order    int not null default 0,
  notes          text,
  hidden_at      timestamptz,
  created_at     timestamptz not null default now()
);
create index event_classes_event_idx on public.event_classes (event_id);

create table public.event_entries (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references public.events (id) on delete cascade,
  class_id       uuid references public.event_classes (id) on delete set null,
  boat_id        uuid references public.boats (id) on delete set null,
  sail_number    text,
  boat_name      text,
  design         text,
  skipper_name   text not null,
  club           text,
  rating         int,                -- seconds per mile, taken from the boat's current rating
  rating_id      uuid references public.ratings (id) on delete set null,
  rating_note    text,               -- "No current PHRF rating", "Rating set by race officer"...
  status         text not null default 'entered' check (status in ('entered', 'withdrawn')),
  paid           boolean not null default false,
  checked_in_at  timestamptz,
  entered_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index event_entries_event_idx on public.event_entries (event_id);
create unique index event_entries_boat_once on public.event_entries (event_id, boat_id)
  where boat_id is not null and status = 'entered';

-- Kept apart from the entry so the entry list can be public while phone
-- numbers, crew and emergency contacts stay private.
create table public.entry_details (
  entry_id           uuid primary key references public.event_entries (id) on delete cascade,
  email              text,
  phone              text,
  crew               text,          -- one per line
  emergency_contact  text,
  emergency_phone    text,
  waiver_accepted_at timestamptz,
  notes              text,
  updated_at         timestamptz not null default now()
);

create table public.event_notices (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  kind        text not null default 'notice'
              check (kind in ('nor', 'si', 'amendment', 'notice', 'weather', 'briefing', 'results', 'other')),
  title       text not null check (length(trim(title)) > 0),
  body        text,
  url         text,                 -- e.g. the NOR as a PDF in Google Drive
  posted_at   timestamptz not null default now(),
  posted_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  hidden_at   timestamptz
);
create index event_notices_event_idx on public.event_notices (event_id);

create table public.races (
  id                 uuid primary key default gen_random_uuid(),
  event_id           uuid not null references public.events (id) on delete cascade,
  number             int not null check (number > 0),
  sailed_on          date,
  course_id          uuid references public.courses (id) on delete set null,
  course_name        text,           -- as sailed, if not from the library or changed
  distance_nm        numeric check (distance_nm is null or distance_nm > 0),
  start_type         text not null default 'class' check (start_type in ('class', 'pursuit')),
  pursuit_ref_rating int,
  pursuit_ref_time   time,
  status             text not null default 'scheduled' check (status in ('scheduled', 'sailed', 'abandoned')),
  notes              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (event_id, number)
);

create table public.race_starts (
  race_id     uuid not null references public.races (id) on delete cascade,
  class_id    uuid not null references public.event_classes (id) on delete cascade,
  start_time  time not null,
  primary key (race_id, class_id)
);

create table public.race_finishes (
  id              uuid primary key default gen_random_uuid(),
  race_id         uuid not null references public.races (id) on delete cascade,
  entry_id        uuid not null references public.event_entries (id) on delete cascade,
  finish_time     time,
  code            text check (code in ('DNC', 'DNS', 'OCS', 'DNF', 'RET', 'DSQ', 'DNE', 'UFD', 'BFD', 'NSC', 'RDG', 'SCP', 'ZFP', 'DPI')),
  points_override numeric,          -- points given for RDG (redress) or added for DPI
  penalty_pct     numeric,          -- for SCP / ZFP, percent of the DNF score
  protest_id      uuid,             -- the hearing that led to this score, if any
  note            text,
  recorded_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (race_id, entry_id)
);

create table public.protests (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events (id) on delete cascade,
  race_id          uuid references public.races (id) on delete set null,
  kind             text not null default 'protest' check (kind in ('protest', 'redress', 'reopening', 'rule69')),
  protestor_entry  uuid references public.event_entries (id) on delete set null,
  protestor_name   text,
  protestees       text,             -- boats protested, as text
  incident         text not null check (length(trim(incident)) > 0),
  rules            text,
  witnesses        text,
  filed_at         timestamptz not null default now(),
  filed_late       boolean not null default false,
  filed_by         uuid references public.profiles (id) on delete set null default auth.uid(),
  status           text not null default 'filed' check (status in ('filed', 'scheduled', 'heard', 'withdrawn')),
  hearing_at       timestamptz,
  hearing_place    text,
  decision         text,
  decided_at       timestamptz,
  private          boolean not null default false,  -- rule 69 and misconduct matters
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index protests_event_idx on public.protests (event_id);
alter table public.race_finishes add constraint race_finishes_protest_fk
  foreign key (protest_id) references public.protests (id) on delete set null;

create table public.event_volunteers (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references public.events (id) on delete cascade,
  job             text not null check (length(trim(job)) > 0),  -- PRO, signal boat, mark boat, scorer, safety...
  profile_id      uuid references public.profiles (id) on delete set null,
  volunteer_name  text,             -- blank = open slot
  hours           numeric check (hours is null or hours >= 0),
  notes           text,
  hidden_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index event_volunteers_event_idx on public.event_volunteers (event_id);

create trigger courses_touch before update on public.courses for each row execute function public.touch_updated_at();
create trigger series_touch before update on public.series for each row execute function public.touch_updated_at();
create trigger events_touch before update on public.events for each row execute function public.touch_updated_at();
create trigger event_entries_touch before update on public.event_entries for each row execute function public.touch_updated_at();
create trigger entry_details_touch before update on public.entry_details for each row execute function public.touch_updated_at();
create trigger races_touch before update on public.races for each row execute function public.touch_updated_at();
create trigger race_finishes_touch before update on public.race_finishes for each row execute function public.touch_updated_at();
create trigger protests_touch before update on public.protests for each row execute function public.touch_updated_at();
create trigger event_volunteers_touch before update on public.event_volunteers for each row execute function public.touch_updated_at();

-- The club's courses, as read from the May 2025 pursuit start sheet (courses
-- A, B, E and F). Distances were worked out from the sheet's start times, so
-- check them against the course chart and correct them on the Courses page.
insert into public.courses (name, distance_nm, pursuit_ref_rating, pursuit_ref_time, sort_order, description) values
  ('A', 6.36, 225, '18:00:00', 1, 'From the May 2025 pursuit start sheet. Check the distance and marks.'),
  ('B', 4.13, 225, '18:00:00', 2, 'From the May 2025 pursuit start sheet. Check the distance and marks.'),
  ('E', 7.05, 225, '18:03:11', 5, 'From the May 2025 pursuit start sheet. Check the distance and marks.'),
  ('F', 6.17, 225, '18:02:42', 6, 'From the May 2025 pursuit start sheet. Check the distance and marks.');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function public.event_visible(e uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select public.is_race_officer() or exists (select 1 from public.events where id = e and status <> 'draft') $$;

create function public.event_results_visible(e uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select public.is_race_officer() or exists (
          select 1 from public.events where id = e and status <> 'draft' and results_status <> 'hidden') $$;

create function public.owns_entry(p_entry uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from public.event_entries en
                        where en.id = p_entry and (en.entered_by = auth.uid()
                              or (en.boat_id is not null and public.owns_boat(en.boat_id)))) $$;

-- The rating an entry should carry: the boat's current rating in the class's
-- configuration, else its Spinnaker rating, else any current rating.
create function public.entry_rating(p_boat uuid, p_configuration text)
  returns table (rating_id uuid, rating int, configuration text, expires_on date)
  language sql stable security definer set search_path = public as $$
    select r.id, r.rating, r.configuration, r.expires_on
      from public.ratings r
     where r.boat_id = p_boat and r.withdrawn_at is null
     order by (lower(r.configuration) = lower(coalesce(p_configuration, 'Spinnaker'))) desc,
              (r.configuration = 'Spinnaker') desc, r.effective_on desc
     limit 1
  $$;

-- Takes (or refreshes) the rating for an entry and notes any problem.
create function public.apply_entry_rating(p_entry uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare en public.event_entries; ev public.events; cls text; r record;
begin
  select * into en from public.event_entries where id = p_entry;
  select * into ev from public.events where id = en.event_id;
  select configuration into cls from public.event_classes where id = en.class_id;
  if en.boat_id is null then
    update public.event_entries set rating_id = null,
           rating_note = case when rating is null then 'No PHRF rating on record' else rating_note end
     where id = p_entry;
    return;
  end if;
  select * into r from public.entry_rating(en.boat_id, cls);
  if r.rating_id is null then
    update public.event_entries set rating = null, rating_id = null, rating_note = 'No current PHRF rating' where id = p_entry;
  else
    update public.event_entries
       set rating = r.rating, rating_id = r.rating_id,
           rating_note = case
             when r.expires_on is not null and r.expires_on < ev.starts_on then 'Rating expires ' || to_char(r.expires_on, 'Mon DD, YYYY')
             when cls is not null and lower(r.configuration) <> lower(cls) then 'Using ' || r.configuration || ' rating'
             else null end
     where id = p_entry;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------

-- Enter a boat. Owners pick one of their boats (or type one in if it is not
-- on record yet); race officers can enter any boat, even after entries close.
-- p: event_id, class_id, boat_id, sail_number, boat_name, design,
--    skipper_name, club, email, phone, crew, emergency_contact,
--    emergency_phone, waiver (true/false), notes
create function public.enter_event(p jsonb) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  ev public.events;
  v_boat uuid := nullif(p ->> 'boat_id', '')::uuid;
  v_class uuid := nullif(p ->> 'class_id', '')::uuid;
  b public.boats;
  v_entry uuid;
  ro boolean := public.is_race_officer();
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  select * into ev from public.events where id = nullif(p ->> 'event_id', '')::uuid;
  if not found or (ev.status = 'draft' and not ro) then raise exception 'Event not found'; end if;
  if not ro then
    if ev.status <> 'open' then raise exception 'Entries are not open for this event'; end if;
    if ev.entry_closes_on is not null and current_date > ev.entry_closes_on then
      raise exception 'Entries closed on %', to_char(ev.entry_closes_on, 'Mon DD');
    end if;
    if coalesce((p ->> 'waiver')::boolean, false) is not true then
      raise exception 'Please accept the waiver to enter';
    end if;
    if v_boat is not null and not public.owns_boat(v_boat) then
      raise exception 'You can only enter boats you own or charter. Ask the race committee to enter it for you.';
    end if;
  end if;
  if coalesce(trim(p ->> 'skipper_name'), '') = '' then raise exception 'The skipper''s name is required'; end if;
  -- with only one class there is nothing to choose
  if v_class is null and (select count(*) from public.event_classes where event_id = ev.id and hidden_at is null) = 1 then
    select id into v_class from public.event_classes where event_id = ev.id and hidden_at is null;
  end if;
  if v_class is not null and not exists (select 1 from public.event_classes where id = v_class and event_id = ev.id) then
    raise exception 'That class is not part of this event';
  end if;
  if v_boat is not null then
    select * into b from public.boats where id = v_boat;
    if exists (select 1 from public.event_entries where event_id = ev.id and boat_id = v_boat and status = 'entered') then
      raise exception 'This boat is already entered';
    end if;
  elsif coalesce(trim(p ->> 'sail_number'), '') = '' and coalesce(trim(p ->> 'boat_name'), '') = '' then
    raise exception 'Choose a boat, or type its sail number or name';
  end if;

  insert into public.event_entries (event_id, class_id, boat_id, sail_number, boat_name, design, skipper_name, club)
  values (ev.id, v_class, v_boat,
          coalesce(b.sail_number, nullif(trim(p ->> 'sail_number'), '')),
          coalesce(b.name, nullif(trim(p ->> 'boat_name'), '')),
          coalesce(nullif(trim(concat_ws(' ', b.make, b.model)), ''), nullif(trim(p ->> 'design'), '')),
          trim(p ->> 'skipper_name'), nullif(trim(p ->> 'club'), ''))
  returning id into v_entry;

  insert into public.entry_details (entry_id, email, phone, crew, emergency_contact, emergency_phone, waiver_accepted_at, notes)
  values (v_entry, nullif(trim(p ->> 'email'), ''), nullif(trim(p ->> 'phone'), ''), nullif(trim(p ->> 'crew'), ''),
          nullif(trim(p ->> 'emergency_contact'), ''), nullif(trim(p ->> 'emergency_phone'), ''),
          case when coalesce((p ->> 'waiver')::boolean, false) then now() end, nullif(trim(p ->> 'notes'), ''));

  perform public.apply_entry_rating(v_entry);
  perform public.log_race_activity('entered', ev.id, v_boat, jsonb_build_object('entry', v_entry, 'by_race_officer', ro));
  return v_entry;
end $$;

-- An entrant withdraws (or a race officer withdraws / reinstates) an entry.
create function public.set_entry_status(p_entry uuid, p_status text) returns void
  language plpgsql security definer set search_path = public as $$
declare en public.event_entries;
begin
  if p_status not in ('entered', 'withdrawn') then raise exception 'Unknown entry status'; end if;
  select * into en from public.event_entries where id = p_entry for update;
  if not found then raise exception 'Entry not found'; end if;
  if not public.is_race_officer() and not (public.owns_entry(p_entry) and p_status = 'withdrawn') then
    raise exception 'Only the race committee can do this';
  end if;
  update public.event_entries set status = p_status where id = p_entry;
  perform public.log_race_activity('entry_' || p_status, en.event_id, en.boat_id, jsonb_build_object('entry', p_entry));
end $$;

-- Take every entry's rating again (after ratings change before an event).
create function public.refresh_entry_ratings(p_event uuid) returns int
  language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.is_race_officer() then raise exception 'Only the race committee can do this'; end if;
  for r in select id from public.event_entries where event_id = p_event and status = 'entered'
            and (rating_note is distinct from 'Rating set by race officer') loop
    perform public.apply_entry_rating(r.id);
    n := n + 1;
  end loop;
  perform public.log_race_activity('ratings_refreshed', p_event, null, jsonb_build_object('entries', n));
  return n;
end $$;

-- Sign up for (or drop) an open race committee job.
create function public.volunteer_signup(p_slot uuid, p_join boolean default true) returns void
  language plpgsql security definer set search_path = public as $$
declare v public.event_volunteers; me public.profiles;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select * into v from public.event_volunteers where id = p_slot and hidden_at is null for update;
  if not found then raise exception 'That job is not available'; end if;
  select * into me from public.profiles where id = auth.uid();
  if p_join then
    if v.profile_id is not null or coalesce(v.volunteer_name, '') <> '' then raise exception 'Someone already has that job'; end if;
    update public.event_volunteers
       set profile_id = me.id, volunteer_name = coalesce(nullif(me.full_name, ''), split_part(me.email, '@', 1))
     where id = p_slot;
  else
    if v.profile_id is distinct from me.id then raise exception 'That is not your job'; end if;
    update public.event_volunteers set profile_id = null, volunteer_name = null where id = p_slot;
  end if;
  perform public.log_race_activity(case when p_join then 'volunteered' else 'volunteer_dropped' end, v.event_id, null,
    jsonb_build_object('job', v.job));
end $$;

-- File a protest or redress request. Marked late when it comes in more than
-- the event's protest time after the race's last finish.
create function public.file_protest(p jsonb) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
  v_race uuid := nullif(p ->> 'race_id', '')::uuid;
  v_entry uuid := nullif(p ->> 'protestor_entry', '')::uuid;
  v_last time;
  v_day date;
  v_late boolean := false;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select * into ev from public.events where id = nullif(p ->> 'event_id', '')::uuid and status <> 'draft';
  if not found then raise exception 'Event not found'; end if;
  if coalesce(trim(p ->> 'incident'), '') = '' then raise exception 'Describe what happened'; end if;
  if v_entry is not null and not public.is_race_officer() and not public.owns_entry(v_entry) then
    raise exception 'You can only protest on behalf of your own boat';
  end if;
  if v_race is not null then
    select max(f.finish_time), coalesce(r.sailed_on, ev.starts_on) into v_last, v_day
      from public.races r left join public.race_finishes f on f.race_id = r.id
     where r.id = v_race and r.event_id = ev.id group by r.sailed_on;
    if v_day is null then raise exception 'That race is not part of this event'; end if;
    if v_last is not null then
      v_late := now() > ((v_day + v_last) at time zone 'America/Chicago') + make_interval(mins => ev.protest_minutes);
    end if;
  end if;
  insert into public.protests (event_id, race_id, kind, protestor_entry, protestor_name, protestees, incident, rules, witnesses, filed_late)
  values (ev.id, v_race, coalesce(nullif(p ->> 'kind', ''), 'protest'), v_entry, nullif(trim(p ->> 'protestor_name'), ''),
          nullif(trim(p ->> 'protestees'), ''), trim(p ->> 'incident'), nullif(trim(p ->> 'rules'), ''),
          nullif(trim(p ->> 'witnesses'), ''), v_late)
  returning id into v_id;
  perform public.log_race_activity('protest_filed', ev.id, null, jsonb_build_object('protest', v_id, 'late', v_late));
  return v_id;
end $$;

-- The public hearing schedule (private rule 69 matters left out).
create function public.public_hearings(p_event uuid)
  returns table (id uuid, race_number int, kind text, protestor text, protestees text, status text,
                 hearing_at timestamptz, hearing_place text, decision text, filed_at timestamptz)
  language sql stable security definer set search_path = public as $$
    select pr.id, r.number, pr.kind,
           coalesce(nullif(concat_ws(' ', en.sail_number, en.boat_name), ''), pr.protestor_name),
           pr.protestees, pr.status, pr.hearing_at, pr.hearing_place,
           case when pr.status = 'heard' then pr.decision end, pr.filed_at
      from public.protests pr
      join public.events ev on ev.id = pr.event_id and ev.status <> 'draft'
      left join public.races r on r.id = pr.race_id
      left join public.event_entries en on en.id = pr.protestor_entry
     where pr.event_id = p_event and not pr.private and pr.status <> 'withdrawn'
     order by pr.filed_at
  $$;

-- Every score change is written to the record (who, when, before and after).
create function public.log_finish() returns trigger
  language plpgsql security definer set search_path = public as $$
declare v_event uuid; v_boat uuid;
begin
  select r.event_id into v_event from public.races r where r.id = new.race_id;
  select boat_id into v_boat from public.event_entries where id = new.entry_id;
  perform public.log_race_activity(
    case when tg_op = 'INSERT' then 'finish_recorded' else 'finish_changed' end, v_event, v_boat,
    jsonb_build_object('race', new.race_id, 'entry', new.entry_id,
      'before', case when tg_op = 'UPDATE' then jsonb_build_object('time', old.finish_time, 'code', old.code, 'points', old.points_override) end,
      'after', jsonb_build_object('time', new.finish_time, 'code', new.code, 'points', new.points_override),
      'note', new.note, 'protest', new.protest_id));
  return new;
end $$;
create trigger race_finishes_log after insert or update on public.race_finishes
  for each row execute function public.log_finish();

-- Posting results is logged too, with the time.
create function public.set_results_status(p_event uuid, p_status text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not public.is_race_officer() then raise exception 'Only the race committee can do this'; end if;
  if p_status not in ('hidden', 'provisional', 'final') then raise exception 'Unknown results status'; end if;
  update public.events set results_status = p_status,
         results_posted_at = case when p_status = 'hidden' then results_posted_at else now() end
   where id = p_event;
  perform public.log_race_activity('results_' || p_status, p_event, null, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------
alter table public.courses          enable row level security;
alter table public.series           enable row level security;
alter table public.events           enable row level security;
alter table public.event_classes    enable row level security;
alter table public.event_entries    enable row level security;
alter table public.entry_details    enable row level security;
alter table public.event_notices    enable row level security;
alter table public.races            enable row level security;
alter table public.race_starts      enable row level security;
alter table public.race_finishes    enable row level security;
alter table public.protests         enable row level security;
alter table public.event_volunteers enable row level security;

-- Start from nothing, then allow exactly what is needed. No one may delete:
-- things are hidden, withdrawn or cleared instead.
revoke all on public.courses, public.series, public.events, public.event_classes, public.event_entries,
  public.entry_details, public.event_notices, public.races, public.race_starts, public.race_finishes,
  public.protests, public.event_volunteers from anon, authenticated;
grant select on public.courses, public.series, public.events, public.event_classes, public.event_entries,
  public.event_notices, public.races, public.race_starts, public.race_finishes, public.event_volunteers
  to anon, authenticated;
grant insert, update on public.courses, public.series, public.events, public.event_classes,
  public.event_notices, public.races, public.race_finishes, public.event_volunteers to authenticated;
grant insert, update, delete on public.race_starts to authenticated;  -- a start time is a setting, not a record
grant update (class_id, sail_number, boat_name, design, skipper_name, club, rating, rating_note, paid, checked_in_at)
  on public.event_entries to authenticated;
grant select, update on public.entry_details to authenticated;
grant select, update on public.protests to authenticated;

create policy "courses read" on public.courses for select to anon, authenticated using (hidden_at is null or public.is_race_officer());
create policy "courses add" on public.courses for insert to authenticated with check (public.is_race_officer());
create policy "courses edit" on public.courses for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

create policy "series read" on public.series for select to anon, authenticated using (hidden_at is null or public.is_race_officer());
create policy "series add" on public.series for insert to authenticated with check (public.is_race_officer());
create policy "series edit" on public.series for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

create policy "events read" on public.events for select to anon, authenticated using (status <> 'draft' or public.is_race_officer());
create policy "events add" on public.events for insert to authenticated with check (public.is_race_officer());
create policy "events edit" on public.events for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

create policy "classes read" on public.event_classes for select to anon, authenticated using (public.event_visible(event_id));
create policy "classes add" on public.event_classes for insert to authenticated with check (public.is_race_officer());
create policy "classes edit" on public.event_classes for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

-- Entries are created through enter_event and withdrawn through set_entry_status.
create policy "entries read" on public.event_entries for select to anon, authenticated using (public.event_visible(event_id));
create policy "entries edit" on public.event_entries for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

create policy "entry details read" on public.entry_details for select to authenticated
  using (public.is_race_officer() or public.owns_entry(entry_id));
create policy "entry details edit" on public.entry_details for update to authenticated
  using (public.is_race_officer() or public.owns_entry(entry_id))
  with check (public.is_race_officer() or public.owns_entry(entry_id));

create policy "notices read" on public.event_notices for select to anon, authenticated
  using ((hidden_at is null and public.event_visible(event_id)) or public.is_race_officer());
create policy "notices add" on public.event_notices for insert to authenticated with check (public.is_race_officer());
create policy "notices edit" on public.event_notices for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

create policy "races read" on public.races for select to anon, authenticated using (public.event_visible(event_id));
create policy "races add" on public.races for insert to authenticated with check (public.is_race_officer());
create policy "races edit" on public.races for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

create policy "starts read" on public.race_starts for select to anon, authenticated
  using (public.event_visible((select event_id from public.races where id = race_id)));
create policy "starts write" on public.race_starts for all to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

create policy "finishes read" on public.race_finishes for select to anon, authenticated
  using (public.event_results_visible((select event_id from public.races where id = race_id)));
create policy "finishes add" on public.race_finishes for insert to authenticated with check (public.is_race_officer());
create policy "finishes edit" on public.race_finishes for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

-- Protests are filed through file_protest; the full record is for the race
-- committee and whoever filed it. The public sees public_hearings().
create policy "protests read" on public.protests for select to authenticated
  using (public.is_race_officer() or filed_by = auth.uid());
create policy "protests edit" on public.protests for update to authenticated
  using (public.is_race_officer()) with check (public.is_race_officer());

create policy "volunteers read" on public.event_volunteers for select to anon, authenticated
  using ((hidden_at is null and public.event_visible(event_id)) or public.is_race_officer());
create policy "volunteers add" on public.event_volunteers for insert to authenticated with check (public.is_race_officer());
create policy "volunteers edit" on public.event_volunteers for update to authenticated using (public.is_race_officer()) with check (public.is_race_officer());

-- Race officers see the race side of the activity log.
create policy "activity read race" on public.activity for select to authenticated
  using (event_id is not null and public.is_race_officer());

-- Race officers can look up boats and their current ratings to enter them.
create policy "boats read race" on public.boats for select to authenticated using (public.is_race_officer());
create policy "ratings read race" on public.ratings for select to authenticated using (public.is_race_officer());

-- Functions
revoke execute on function public.is_race_officer() from public;
revoke execute on function public.log_race_activity(text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.event_visible(uuid) from public;
revoke execute on function public.event_results_visible(uuid) from public;
revoke execute on function public.owns_entry(uuid) from public, anon;
revoke execute on function public.entry_rating(uuid, text) from public, anon, authenticated;
revoke execute on function public.apply_entry_rating(uuid) from public, anon, authenticated;
revoke execute on function public.enter_event(jsonb) from public, anon;
revoke execute on function public.set_entry_status(uuid, text) from public, anon;
revoke execute on function public.refresh_entry_ratings(uuid) from public, anon;
revoke execute on function public.volunteer_signup(uuid, boolean) from public, anon;
revoke execute on function public.file_protest(jsonb) from public, anon;
revoke execute on function public.public_hearings(uuid) from public;
revoke execute on function public.log_finish() from public, anon, authenticated;
revoke execute on function public.set_results_status(uuid, text) from public, anon;
grant execute on function public.is_race_officer() to anon, authenticated;
grant execute on function public.event_visible(uuid) to anon, authenticated;
grant execute on function public.event_results_visible(uuid) to anon, authenticated;
grant execute on function public.owns_entry(uuid) to authenticated;
grant execute on function public.enter_event(jsonb) to authenticated;
grant execute on function public.set_entry_status(uuid, text) to authenticated;
grant execute on function public.refresh_entry_ratings(uuid) to authenticated;
grant execute on function public.volunteer_signup(uuid, boolean) to authenticated;
grant execute on function public.file_protest(jsonb) to authenticated;
grant execute on function public.public_hearings(uuid) to anon, authenticated;
grant execute on function public.set_results_status(uuid, text) to authenticated;
