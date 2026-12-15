-- Committee meetings, motions, announcements and documents.
--
-- The handbook (Art. IV 4-5) says the committee decides by motion at a
-- meeting: 3 members present (at most 2 remote under the 2023 text) and 3 yes
-- votes. Members still review and recommend a rating online beforehand (the
-- existing votes table, now called "recommendations" in the app). At the
-- meeting, held on a video call, attendance and every member's vote on each
-- motion are recorded here, and a passed motion issues the ratings. Items the
-- committee already agrees on go on a consent agenda and pass in one motion.
--
-- Nothing is hard-deleted: items are removed with removed_at, attendance ends
-- with left_at, announcements and documents are hidden with hidden_at.

alter table public.settings add column if not exists max_remote int not null default 2;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.meetings (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (length(trim(title)) > 0),
  meets_at        timestamptz not null,
  location        text,          -- video call link and/or place
  notes           text,          -- agenda notes beforehand, minutes notes after
  status          text not null default 'planned' check (status in ('planned', 'open', 'closed', 'cancelled')),
  notice_sent_at  timestamptz,   -- when the chair emailed owners on the agenda
  created_by      uuid references public.profiles (id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  opened_at       timestamptz,
  closed_at       timestamptz
);

create table public.meeting_items (
  id                   uuid primary key default gen_random_uuid(),
  meeting_id           uuid not null references public.meetings (id) on delete cascade,
  application_id       uuid references public.applications (id) on delete set null,
  title                text not null check (length(trim(title)) > 0),
  position             int not null default 0,
  consent              boolean not null default false,  -- on the consent agenda
  proposed_rating      int,
  proposed_provisional boolean not null default false,
  change_reason        text,     -- needed when a final rating moves more than 6
  outcome              text not null default 'pending' check (outcome in ('pending', 'approved', 'rejected', 'tabled')),
  created_at           timestamptz not null default now(),
  removed_at           timestamptz
);
create index meeting_items_meeting_idx on public.meeting_items (meeting_id);
create unique index meeting_items_one_app on public.meeting_items (meeting_id, application_id)
  where application_id is not null and removed_at is null;

create table public.meeting_attendance (
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  member_id   uuid not null references public.profiles (id),
  remote      boolean not null default true,
  joined_at   timestamptz not null default now(),
  left_at     timestamptz,
  primary key (meeting_id, member_id)
);

create table public.motions (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  item_id     uuid references public.meeting_items (id),
  kind        text not null check (kind in ('consent', 'item', 'other')),
  body        text not null check (length(trim(body)) > 0),
  status      text not null default 'open' check (status in ('open', 'passed', 'failed', 'withdrawn')),
  opened_by   uuid references public.profiles (id) default auth.uid(),
  opened_at   timestamptz not null default now(),
  closed_at   timestamptz,
  yes_count   int, no_count int, abstain_count int, present_count int, remote_count int,
  check (kind <> 'item' or item_id is not null)
);
create index motions_meeting_idx on public.motions (meeting_id);

create table public.motion_votes (
  motion_id   uuid not null references public.motions (id) on delete cascade,
  member_id   uuid not null references public.profiles (id) default auth.uid(),
  vote        text not null check (vote in ('yes', 'no', 'abstain')),
  cast_at     timestamptz not null default now(),
  primary key (motion_id, member_id)
);

create table public.announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) > 0),
  body        text not null default '',
  audience    text not null default 'committee' check (audience in ('committee', 'public')),
  pinned      boolean not null default false,
  meeting_id  uuid references public.meetings (id) on delete set null,
  author_id   uuid references public.profiles (id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  hidden_at   timestamptz
);

create table public.committee_documents (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(trim(title)) > 0),
  category      text not null default 'Other',
  audience      text not null default 'committee' check (audience in ('committee', 'public')),
  storage_path  text not null unique,
  file_name     text not null,
  content_type  text,
  size_bytes    bigint,
  uploaded_by   uuid references public.profiles (id) default auth.uid(),
  created_at    timestamptz not null default now(),
  hidden_at     timestamptz
);

create trigger meetings_touch before update on public.meetings for each row execute function public.touch_updated_at();
create trigger announcements_touch before update on public.announcements for each row execute function public.touch_updated_at();

-- A closed or cancelled meeting's agenda is part of the record and does not change.
create function public.check_meeting_editable() returns trigger
  language plpgsql security definer set search_path = public as $$
