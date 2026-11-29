-- Brings the app in line with the South Texas PHRF Fleet Handbook (Vol. 7, 2023):
--  * one rating per boat (Amendment II; Appendix I 2.v)
--  * provisional (P) ratings are a real flag; a final rating changes by at
--    most 6 sec/mile a year unless the chair records why (Art. V 10-11)
--  * certificates run to December 31 of the year issued (Enclosure B)
--  * an owner gets at least two weeks' notice of a review (Art. IV 7, V 9)
--  * multihulls are rated by TOMA, not STXPHRF (Art. V 7a)

-- ---------------------------------------------------------------------------
-- Provisional ratings
-- ---------------------------------------------------------------------------
alter table public.ratings add column provisional boolean not null default false;
alter table public.ratings add column made_final_at timestamptz;

-- Ratings already loaded with a "Provisional" note, or rated "195P" in the
-- imported application notes, are marked provisional.
update public.ratings set provisional = true where adjustments ~* '^provisional';
update public.ratings r set provisional = true
  from public.applications a
 where a.id = r.application_id and a.source = 'import'
   and coalesce(a.owner_notes, '') ~* ('(^|[^0-9])' || r.rating || '\s?P([^a-z]|$)');

-- ---------------------------------------------------------------------------
-- Two weeks' notice before a review
-- ---------------------------------------------------------------------------
update public.settings set review_days = 14 where review_days < 14;
alter table public.settings alter column review_days set default 14;
alter table public.settings add constraint review_days_two_weeks check (review_days >= 14);

create or replace function public.set_application_status(
  p_app uuid, p_status public.application_status, p_deadline date default null, p_note text default null)
  returns void language plpgsql security definer set search_path = public as $$
declare v_old public.applications;
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  if p_status = 'rated' then raise exception 'Use "Issue rating" to rate an application'; end if;
  select * into v_old from public.applications where id = p_app for update;
  if not found then raise exception 'Application not found'; end if;
  if v_old.status = 'rated' then raise exception 'Undo the issued rating first'; end if;
  if p_status in ('in_review', 'appealed') and p_deadline is not null and p_deadline < current_date + 14 then
    raise exception 'The owner must get at least two weeks'' notice of a review (handbook Art. IV 7), so the review can close on % at the earliest',
      to_char(current_date + 14, 'FMMonth FMDD, YYYY');
  end if;
  update public.applications
     set status = p_status,
         review_deadline = case when p_status in ('in_review', 'appealed')
                                then coalesce(p_deadline,
                                       case when v_old.status in ('in_review', 'appealed') then v_old.review_deadline end,
                                       current_date + greatest(14, (select review_days from public.settings where id = 1)))
                                else review_deadline end
   where id = p_app;
  perform public.log_activity('status_changed', p_app, v_old.boat_id,
    jsonb_build_object('from', v_old.status, 'to', p_status, 'note', p_note));
end $$;

-- ---------------------------------------------------------------------------
-- Issuing a rating: one per boat, provisional flag, ±6 rule, December 31
-- ---------------------------------------------------------------------------
-- The largest change from any final rating in effect during the past year.
create function public.final_change_over_year(p_boat uuid, p_rating int)
  returns table (worst int, compared_to int) language sql stable security definer set search_path = public as $$
    select abs(p_rating - r.rating), r.rating
      from public.ratings r
     where r.boat_id = p_boat and not r.provisional
       and (r.withdrawn_at is null
            or (r.withdrawn_at > now() - interval '1 year'
                and (r.superseded_by is not null or r.withdrawn_reason like 'Replaced by%')))
     order by abs(p_rating - r.rating) desc
     limit 1
  $$;

drop function public.finalize_application(uuid, int, text, text, text, date, date);
create function public.finalize_application(
  p_app uuid, p_rating int, p_provisional boolean default false, p_adjustments text default null,
  p_notes text default null, p_effective date default null, p_expires date default null,
  p_override_reason text default null)
  returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_app public.applications;
  v_new uuid;
  v_eff date := coalesce(p_effective, current_date);
  v_change record;
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  if p_rating is null then raise exception 'A rating is required'; end if;
  select * into v_app from public.applications where id = p_app for update;
  if not found then raise exception 'Application not found'; end if;
  if v_app.status = 'rated' then raise exception 'This application already has a rating'; end if;

  select * into v_change from public.final_change_over_year(v_app.boat_id, p_rating);
  if v_change.worst > 6 and coalesce(trim(p_override_reason), '') = '' then
    raise exception 'A final rating can change by at most 6 seconds a mile a year (handbook Art. V 11). This boat had a final rating of % in the past year. Give the reason (for example a reported configuration change) to go ahead.',
      v_change.compared_to;
  end if;

  insert into public.ratings (boat_id, application_id, rating, configuration, provisional, adjustments, effective_on, expires_on)
  values (v_app.boat_id, p_app, p_rating, 'Spinnaker', coalesce(p_provisional, false), p_adjustments, v_eff,
          coalesce(p_expires, make_date(extract(year from v_eff)::int, 12, 31)))
  returning id into v_new;

  -- one rating per boat: whatever was current is replaced (kept in history)
  update public.ratings
     set withdrawn_at = now(), withdrawn_reason = 'Replaced by ' || v_app.number, superseded_by = v_new
   where boat_id = v_app.boat_id and withdrawn_at is null and id <> v_new;

  update public.applications
     set status = 'rated', final_rating = p_rating, decided_at = now(),
         decision_notes = concat_ws(E'\n', nullif(p_notes, ''),
                                    case when v_change.worst > 6 then 'Change over 6 allowed: ' || trim(p_override_reason) end)
   where id = p_app;

  perform public.log_activity('rated', p_app, v_app.boat_id,
    jsonb_build_object('rating', p_rating, 'provisional', coalesce(p_provisional, false),
                       'override', case when v_change.worst > 6 then trim(p_override_reason) end));
  return v_new;
