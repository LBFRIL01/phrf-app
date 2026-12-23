-- Keeps the committee's side of the app out of reach of everyone else.
--
-- Until now a boat owner could read whole rows about their own boat and
-- applications, which included things meant for the committee: notes on the
-- boat record, remarks imported from the old inventory spreadsheet, the
-- folder link, and why old ratings were withdrawn. Applying with another
-- boat's sail number was enough to be treated as one of its owners.
--
-- Now the tables themselves are for the committee only. Owners get their own
-- boats and applications through the my_... functions below, which hand over
-- a fixed list of fields. No data is changed or removed, and running this
-- file twice does no harm.

begin;

-- ---------------------------------------------------------------------------
-- What a boat owner may see of their own records
-- ---------------------------------------------------------------------------

-- Contact details used to fill in the application form.
create or replace function public.my_owner_details()
  returns table (full_name text, phone text, club text, us_sailing_number text)
  language sql stable security definer set search_path = public as $$
    select o.full_name, o.phone, o.club, o.us_sailing_number
      from public.owners o where o.profile_id = auth.uid()
     order by o.created_at limit 1
  $$;

-- Boats offered on the application form. Leaves out the committee's notes.
create or replace function public.my_boats()
  returns table (id uuid, sail_number text, name text, make text, model text, year int, hull_number text,
                 loa_ft numeric, lwl_ft numeric, beam_ft numeric, draft_ft numeric, displacement_lb numeric,
                 rig text, keel text, propeller text, home_port text)
  language sql stable security definer set search_path = public as $$
    select b.id, b.sail_number, b.name, b.make, b.model, b.year, b.hull_number,
           b.loa_ft, b.lwl_ft, b.beam_ft, b.draft_ft, b.displacement_lb,
           b.rig, b.keel, b.propeller, b.home_port
      from public.boats b where public.owns_boat(b.id)
     order by b.name, b.sail_number
  $$;

-- The owner's applications. An imported application's notes and extra details
-- were written by the committee, not the owner, so they are left out.
create or replace function public.my_applications()
  returns table (id uuid, number text, type public.application_type, status public.application_status,
                 received_at timestamptz, review_deadline date, final_rating int, decided_at timestamptz,
                 decision_notes text, details jsonb, owner_notes text, boat_name text, sail_number text,
                 provisional boolean, expires_on date)
  language sql stable security definer set search_path = public as $$
    select a.id, a.number, a.type, a.status, a.received_at, a.review_deadline, a.final_rating, a.decided_at,
           a.decision_notes,
           case when a.source = 'online' then a.details else '{}'::jsonb end,
           case when a.source = 'online' then a.owner_notes end,
           b.name, b.sail_number, r.provisional, r.expires_on
      from public.applications a
      join public.boats b on b.id = a.boat_id
      left join lateral (select x.provisional, x.expires_on from public.ratings x
                          where x.application_id = a.id and x.withdrawn_at is null
                          order by x.created_at desc limit 1) r on true
     where public.owns_application(a.id)
     order by a.received_at desc
  $$;

-- The steps an application has been through. A note is passed on only when the
-- chair asked the owner for information, which is what the form promises.
create or replace function public.my_application_history(p_app uuid)
  returns table (at timestamptz, action text, status text, rating text, provisional boolean, note text)
  language sql stable security definer set search_path = public as $$
    select v.at, v.action, v.details ->> 'to', v.details ->> 'rating', (v.details ->> 'provisional')::boolean,
           case when v.action = 'status_changed' and v.details ->> 'to' = 'needs_info' then v.details ->> 'note' end
      from public.activity v
     where v.application_id = p_app and public.owns_application(p_app)
       and v.action in ('submitted', 'status_changed', 'rated', 'rating_undone')
     order by v.at desc
  $$;

-- Files an owner may open: what they or the person who applied sent in, not
-- files the committee added.
create or replace function public.my_file(p_app uuid, p_uploaded_by uuid)
  returns boolean language sql stable security definer set search_path = public as $$
    select public.owns_application(p_app) and p_uploaded_by is not null
       and (p_uploaded_by = auth.uid()
            or p_uploaded_by = (select submitted_by from public.applications where id = p_app))
  $$;

create or replace function public.my_stored_file(p_path text)
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.attachments t
                    where t.storage_path = p_path and t.hidden_at is null
                      and public.my_file(t.application_id, t.uploaded_by))
  $$;

revoke execute on function public.my_owner_details() from public, anon;
revoke execute on function public.my_boats() from public, anon;
revoke execute on function public.my_applications() from public, anon;
revoke execute on function public.my_application_history(uuid) from public, anon;
revoke execute on function public.my_file(uuid, uuid) from public, anon;
revoke execute on function public.my_stored_file(text) from public, anon;
grant execute on function public.my_owner_details() to authenticated;
grant execute on function public.my_boats() to authenticated;
grant execute on function public.my_applications() to authenticated;
grant execute on function public.my_application_history(uuid) to authenticated;
grant execute on function public.my_file(uuid, uuid) to authenticated;
grant execute on function public.my_stored_file(text) to authenticated;

-- ---------------------------------------------------------------------------
-- The tables themselves: committee only
-- ---------------------------------------------------------------------------
alter policy "owners read" on public.owners using (public.is_committee());
alter policy "boats read" on public.boats using (public.is_committee());
alter policy "boat_owners read" on public.boat_owners using (public.is_committee());
alter policy "applications read" on public.applications using (public.is_committee());
alter policy "ratings read" on public.ratings using (public.is_committee());
alter policy "activity read" on public.activity using (public.is_committee());
alter policy "settings read" on public.settings using (public.is_committee());
alter policy "standard ratings read" on public.standard_ratings
  using (public.is_committee() and (hidden_at is null or public.is_admin()));

-- Left over from when this app ran races: a race officer is not on the
-- committee and only edits the course library now.
drop policy if exists "boats read race" on public.boats;
drop policy if exists "ratings read race" on public.ratings;
drop policy if exists "activity read race" on public.activity;

-- Someone who has left the committee can no longer change their old votes or comments.
alter policy "votes change" on public.votes using (member_id = auth.uid() and public.is_committee());
alter policy "votes remove" on public.votes using (member_id = auth.uid() and public.is_committee());
alter policy "comments hide" on public.comments
  using (public.is_committee() and (author_id = auth.uid() or public.is_chair()))
  with check (public.is_committee() and (author_id = auth.uid() or public.is_chair()));

-- Files
alter policy "attachments read" on public.attachments
  using (public.is_committee() or (hidden_at is null and public.my_file(application_id, uploaded_by)));
alter policy "attachments download" on storage.objects
  using (bucket_id = 'attachments' and (public.is_committee() or public.my_stored_file(name)
         or (owner_id = auth.uid()::text
             and public.owns_application(nullif((storage.foldername(name))[1], '')::uuid))));

-- Used only inside finalize_application. Called directly, it told any
-- signed-in person about a boat's past ratings.
revoke execute on function public.final_change_over_year(uuid, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Only the very first person ever to sign in becomes the admin. Before, the
-- next new person would have if the app were ever left without an admin.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when exists (select 1 from public.profiles) then 'owner'::public.user_role
         else 'admin'::public.user_role end
  );
  update public.owners set profile_id = new.id
   where profile_id is null and email is not null and lower(email) = lower(new.email);
  return new;
end $$;

commit;