declare s text;
begin
  select status into s from public.meetings where id = coalesce(new.meeting_id, old.meeting_id);
  if s in ('closed', 'cancelled') then raise exception 'This meeting is closed; its record cannot change'; end if;
  return coalesce(new, old);
end $$;
create trigger meeting_items_editable before insert or update on public.meeting_items
  for each row execute function public.check_meeting_editable();

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------
alter table public.meetings enable row level security;
alter table public.meeting_items enable row level security;
alter table public.meeting_attendance enable row level security;
alter table public.motions enable row level security;
alter table public.motion_votes enable row level security;
alter table public.announcements enable row level security;
alter table public.committee_documents enable row level security;

create policy "meetings read" on public.meetings for select to authenticated using (public.is_committee());
create policy "meetings add" on public.meetings for insert to authenticated with check (public.is_chair());
create policy "meetings edit" on public.meetings for update to authenticated
  using (public.is_chair() and status in ('planned', 'open')) with check (public.is_chair());

create policy "items read" on public.meeting_items for select to authenticated using (public.is_committee());
create policy "items add" on public.meeting_items for insert to authenticated with check (public.is_chair());
create policy "items edit" on public.meeting_items for update to authenticated using (public.is_chair()) with check (public.is_chair());

create policy "attendance read" on public.meeting_attendance for select to authenticated using (public.is_committee());
create policy "motions read" on public.motions for select to authenticated using (public.is_committee());
create policy "motion votes read" on public.motion_votes for select to authenticated using (public.is_committee());
-- attendance, motions and motion votes are written only through the functions below

create policy "announcements read" on public.announcements for select to anon, authenticated
  using ((audience = 'public' and hidden_at is null) or public.is_committee());
create policy "announcements add" on public.announcements for insert to authenticated
  with check (public.is_committee() and author_id = auth.uid());
create policy "announcements edit" on public.announcements for update to authenticated
  using (public.is_committee() and (author_id = auth.uid() or public.is_chair())) with check (public.is_committee());

create policy "documents read" on public.committee_documents for select to anon, authenticated
  using ((audience = 'public' and hidden_at is null) or public.is_committee());
create policy "documents add" on public.committee_documents for insert to authenticated
  with check (public.is_committee() and uploaded_by = auth.uid());
create policy "documents edit" on public.committee_documents for update to authenticated
  using (public.is_committee() and (uploaded_by = auth.uid() or public.is_chair())) with check (public.is_committee());

grant select on public.meetings, public.meeting_items, public.meeting_attendance, public.motions, public.motion_votes to authenticated;
grant insert, update on public.meetings, public.meeting_items to authenticated;
grant select on public.announcements, public.committee_documents to anon, authenticated;
grant insert, update on public.announcements, public.committee_documents to authenticated;

-- Files: one private bucket. Public documents can be downloaded by anyone.
insert into storage.buckets (id, name, public, file_size_limit)
values ('committee-docs', 'committee-docs', false, 26214400)
on conflict (id) do nothing;

create function public.document_readable(p_path text) returns boolean
  language sql stable security definer set search_path = public as $$
    select public.is_committee() or exists (
      select 1 from public.committee_documents d
       where d.storage_path = p_path and d.audience = 'public' and d.hidden_at is null)
  $$;

create policy "committee docs upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'committee-docs' and public.is_committee());
create policy "committee docs download" on storage.objects for select to anon, authenticated
  using (bucket_id = 'committee-docs' and public.document_readable(name));

-- ---------------------------------------------------------------------------
-- Meeting actions
-- ---------------------------------------------------------------------------
create function public.set_meeting_status(p_meeting uuid, p_status text)
  returns void language plpgsql security definer set search_path = public as $$
declare m public.meetings;
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  select * into m from public.meetings where id = p_meeting for update;
  if not found then raise exception 'Meeting not found'; end if;
  if p_status = 'open' and m.status not in ('planned', 'closed') then raise exception 'This meeting cannot be started'; end if;
  if p_status = 'closed' then
    if m.status <> 'open' then raise exception 'Only a meeting in progress can be closed'; end if;
    if exists (select 1 from public.motions where meeting_id = p_meeting and status = 'open') then
      raise exception 'Close or withdraw the open motion first';
    end if;
  end if;
  if p_status = 'cancelled' and m.status <> 'planned' then raise exception 'Only a planned meeting can be cancelled'; end if;
  if p_status = 'planned' and m.status <> 'cancelled' then raise exception 'Only a cancelled meeting can be put back'; end if;
  update public.meetings
     set status = p_status,
         opened_at = case when p_status = 'open' then coalesce(opened_at, now()) else opened_at end,
         closed_at = case when p_status = 'closed' then now() when p_status = 'open' then null else closed_at end
   where id = p_meeting;