end $$;

-- The committee removes the P: the rating becomes final.
create function public.make_rating_final(p_rating uuid)
  returns void language plpgsql security definer set search_path = public as $$
declare r public.ratings;
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  select * into r from public.ratings where id = p_rating for update;
  if not found or r.withdrawn_at is not null then raise exception 'That rating is not current'; end if;
  if not r.provisional then raise exception 'That rating is already final'; end if;
  update public.ratings set provisional = false, made_final_at = now() where id = p_rating;
  perform public.log_activity('made_final', r.application_id, r.boat_id, jsonb_build_object('rating', r.rating));
end $$;

-- Undo for that, in case it was pressed by mistake.
create function public.make_rating_provisional(p_rating uuid)
  returns void language plpgsql security definer set search_path = public as $$
declare r public.ratings;
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  select * into r from public.ratings where id = p_rating for update;
  if not found or r.withdrawn_at is not null then raise exception 'That rating is not current'; end if;
  update public.ratings set provisional = true, made_final_at = null where id = p_rating;
  perform public.log_activity('made_provisional', r.application_id, r.boat_id, jsonb_build_object('rating', r.rating));
end $$;

-- ---------------------------------------------------------------------------
-- Public list: one line per boat, with the P. (configuration stays in the
-- output for the race pages; with one rating per boat it is always the same.)
-- ---------------------------------------------------------------------------
drop function public.public_ratings();
create function public.public_ratings()
  returns table (boat_id uuid, sail_number text, boat_name text, make text, model text, year int,
                 rating int, configuration text, effective_on date, expires_on date, provisional boolean)
  language sql stable security definer set search_path = public as $$
    select * from (
      select distinct on (b.id) b.id, b.sail_number, b.name, b.make, b.model, b.year,
             r.rating, r.configuration, r.effective_on, r.expires_on, r.provisional
        from public.ratings r join public.boats b on b.id = r.boat_id
       where r.withdrawn_at is null
       order by b.id, r.effective_on desc, r.created_at desc
    ) x order by x.sail_number nulls last, x.name
  $$;

-- ---------------------------------------------------------------------------
-- Imports: one rating per boat, provisional flag
-- ---------------------------------------------------------------------------
create or replace function public.import_ratings(p_rows jsonb, p_file_name text default null)
  returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid;
  row jsonb;
  n int := 0;
  v_owner uuid;
  v_boat uuid;
  v_new uuid;
  v_sail text;
  v_name text;
  v_design text;
  v_rating int;
  v_prov boolean;
  v_added int := 0;
  v_unchanged int := 0;
  v_replaced int := 0;
  v_boats int := 0;
