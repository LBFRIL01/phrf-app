-- Standard (base) ratings for common designs, and importing ratings that
-- were already assigned before the app existed (for example the pursuit
-- start sheet). Both kinds of import are tagged with a batch so they can be
-- undone, like application imports.

-- What each import brought in, for the import history and for undo.
alter table public.import_batches add column kind text not null default 'applications';
alter table public.import_batches add column summary jsonb not null default '{}'::jsonb;

-- A loose key for comparing names and designs: "J-105", "J 105" and "J105"
-- all become "j105"; "Kinderspel²" becomes "kinderspel2".
create function public.loose_key(s text) returns text
  language sql immutable as $$
    select nullif(regexp_replace(lower(translate(coalesce(s, ''), '²³¼½', '2314')), '[^a-z0-9]', '', 'g'), '')
  $$;

-- ---------------------------------------------------------------------------
-- Standard ratings
-- ---------------------------------------------------------------------------
create table public.standard_ratings (
  id                uuid primary key default gen_random_uuid(),
  design            text not null,
  rating            int,                      -- seconds per mile; blank when the list has none
  notes             text,
  hidden_at         timestamptz,              -- hidden instead of deleted
  replaced_by_batch uuid references public.import_batches (id) on delete set null,
  import_batch      uuid references public.import_batches (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.profiles (id) on delete set null default auth.uid()
);
create index standard_ratings_design_idx on public.standard_ratings (public.loose_key(design));
create trigger standard_ratings_touch before update on public.standard_ratings
  for each row execute function public.touch_updated_at();

alter table public.standard_ratings enable row level security;
-- Anyone signed in may look things up; only admins change the list.
create policy "standard ratings read" on public.standard_ratings for select to authenticated
  using (hidden_at is null or public.is_admin());
create policy "standard ratings add" on public.standard_ratings for insert to authenticated
  with check (public.is_admin());
create policy "standard ratings edit" on public.standard_ratings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.standard_ratings from anon;
revoke insert, update, delete, truncate on public.standard_ratings from authenticated;
grant select on public.standard_ratings to authenticated;
grant insert (design, rating, notes) on public.standard_ratings to authenticated;
grant update (design, rating, notes, hidden_at) on public.standard_ratings to authenticated;

-- Load a standard ratings list. Rows: design, rating (may be blank), notes.
-- With p_replace, every row now in the list is hidden first (undo brings
-- them back), so a newer complete list can replace an older one.
create function public.import_standard_ratings(p_rows jsonb, p_file_name text default null, p_replace boolean default false)
  returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid;
  row jsonb;
  n int := 0;
  v_added int := 0;
  v_hidden int := 0;
begin
  if not public.is_admin() then raise exception 'Only an admin can import'; end if;
  insert into public.import_batches (file_name, kind) values (p_file_name, 'standard_ratings') returning id into v_batch;
  if p_replace then
    update public.standard_ratings set hidden_at = now(), replaced_by_batch = v_batch where hidden_at is null;
    get diagnostics v_hidden = row_count;
  end if;
  for row in select * from jsonb_array_elements(p_rows) loop
    n := n + 1;
    if coalesce(trim(row ->> 'design'), '') = '' then
      raise exception 'Row %: the design (make and model) is missing', n;
    end if;
    -- the same line already in the list is skipped
    if not p_replace and exists (
      select 1 from public.standard_ratings s
       where s.hidden_at is null and public.loose_key(s.design) = public.loose_key(row ->> 'design')
         and s.rating is not distinct from nullif(row ->> 'rating', '')::int
         and coalesce(s.notes, '') = coalesce(trim(row ->> 'notes'), '')) then
      continue;
    end if;
    insert into public.standard_ratings (design, rating, notes, import_batch)
    values (trim(row ->> 'design'), nullif(row ->> 'rating', '')::int, nullif(trim(row ->> 'notes'), ''), v_batch);
    v_added := v_added + 1;
  end loop;
  update public.import_batches
     set row_count = n, summary = jsonb_build_object('added', v_added, 'skipped', n - v_added, 'hidden', v_hidden)
   where id = v_batch;
  perform public.log_activity('imported', null, null,
    jsonb_build_object('batch', v_batch, 'rows', n, 'file', p_file_name, 'kind', 'standard_ratings'));
  return v_batch;
end $$;

-- ---------------------------------------------------------------------------
-- Ratings already assigned
-- ---------------------------------------------------------------------------
-- Rows: boat_name, owner_name, sail_number, make, model, rating,
-- configuration, effective_on, notes. Each row needs a rating and a sail
-- number or boat name. Boats are matched rather than duplicated:
--   1. same sail number, unless both have names and the names differ;
--   2. otherwise same boat name, if that boat has no sail number yet (it is
--      filled in) or the row has no sail number and the design agrees.
-- A rating identical to the boat's current one is left alone; a different
-- one replaces it (the old one is kept in history, and undo restores it).
-- Owners are linked only to boats that have no owner on record yet.
create function public.import_ratings(p_rows jsonb, p_file_name text default null)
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
  v_conf text;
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
    v_conf := coalesce(nullif(trim(row ->> 'configuration'), ''), 'Spinnaker');
    if v_sail is null and v_name is null then
      raise exception 'Row %: needs a sail number or a boat name', n;
    end if;
    if coalesce(trim(row ->> 'rating'), '') !~ '^-?\d{1,3}$' then
      raise exception 'Row %: the rating must be a whole number', n;
    end if;
    v_rating := (row ->> 'rating')::int;

    -- boat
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

    -- owner: only for boats with nobody on record (a sheet's skipper may be
    -- a past owner or a crew name)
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

    -- rating
    if exists (select 1 from public.ratings where boat_id = v_boat and configuration = v_conf
                and withdrawn_at is null and rating = v_rating) then
      v_unchanged := v_unchanged + 1;
      continue;
    end if;
    insert into public.ratings (boat_id, rating, configuration, adjustments, effective_on, import_batch)
    values (v_boat, v_rating, v_conf, nullif(trim(row ->> 'notes'), ''),
            coalesce(nullif(row ->> 'effective_on', '')::date, current_date), v_batch)
    returning id into v_new;
    update public.ratings
       set withdrawn_at = now(), withdrawn_reason = 'Replaced by import', superseded_by = v_new
     where boat_id = v_boat and configuration = v_conf and withdrawn_at is null and id <> v_new;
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
-- Undo any kind of import
-- ---------------------------------------------------------------------------
create or replace function public.undo_import(p_batch uuid)
  returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can undo an import'; end if;
  if exists (select 1 from public.import_batches where id = p_batch and undone_at is not null) then
    raise exception 'This import was already undone';
  end if;
  -- ratings this import replaced come back
  update public.ratings old set withdrawn_at = null, withdrawn_reason = null, superseded_by = null
    from public.ratings r
   where old.superseded_by = r.id and r.import_batch = p_batch;
  delete from public.ratings where import_batch = p_batch;
  -- older imports did not record which rating replaced which
  update public.ratings set withdrawn_at = null, withdrawn_reason = null
   where withdrawn_reason = 'Replaced by import' and superseded_by is null
     and not exists (select 1 from public.ratings r2
                     where r2.boat_id = ratings.boat_id and r2.configuration = ratings.configuration
                       and r2.withdrawn_at is null);
  -- the standard list goes back to how it was
  delete from public.standard_ratings where import_batch = p_batch;
  update public.standard_ratings set hidden_at = null, replaced_by_batch = null where replaced_by_batch = p_batch;
  delete from public.applications where import_batch = p_batch;
  delete from public.boats b where b.import_batch = p_batch
     and not exists (select 1 from public.applications a where a.boat_id = b.id)
     and not exists (select 1 from public.ratings r where r.boat_id = b.id);
  delete from public.boat_owners bo using public.owners o
   where bo.owner_id = o.id and o.import_batch = p_batch
     and not exists (select 1 from public.applications a where a.owner_id = o.id);
  delete from public.owners o where o.import_batch = p_batch
     and not exists (select 1 from public.applications a where a.owner_id = o.id);
  update public.import_batches set undone_at = now() where id = p_batch;
  perform public.log_activity('import_undone', null, null, jsonb_build_object('batch', p_batch));
end $$;

revoke execute on function public.loose_key(text) from public, anon;
revoke execute on function public.import_standard_ratings(jsonb, text, boolean) from public, anon;
revoke execute on function public.import_ratings(jsonb, text) from public, anon;
revoke execute on function public.undo_import(uuid) from public, anon;
grant execute on function public.loose_key(text) to authenticated;
grant execute on function public.import_standard_ratings(jsonb, text, boolean) to authenticated;
grant execute on function public.import_ratings(jsonb, text) to authenticated;
grant execute on function public.undo_import(uuid) to authenticated;