end $$;

create function public.mark_meeting_notice(p_meeting uuid, p_sent boolean default true)
  returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  update public.meetings set notice_sent_at = case when p_sent then now() end
   where id = p_meeting and status in ('planned', 'open');
  if not found then raise exception 'Meeting not found or closed'; end if;
end $$;

-- A committee member says they are at the meeting (remote or in the room), or leaves.
create function public.attend_meeting(p_meeting uuid, p_here boolean default true, p_remote boolean default true)
  returns void language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if not public.is_committee() then raise exception 'Only committee members attend'; end if;
  select status into s from public.meetings where id = p_meeting;
  if s is distinct from 'open' then raise exception 'The meeting has not started'; end if;
  if p_here then
    insert into public.meeting_attendance (meeting_id, member_id, remote)
    values (p_meeting, auth.uid(), coalesce(p_remote, true))
    on conflict (meeting_id, member_id) do update set remote = excluded.remote, left_at = null;
  else
    update public.meeting_attendance set left_at = now()
     where meeting_id = p_meeting and member_id = auth.uid() and left_at is null;
  end if;
end $$;

create function public.open_motion(p_meeting uuid, p_kind text, p_body text, p_item uuid default null)
  returns uuid language plpgsql security definer set search_path = public as $$
declare s text; v_id uuid;
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  select status into s from public.meetings where id = p_meeting;
  if s is distinct from 'open' then raise exception 'Start the meeting first'; end if;
  if exists (select 1 from public.motions where meeting_id = p_meeting and status = 'open') then
    raise exception 'Close the open motion first';
  end if;
  if p_kind = 'consent' and not exists (
    select 1 from public.meeting_items where meeting_id = p_meeting and consent and outcome = 'pending' and removed_at is null) then
    raise exception 'Nothing is on the consent agenda';
  end if;
  if p_kind = 'item' and not exists (
    select 1 from public.meeting_items where id = p_item and meeting_id = p_meeting and removed_at is null and outcome = 'pending') then
    raise exception 'That agenda item is not open';
  end if;
  insert into public.motions (meeting_id, item_id, kind, body)
  values (p_meeting, case when p_kind = 'item' then p_item end, p_kind, p_body)
  returning id into v_id;
  return v_id;
end $$;

-- Members present vote yes, no or abstain while the motion is open.
create function public.vote_on_motion(p_motion uuid, p_vote text)
  returns void language plpgsql security definer set search_path = public as $$
declare mo public.motions;
begin
  if not public.is_committee() then raise exception 'Only committee members vote'; end if;
  select * into mo from public.motions where id = p_motion;
  if not found or mo.status <> 'open' then raise exception 'Voting on this motion is closed'; end if;
  if not exists (select 1 from public.meeting_attendance
                  where meeting_id = mo.meeting_id and member_id = auth.uid() and left_at is null) then
    raise exception 'Mark yourself present at the meeting before voting';
  end if;
  insert into public.motion_votes (motion_id, member_id, vote) values (p_motion, auth.uid(), p_vote)
  on conflict (motion_id, member_id) do update set vote = excluded.vote, cast_at = now();
end $$;

-- Approve one agenda item: issue its proposed rating, if it has one.
create function public.approve_meeting_item(p_item uuid, p_meeting_title text)
  returns void language plpgsql security definer set search_path = public as $$
declare it public.meeting_items;
begin
  select * into it from public.meeting_items where id = p_item for update;
  if it.application_id is not null and it.proposed_rating is not null
     and (select status from public.applications where id = it.application_id) <> 'rated' then
    perform public.finalize_application(it.application_id, it.proposed_rating, it.proposed_provisional, null,
      'Approved by committee motion at ' || p_meeting_title, null, null, it.change_reason);
  end if;
  update public.meeting_items set outcome = 'approved' where id = p_item;