begin
  if not public.is_admin() then raise exception 'Only an admin can import'; end if;
  insert into public.import_batches (file_name, kind) values (p_file_name, 'ratings') returning id into v_batch;

  for row in select * from jsonb_array_elements(p_rows) loop
    n := n + 1;
    v_sail := nullif(trim(row ->> 'sail_number'), '');
    v_name := nullif(trim(row ->> 'boat_name'), '');
    v_design := public.loose_key(coalesce(row ->> 'make', '') || coalesce(row ->> 'model', ''));
    v_prov := coalesce((row ->> 'provisional')::boolean, false) or coalesce(row ->> 'notes', '') ~* '^provisional';
    if v_sail is null and v_name is null then
      raise exception 'Row %: needs a sail number or a boat name', n;
    end if;
    if coalesce(trim(row ->> 'rating'), '') !~ '^-?\d{1,3}$' then
      raise exception 'Row %: the rating must be a whole number', n;
    end if;
    v_rating := (row ->> 'rating')::int;

    v_boat := null;
    if v_sail is not null then
      select b.id into v_boat from public.boats b
       where public.normalize_sail(b.sail_number) = public.normalize_sail(v_sail)
         and (b.name is null or v_name is null or public.loose_key(b.name) = public.loose_key(v_name))
       order by b.created_at limit 1;
    end if;
    if v_boat is null and v_name is not null then
      select b.id into v_boat from public.boats b
       where public.loose_key(b.name) = public.loose_key(v_name)
         and (b.sail_number is null
              or (v_sail is null and v_design is not null
                  and public.loose_key(coalesce(b.make, '') || coalesce(b.model, '')) = v_design))
       order by (b.sail_number is null) desc, b.created_at limit 1;
      if v_boat is not null and v_sail is not null then
        update public.boats set sail_number = v_sail where id = v_boat and sail_number is null;
      end if;
    end if;
    if v_boat is null then
      insert into public.boats (sail_number, name, make, model, import_batch)
      values (v_sail, v_name, nullif(trim(row ->> 'make'), ''), nullif(trim(row ->> 'model'), ''), v_batch)
      returning id into v_boat;
      v_boats := v_boats + 1;
    end if;

    if coalesce(trim(row ->> 'owner_name'), '') <> ''
       and not exists (select 1 from public.boat_owners where boat_id = v_boat) then
      select id into v_owner from public.owners
       where coalesce(email, '') = '' and lower(trim(full_name)) = lower(trim(row ->> 'owner_name'))
       order by created_at limit 1;
      if v_owner is null then
        insert into public.owners (full_name, import_batch) values (trim(row ->> 'owner_name'), v_batch)
        returning id into v_owner;
      end if;
      insert into public.boat_owners (boat_id, owner_id) values (v_boat, v_owner) on conflict do nothing;
    end if;

    -- the same rating already current: leave it (but record a P if the sheet has one)
    if exists (select 1 from public.ratings where boat_id = v_boat and withdrawn_at is null and rating = v_rating) then
      v_unchanged := v_unchanged + 1;
      continue;
    end if;
    insert into public.ratings (boat_id, rating, provisional, adjustments, effective_on, import_batch)
    values (v_boat, v_rating, v_prov, nullif(regexp_replace(trim(coalesce(row ->> 'notes', '')), '^provisional\.?\s*', '', 'i'), ''),
            coalesce(nullif(row ->> 'effective_on', '')::date, current_date), v_batch)
    returning id into v_new;
    update public.ratings
       set withdrawn_at = now(), withdrawn_reason = 'Replaced by import', superseded_by = v_new
     where boat_id = v_boat and withdrawn_at is null and id <> v_new;
    if found then v_replaced := v_replaced + 1; end if;
    v_added := v_added + 1;
  end loop;

  update public.import_batches
     set row_count = n,
         summary = jsonb_build_object('added', v_added, 'unchanged', v_unchanged, 'replaced', v_replaced, 'new_boats', v_boats)
   where id = v_batch;
  perform public.log_activity('imported', null, null,
    jsonb_build_object('batch', v_batch, 'rows', n, 'file', p_file_name, 'kind', 'ratings'));
  return v_batch;
end $$;

-- ---------------------------------------------------------------------------
-- Applications: multihulls go to TOMA
-- ---------------------------------------------------------------------------
create or replace function public.check_monohull() returns trigger language plpgsql as $$
begin
  if new.source = 'online' and coalesce(new.details #>> '{boat,hull_type}', '') ilike 'multihull%' then
    raise exception 'South Texas PHRF does not rate multihulls (handbook Art. V 7a). Please apply to the Texas Offshore Multihull Association (TOMA).';
  end if;
  return new;
end $$;
create trigger applications_monohull before insert on public.applications
  for each row execute function public.check_monohull();

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
revoke execute on function public.final_change_over_year(uuid, int) from public, anon;
revoke execute on function public.finalize_application(uuid, int, boolean, text, text, date, date, text) from public, anon;
revoke execute on function public.make_rating_final(uuid) from public, anon;
revoke execute on function public.make_rating_provisional(uuid) from public, anon;
revoke execute on function public.import_ratings(jsonb, text) from public, anon;
revoke execute on function public.set_application_status(uuid, public.application_status, date, text) from public, anon;
revoke execute on function public.check_monohull() from public, anon;
grant execute on function public.final_change_over_year(uuid, int) to authenticated;
grant execute on function public.finalize_application(uuid, int, boolean, text, text, date, date, text) to authenticated;
grant execute on function public.make_rating_final(uuid) to authenticated;
grant execute on function public.make_rating_provisional(uuid) to authenticated;
grant execute on function public.import_ratings(jsonb, text) to authenticated;
grant execute on function public.set_application_status(uuid, public.application_status, date, text) to authenticated;
grant execute on function public.public_ratings() to anon, authenticated;