end $$;

-- The chair closes the vote. Needs a quorum present; passes with at least
-- that many yes votes (handbook: 3 present, 3 yes). A passed motion approves
-- its item, or every item on the consent agenda.
create function public.close_motion(p_motion uuid)
  returns text language plpgsql security definer set search_path = public as $$
declare
  mo public.motions; m public.meetings; q int;
  v_present int; v_remote int; v_yes int; v_no int; v_abs int; v_result text; it record;
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  select * into mo from public.motions where id = p_motion for update;
  if not found or mo.status <> 'open' then raise exception 'That motion is not open'; end if;
  select * into m from public.meetings where id = mo.meeting_id;
  select quorum into q from public.settings where id = 1;
  select count(*), count(*) filter (where remote) into v_present, v_remote
    from public.meeting_attendance where meeting_id = mo.meeting_id and left_at is null;
  if v_present < q then raise exception 'No quorum: % members must be present (% are)', q, v_present; end if;
  select count(*) filter (where vote = 'yes'), count(*) filter (where vote = 'no'), count(*) filter (where vote = 'abstain')
    into v_yes, v_no, v_abs from public.motion_votes where motion_id = p_motion;
  v_result := case when v_yes >= q then 'passed' else 'failed' end;

  update public.motions
     set status = v_result, closed_at = now(), yes_count = v_yes, no_count = v_no, abstain_count = v_abs,
         present_count = v_present, remote_count = v_remote
   where id = p_motion;

  if v_result = 'passed' then
    if mo.kind = 'consent' then
      for it in select id from public.meeting_items
                 where meeting_id = mo.meeting_id and consent and outcome = 'pending' and removed_at is null loop
        perform public.approve_meeting_item(it.id, m.title);
      end loop;
    elsif mo.kind = 'item' then
      perform public.approve_meeting_item(mo.item_id, m.title);
    end if;
  end if;
  return v_result;
end $$;

create function public.withdraw_motion(p_motion uuid)
  returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  update public.motions set status = 'withdrawn', closed_at = now() where id = p_motion and status = 'open';
  if not found then raise exception 'That motion is not open'; end if;
end $$;

-- Record an item as rejected or tabled (for example after a failed motion).
create function public.set_item_outcome(p_item uuid, p_outcome text)
  returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_chair() then raise exception 'Only the rating chair can do this'; end if;
  if p_outcome not in ('pending', 'rejected', 'tabled') then raise exception 'Approve an item by passing a motion'; end if;
  update public.meeting_items set outcome = p_outcome where id = p_item and outcome <> 'approved';
  if not found then raise exception 'That item is already approved or does not exist'; end if;
end $$;

revoke execute on function public.check_meeting_editable() from public, anon, authenticated;
revoke execute on function public.approve_meeting_item(uuid, text) from public, anon, authenticated;
revoke execute on function public.set_meeting_status(uuid, text) from public, anon;
revoke execute on function public.mark_meeting_notice(uuid, boolean) from public, anon;
revoke execute on function public.attend_meeting(uuid, boolean, boolean) from public, anon;
revoke execute on function public.open_motion(uuid, text, text, uuid) from public, anon;
revoke execute on function public.vote_on_motion(uuid, text) from public, anon;
revoke execute on function public.close_motion(uuid) from public, anon;
revoke execute on function public.withdraw_motion(uuid) from public, anon;
revoke execute on function public.set_item_outcome(uuid, text) from public, anon;
revoke execute on function public.document_readable(text) from public;
grant execute on function public.set_meeting_status(uuid, text) to authenticated;
grant execute on function public.mark_meeting_notice(uuid, boolean) to authenticated;
grant execute on function public.attend_meeting(uuid, boolean, boolean) to authenticated;
grant execute on function public.open_motion(uuid, text, text, uuid) to authenticated;
grant execute on function public.vote_on_motion(uuid, text) to authenticated;
grant execute on function public.close_motion(uuid) to authenticated;
grant execute on function public.withdraw_motion(uuid) to authenticated;
grant execute on function public.set_item_outcome(uuid, text) to authenticated;
grant execute on function public.document_readable(text) to anon, authenticated;
-- the public read rules above ask "is this a committee member?", which is false for visitors
grant execute on function public.my_role() to anon;
grant execute on function public.is_committee() to anon;
