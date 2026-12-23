-- Exercises the main flows and access rules. Run with scripts/test-db.sh.
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u uuid) returns void language sql as
  $$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false) $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm not ilike '%' || msg || '%' then raise exception 'Expected error "%" but got "%"', msg, sqlerrm; end if;
    return;
  end;
  raise exception 'Expected error "%" but statement succeeded: %', msg, sql;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- people: the first sign-in becomes admin, the rest are owners
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'brooke@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'member@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'owner@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@example.com');
do $$ begin
  assert (select role from profiles where email = 'brooke@example.com') = 'admin', 'first user is admin';
  assert (select role from profiles where email = 'owner@example.com') = 'owner', 'later users are owners';
end $$;

set role authenticated;

-- admin makes a committee member; cannot demote themselves while sole admin
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_member_role('00000000-0000-0000-0000-00000000000b', 'committee');
select pg_temp.expect_error($$select set_member_role('00000000-0000-0000-0000-00000000000a', 'owner')$$, 'only admin');

-- an owner cannot promote themselves
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select set_member_role('00000000-0000-0000-0000-00000000000c', 'admin')$$, 'Only an admin');
select pg_temp.expect_error($$update profiles set role = 'admin' where id = auth.uid()$$, 'permission denied');

-- owner submits an application
select * from submit_application('{"type":"new","owner":{"full_name":"Olive Owner","phone":"555"},
  "boat":{"sail_number":"USA 1234","name":"Windward","make":"J/Boats","model":"J/105","year":"1995"},
  "sails":{"spinnaker":"asymmetric"}}'::jsonb);
do $$ begin
  assert (select count(*) from my_applications()) = 1, 'owner sees own application';
  assert (select count(*) from my_boats()) = 1, 'owner sees own boat';
  assert (select details->'sails'->>'spinnaker' from my_applications()) = 'asymmetric', 'details kept';
  assert (select full_name from my_owner_details()) = 'Olive Owner', 'owner sees own details';
end $$;
-- owner cannot vote, read votes, or change status
select pg_temp.expect_error($$insert into votes (application_id, proposed_rating) select id, 90 from my_applications()$$, 'Voting is closed');
select pg_temp.expect_error($$select set_application_status((select id from my_applications()), 'in_review')$$, 'Only the rating chair');

-- a stranger sees nothing
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
do $$ begin
  assert (select count(*) from my_applications()) = 0, 'stranger sees no applications';
  assert (select count(*) from my_boats()) = 0, 'stranger sees no boats';
end $$;

-- same sail number written differently reuses the boat
select * from submit_application('{"type":"renewal","owner":{"full_name":"Stan"},"boat":{"sail_number":"usa-1234"}}'::jsonb);
reset role;
do $$ begin assert (select count(*) from boats) = 1, 'sail number matched'; end $$;
set role authenticated;

-- votes only once the chair opens review
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$insert into votes (application_id, proposed_rating) select id, 90 from applications where number like '%0001'$$, 'Voting is closed');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_application_status((select id from applications where number like '%0001'), 'in_review');
do $$ begin assert (select review_deadline from applications where number like '%0001') = current_date + 14, 'default window is two weeks'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into votes (application_id, proposed_rating, adjustments) select id, 90, '-6 asym' from applications where number like '%0001';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$insert into votes (application_id, proposed_rating) select id, 90 from my_applications() where number like '%0001'$$, 'row-level security');
do $$ begin assert (select count(*) from votes) = 0, 'owner cannot read votes'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update votes set proposed_rating = 87;
insert into comments (application_id, body) select id, 'Looks like a standard J/105' from applications where number like '%0001';
-- a committee member is not the chair
select pg_temp.expect_error($$select finalize_application((select id from applications where number like '%0001'), 87)$$, 'Only the rating chair');

-- chair issues a rating; public list shows it
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select set_application_status((select id from applications where number like '%0002'), 'in_review', current_date + 7)$$, 'two weeks');
select finalize_application((select id from applications where number like '%0001'), 87, false, '-6 asym');
do $$ begin
  assert (select expires_on from ratings where rating = 87) = make_date(extract(year from current_date)::int, 12, 31), 'valid until December 31';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$update votes set proposed_rating = 80$$, 'Voting is closed');
reset role; set role anon;
do $$ begin
  assert (select count(*) from public_ratings()) = 1, 'public list';
  assert (select rating from public_ratings()) = 87, 'public rating value';
end $$;
do $$ begin
  assert (select count(*) from ratings) = 0, 'anon cannot read ratings table';
  assert (select count(*) from applications) = 0, 'anon cannot read applications';
  assert (select count(*) from owners) = 0, 'anon cannot read owners';
end $$;
reset role; set role authenticated;

-- second application re-rates; the first is replaced, then undo brings it back
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_application_status((select id from applications where number like '%0002'), 'in_review');
select finalize_application((select id from applications where number like '%0002'), 84);
do $$ begin
  assert (select count(*) from public_ratings()) = 1 and (select rating from public_ratings()) = 84, 're-rated';
end $$;
select reopen_application((select id from applications where number like '%0002'), 'Wrong number');
do $$ begin
  assert (select rating from public_ratings()) = 87, 'undo restores previous rating';
  assert (select status from applications where number like '%0002') = 'in_review', 'back to review';
end $$;

-- import, then undo the import
select import_applications('[
  {"sail_number":"USA 1234","owner_name":"Olive Owner","owner_email":"owner@example.com","status":"rated","rating":"81","received_on":"2025-03-01"},
  {"sail_number":"42","boat_name":"Old Salt","make":"Catalina","model":"30","owner_name":"New Person","owner_email":"new@example.com","status":"received","folder_url":"https://drive.google.com/x"}
]'::jsonb, 'inventory.csv');
do $$ begin
  assert (select count(*) from boats) = 2, 'import adds new boat only';
  assert (select rating from public_ratings() where sail_number = 'USA 1234') = 81, 'import rating replaces';
end $$;
select undo_import((select id from import_batches limit 1));
do $$ begin
  assert (select count(*) from boats) = 1, 'undo removes imported boat';
  assert (select rating from public_ratings() where sail_number = 'USA 1234') = 87, 'undo restores rating';
  assert (select count(*) from applications) = 2, 'undo removes imported applications';
end $$;
-- non-admin cannot import
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select import_applications('[]'::jsonb)$$, 'Only an admin');

-- storage: owner may upload to own application folder, not others
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into storage.objects (bucket_id, name) select 'attachments', id || '/photo.jpg' from my_applications() where number like '%0001';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) select 'attachments', '00000000-0000-0000-0000-000000000001/x.jpg'$$, 'row-level security');

-- activity can't be forged; boat edits are committee-only
select pg_temp.expect_error($$select log_activity('rated', null, null)$$, 'permission denied');
select pg_temp.expect_error($$select log_boat_edit((select id from boats limit 1), '{}')$$, 'Only the committee');

-- rows without a sail number: matched by boat name + owner; filled in when the owner applies
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select import_applications('[{"owner_name":"Nobody"}]'::jsonb)$$, 'needs a sail number or a boat name');
select import_applications('[
  {"boat_name":"Mystery","owner_name":"Olive Owner","owner_email":"owner@example.com","status":"received"},
  {"boat_name":"Drifter","owner_name":"No Email Ned","status":"rated","rating":"200"},
  {"boat_name":"drifter ","owner_name":"no email ned","type":"change","status":"received"}
]'::jsonb, 'no-sails.csv');
reset role;
do $$ begin
  assert (select count(*) from boats where sail_number is null) = 2, 'two boats without sail numbers';
  assert (select count(*) from owners where full_name ilike 'no email ned') = 1, 'owner without email matched by name';
  assert (select count(*) from applications a join boats b on b.id = a.boat_id where b.name = 'Drifter') = 2, 'second Drifter row matched same boat';
  assert (select rating from public_ratings() where boat_name = 'Drifter') = 200, 'rating published without sail number';
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select * from submit_application('{"type":"renewal","owner":{"full_name":"Olive Owner"},"boat":{"sail_number":"USA 999","name":"Mystery"}}'::jsonb);
reset role;
do $$ begin
  assert (select sail_number from boats where name = 'Mystery') = 'USA 999', 'owner application fills in sail number';
  assert (select count(*) from boats where name = 'Mystery') = 1, 'no duplicate boat';
end $$;
set role authenticated;


-- standard ratings: the committee can read, only admins change; loads are undoable
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select import_standard_ratings('[{"design":"J 105","rating":"87"}]'::jsonb)$$, 'Only an admin');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select import_standard_ratings('[{"rating":"87"}]'::jsonb)$$, 'design');
select import_standard_ratings('[{"design":"J 105","rating":"87"},{"design":"Hunter 30 SD","rating":"180"},
  {"design":"Hunter 30 SD","rating":"186","notes":"+6 for non stock 115 Genoa"},{"design":"Hinkley Southwester 42","rating":""}]'::jsonb, 'base-2023.csv');
select import_standard_ratings('[{"design":"J-105","rating":"87"},{"design":"Tartan 10","rating":"126"}]'::jsonb, 'again.csv');
reset role;
do $$ begin
  assert (select count(*) from standard_ratings) = 5, 'identical row skipped, new one added';
  assert (select rating from standard_ratings where design = 'Hinkley Southwester 42') is null, 'blank rating kept';
  assert (select summary ->> 'skipped' from import_batches where file_name = 'again.csv') = '1', 'summary counts skipped';
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin assert (select count(*) from standard_ratings) = 0, 'owners cannot read the committee''s standard ratings'; end $$;
select pg_temp.expect_error($$insert into standard_ratings (design, rating) values ('Fake 1', 1)$$, 'row-level security');
update standard_ratings set rating = 1 where design = 'J 105';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select rating from standard_ratings where design = 'J 105') = 87, 'owners cannot edit the list; members can read it'; end $$;
select pg_temp.expect_error($$delete from standard_ratings$$, 'permission denied');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update standard_ratings set rating = 88 where design = 'J 105';
update standard_ratings set hidden_at = now() where design = 'Tartan 10';
select import_standard_ratings('[{"design":"J 105","rating":"90"}]'::jsonb, 'replace.csv', true);
do $$ begin assert (select count(*) from standard_ratings where hidden_at is null) = 1, 'replace hides the old list'; end $$;
select undo_import((select id from import_batches where file_name = 'replace.csv'));
do $$ begin
  assert (select count(*) from standard_ratings where hidden_at is null) = 4, 'undo brings the old list back (hidden row stays hidden)';
  assert (select rating from standard_ratings where design = 'J 105') = 88, 'admin edit kept';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from standard_ratings) = 4, 'hidden rows are not shown to members'; end $$;

-- ratings already assigned (for example the pursuit sheet)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select import_ratings('[]'::jsonb)$$, 'Only an admin');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select import_ratings('[{"boat_name":"X","rating":"12p"}]'::jsonb)$$, 'whole number');
select pg_temp.expect_error($$select import_ratings('[{"owner_name":"X","rating":"12"}]'::jsonb)$$, 'sail number or a boat name');
reset role;
-- existing boats: Drifter (no sail, rated 200), Kinderspel² with a sail, Merlin a Cal 33, T-Rex a Tartan 10
insert into boats (sail_number, name, make, model) values ('430', 'Kinderspel²', 'J/Boats', 'J/105'),
  ('125', 'Merlin', 'Cal', '33'), ('183', 'T-Rex', 'Tartan', '10');
insert into owners (full_name) values ('Terry Elder');
insert into boat_owners (boat_id, owner_id) select b.id, o.id from boats b, owners o where b.name = 'T-Rex' and o.full_name = 'Terry Elder';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select import_ratings('[
  {"boat_name":"Drifter","owner_name":"No Email Ned","rating":"200","effective_on":"2024-07-02"},
  {"boat_name":"Kinderspel2","owner_name":"John Bell","sail_number":"430","make":"J","model":"105","rating":"87"},
  {"boat_name":"Merlin","make":"Macintosh","model":"47","rating":"129"},
  {"boat_name":"T-Rex","owner_name":"Fred Soward","make":"Tartan","model":"10","rating":"126"},
  {"boat_name":"Gypsey Rover","owner_name":"Bill Downey","sail_number":"270","rating":"126"},
  {"boat_name":"Independence","owner_name":"Steve Indralunas","sail_number":"270","rating":"126"},
  {"boat_name":"Biggles","owner_name":"Rick Bell","sail_number":"102","make":"Leopard","model":"43","rating":"141"},
  {"boat_name":"Biggles","owner_name":"Rick Bell","sail_number":"102","make":"Leopard","model":"43 OV","rating":"135","configuration":"OV"},
  {"boat_name":"Vesper","owner_name":"Rick Bell","make":"J97e","rating":"105","notes":"Provisional"},
  {"boat_name":"Windward","sail_number":"USA-1234","rating":"99"}
]'::jsonb, 'pursuit.csv');
reset role;
do $$ declare s jsonb; begin
  s := (select summary from import_batches where file_name = 'pursuit.csv');
  assert (s ->> 'unchanged')::int = 1, 'identical Drifter rating left alone: ' || s;
  assert (s ->> 'added')::int = 9, 'nine ratings added: ' || s;
  assert (s ->> 'replaced')::int = 2, 'Windward and Biggles ratings replaced: ' || s;
  assert (select count(*) from boats where name ilike 'kinderspel%') = 1, 'Kinderspel² matched by sail despite spelling';
  assert (select count(*) from boats where name = 'Merlin') = 2, 'a different Merlin (other design) is a new boat';
  assert (select count(*) from boats where name = 'T-Rex') = 1, 'T-Rex matched by name and design';
  assert (select count(*) from boat_owners bo join boats b on b.id = bo.boat_id where b.name = 'T-Rex') = 1, 'T-Rex keeps its current owner only';
  assert (select count(*) from boats where sail_number = '270') = 2, 'two boats sharing a sail number stay separate';
  assert (select count(*) from boats where name = 'Biggles') = 1, 'Biggles is one boat';
  assert (select count(*) from ratings r join boats b on b.id = r.boat_id where b.name = 'Biggles' and r.withdrawn_at is null) = 1, 'one rating per boat';
  assert (select count(*) from owners where full_name = 'Rick Bell') = 1, 'one Rick Bell';
  assert (select rating from public_ratings() where boat_name = 'Windward') = 99, 'new rating published';
  assert (select provisional from ratings r join boats b on b.id = r.boat_id where b.name = 'Vesper'), 'provisional flag set';
  assert (select provisional from public_ratings() where boat_name = 'Vesper'), 'P shown on the public list';
  assert (select effective_on from ratings r join boats b on b.id = r.boat_id where b.name = 'Drifter' and withdrawn_at is null) is not null, 'date kept';
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select undo_import((select id from import_batches where file_name = 'pursuit.csv'));
reset role;
do $$ begin
  assert (select rating from public_ratings() where boat_name = 'Windward') = 87, 'undo restores the replaced rating';
  assert (select count(*) from boats where name in ('Biggles', 'Vesper', 'Gypsey Rover', 'Independence')) = 0, 'undo removes new boats';
  assert (select count(*) from boats where name in ('T-Rex', 'Kinderspel²')) = 2, 'undo keeps boats that were already there';
  assert (select count(*) from owners where full_name in ('Rick Bell', 'Fred Soward', 'John Bell')) = 0, 'undo removes new owners';
  assert (select count(*) from ratings r join boats b on b.id = r.boat_id where b.name = 'Kinderspel²') = 0, 'undo removes added ratings';
end $$;
set role authenticated;

-- race management -----------------------------------------------------------
-- an admin makes a race officer (a role name added by a later migration)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_member_role('00000000-0000-0000-0000-00000000000d', 'race_officer');
-- committee members are not race officers
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$insert into events (name, starts_on) values ('Nope', current_date)$$, 'row-level security');
-- the race officer sets up an event (a draft at first)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into events (name, starts_on, entry_closes_on, discard_rule) values ('Wednesday Night Series 1', current_date + 7, current_date + 5, '4');
insert into event_classes (event_id, name) select id, 'PHRF Spinnaker' from events;
insert into races (event_id, number, course_id, distance_nm, start_type)
  select e.id, 1, c.id, c.distance_nm, 'class' from events e, courses c where c.name = 'A';
insert into race_starts (race_id, class_id, start_time) select r.id, c.id, '18:05' from races r, event_classes c;
insert into event_volunteers (event_id, job) select id, 'Mark boat' from events;
reset role;
set role anon;
select pg_temp.as_user(null);
do $$ begin
  assert (select count(*) from courses) = 4, 'anyone can see the course library';
  assert (select count(*) from events) = 0, 'drafts are hidden from the public';
  assert (select count(*) from races) = 0, 'races of drafts are hidden';
end $$;
reset role;
set role authenticated;
-- owners can't enter a draft
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select enter_event(jsonb_build_object('event_id', (select id from events limit 1), 'skipper_name', 'Olive'))$$, 'Event not found');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
update events set status = 'open';
-- an owner enters their own boat; the rating comes with it
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select enter_event(jsonb_build_object('event_id', (select id from events), 'boat_id', (select id from my_boats() where name = 'Windward'), 'skipper_name', 'Olive'))$$, 'waiver');
select enter_event(jsonb_build_object('event_id', (select id from events), 'class_id', (select id from event_classes),
  'boat_id', (select id from my_boats() where name = 'Windward'), 'skipper_name', 'Olive Owner', 'waiver', true,
  'emergency_contact', 'Sam', 'emergency_phone', '555-0100', 'crew', 'Pat'));
select pg_temp.expect_error($$select enter_event(jsonb_build_object('event_id', (select id from events), 'boat_id', (select id from my_boats() where name = 'Windward'), 'skipper_name', 'Olive', 'waiver', true))$$, 'already entered');
do $$ begin
  assert (select rating from event_entries where boat_name = 'Windward') = 87, 'entry carries the current rating';
  assert (select emergency_phone from entry_details) = '555-0100', 'entrant sees own details';
end $$;
-- they can't enter someone else's boat, or edit the entry's rating or paid flag
reset role;
select set_config('test.trex', (select id::text from boats where name = 'T-Rex'), false);
set role authenticated;
select pg_temp.expect_error($$select enter_event(jsonb_build_object('event_id', (select id from events), 'boat_id', current_setting('test.trex'), 'skipper_name', 'Olive', 'waiver', true))$$, 'only enter boats you own');
update event_entries set paid = true, rating = 1;
do $$ begin assert (select rating from event_entries where boat_name = 'Windward') = 87, 'owners cannot change their rating'; end $$;
select pg_temp.expect_error($$delete from event_entries$$, 'permission denied');
-- a boat not on record can be typed in; it is flagged as having no rating
select enter_event(jsonb_build_object('event_id', (select id from events), 'sail_number', '999', 'boat_name', 'Mystery', 'skipper_name', 'Olive', 'waiver', true));
do $$ begin assert (select rating_note from event_entries where boat_name = 'Mystery') = 'No PHRF rating on record', 'unrated entry flagged'; end $$;
-- the public sees the entry list but not private details or unposted finishes
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into race_finishes (race_id, entry_id, finish_time) select r.id, en.id, '19:01:02' from races r, event_entries en where en.boat_name = 'Windward';
insert into race_finishes (race_id, entry_id, code) select r.id, en.id, 'DNF' from races r, event_entries en where en.boat_name = 'Mystery';
update race_finishes set finish_time = '19:01:03', note = 'Corrected from the RC sheet' where code is null;
select pg_temp.expect_error($$delete from race_finishes$$, 'permission denied');
do $$ begin
  assert (select count(*) from entry_details) = 2, 'race officer sees entry details';
end $$;
reset role;
do $$ begin
  assert (select count(*) from activity where action = 'finish_changed' and details -> 'before' ->> 'time' = '19:01:02') = 1, 'score changes are logged with the old value';
end $$;
set role anon;
select pg_temp.as_user(null);
do $$ begin
  assert (select count(*) from event_entries) = 2, 'public entry list';
  assert (select count(*) from race_finishes) = 0, 'finishes hidden until results are posted';
end $$;
select pg_temp.expect_error($$select * from entry_details$$, 'permission denied');
select pg_temp.expect_error($$select enter_event('{}'::jsonb)$$, 'permission denied');
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from entry_details) = 0, 'other members cannot see entry details'; end $$;
select pg_temp.expect_error($$select set_results_status((select id from events), 'provisional')$$, 'Only the race committee');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select set_results_status((select id from events), 'provisional');
reset role;
set role anon;
do $$ begin assert (select count(*) from race_finishes) = 2, 'posted results are public'; end $$;
reset role;
set role authenticated;
-- protests: filed by the entrant, late if past the time limit; private ones stay off the public schedule
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select file_protest(jsonb_build_object('event_id', (select id from events), 'race_id', (select id from races),
  'protestor_entry', (select id from event_entries where boat_name = 'Windward'), 'protestees', '999 Mystery', 'incident', 'Port-starboard at mark 2'));
select pg_temp.expect_error($$select file_protest(jsonb_build_object('event_id', (select id from events), 'protestor_entry', (select id from event_entries where boat_name = 'Windward' limit 0), 'incident', ''))$$, 'Describe');
do $$ begin assert (select count(*) from protests) = 1, 'filer sees own protest'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
update protests set status = 'scheduled', hearing_at = now() + interval '1 hour';
select file_protest(jsonb_build_object('event_id', (select id from events), 'kind', 'rule69', 'incident', 'Misconduct report'));
update protests set private = true where kind = 'rule69';
do $$ begin assert (select count(*) from public_hearings((select id from events))) = 1, 'private matters are not on the public schedule'; end $$;
-- volunteers sign themselves up
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select volunteer_signup((select id from event_volunteers));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select volunteer_signup((select id from event_volunteers))$$, 'already has that job');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
-- the owner withdraws their entry; only race officers can reinstate it
select set_entry_status((select id from event_entries where boat_name = 'Windward'), 'withdrawn');
select pg_temp.expect_error($$select set_entry_status((select id from event_entries where boat_name = 'Windward'), 'entered')$$, 'Only the race committee');
-- entries close
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
update events set entry_closes_on = current_date - 1;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select enter_event(jsonb_build_object('event_id', (select id from events), 'boat_name', 'Late', 'skipper_name', 'L', 'waiver', true))$$, 'Entries closed');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select enter_event(jsonb_build_object('event_id', (select id from events), 'boat_id', current_setting('test.trex'), 'skipper_name', 'Terry Elder'));
do $$ begin assert (select count(*) from event_entries) = 3, 'race officers can enter any boat late'; end $$;

-- race marks: anyone can read the chart positions; only race officers change them
reset role;
set role anon;
do $$ begin assert (select count(*) from race_marks) = 18, 'the 18 chart marks are public'; end $$;
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$insert into race_marks (code, lat, lon) values ('X', 27, -97)$$, 'row-level security');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into race_marks (code, lat, lon) values ('Temp', 27.8, -97.3);
select pg_temp.expect_error($$insert into race_marks (code, lat, lon) values ('gap', 27.8, -97.3)$$, 'duplicate');
update courses set mark_codes = array['GAP', '5', 'GAP'], distance_from_marks = true, distance_nm = 6.15 where name = 'F';


-- handbook: final ratings move at most 6 a year unless the chair gives a reason;
-- the committee removes the P; multihulls go to TOMA
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select * from submit_application('{"type":"change","owner":{"full_name":"Olive Owner"},"boat":{"sail_number":"USA 1234"}}'::jsonb);
select pg_temp.expect_error($$select * from submit_application('{"type":"new","owner":{"full_name":"Olive Owner"},"boat":{"sail_number":"CAT 1","hull_type":"Multihull (catamaran or trimaran)"}}'::jsonb)$$, 'TOMA');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_application_status((select max(id::text)::uuid from applications where type = 'change' and status = 'received'
  and boat_id = (select id from boats where sail_number = 'USA 1234')), 'in_review');
reset role;
create temp table t_app as select id from applications where type = 'change' and status = 'in_review' and boat_id = (select id from boats where sail_number = 'USA 1234') order by created_at desc limit 1;
grant select on t_app to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select finalize_application((select id from t_app), 96)$$, 'at most 6');
select finalize_application((select id from t_app), 96, false, null, null, null, null, 'New 165% genoa reported');
do $$ begin
  assert (select rating from public_ratings() where sail_number = 'USA 1234') = 96, 'change over 6 allowed with a reason';
  assert (select decision_notes from applications where id = (select id from t_app)) like '%165% genoa%', 'reason recorded';
end $$;
select reopen_application((select id from t_app), 'test');
select finalize_application((select id from t_app), 99, true, null, null, null, null, 'Re-rated as provisional after rig change');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select make_rating_final((select id from ratings where rating = 99))$$, 'Only the rating chair');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin assert (select provisional from public_ratings() where sail_number = 'USA 1234'), 'issued as provisional'; end $$;
select make_rating_final((select id from ratings where rating = 99));
do $$ begin assert not (select provisional from public_ratings() where sail_number = 'USA 1234'), 'P removed'; end $$;
select make_rating_provisional((select id from ratings where rating = 99));
do $$ begin assert (select provisional from public_ratings() where sail_number = 'USA 1234'), 'P put back'; end $$;

-- ---------------------------------------------------------------------------
-- Committee meetings: attendance, motions, consent agenda
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000e', 'member2@example.com'),
  ('00000000-0000-0000-0000-00000000000f', 'member3@example.com');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_member_role('00000000-0000-0000-0000-00000000000e', 'committee');
select set_member_role('00000000-0000-0000-0000-00000000000f', 'committee');
-- a new boat to rate at the meeting
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select * from submit_application('{"type":"new","owner":{"full_name":"Olive Owner"},"boat":{"sail_number":"MTG 1","name":"Agenda"}}'::jsonb);

-- only the chair schedules; members and owners cannot
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$insert into meetings (title, meets_at) values ('x', now())$$, 'row-level security');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into meetings (title, meets_at, location) values ('Spring meeting', now() + interval '15 days', 'https://meet.example/abc');
insert into meeting_items (meeting_id, application_id, title, consent, proposed_rating, proposed_provisional)
  select (select id from meetings), id, 'Agenda (MTG 1)', true, 180, true from applications
   where boat_id = (select id from boats where sail_number = 'MTG 1');
insert into meeting_items (meeting_id, title) select id, 'Other business: fees' from meetings;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  assert (select count(*) from meetings) = 0, 'owners do not see meetings';
  assert (select count(*) from meeting_items) = 0, 'owners do not see the agenda';
end $$;
select pg_temp.expect_error($$select attend_meeting((select id from meetings limit 1))$$, 'Only committee');

-- nothing happens before the meeting starts
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select attend_meeting((select id from meetings))$$, 'not started');
select pg_temp.expect_error($$select set_meeting_status((select id from meetings), 'open')$$, 'Only the rating chair');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select mark_meeting_notice((select id from meetings));
select pg_temp.expect_error($$select open_motion((select id from meetings), 'consent', 'Approve the consent agenda')$$, 'Start the meeting');
select set_meeting_status((select id from meetings), 'open');

-- two present is not a quorum; votes need presence
select attend_meeting((select id from meetings), true, true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select attend_meeting((select id from meetings), true, true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select open_motion((select id from meetings), 'consent', 'Approve the consent agenda');
select pg_temp.expect_error($$select open_motion((select id from meetings), 'other', 'Second motion')$$, 'Close the open motion');
select vote_on_motion((select id from motions), 'yes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select pg_temp.expect_error($$select vote_on_motion((select id from motions), 'yes')$$, 'present');
select pg_temp.expect_error($$insert into motion_votes (motion_id, vote) select id, 'yes' from motions$$, 'row-level security');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select close_motion((select id from motions))$$, 'No quorum');

-- third member joins; 3 yes passes and issues the rating
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select attend_meeting((select id from meetings), true, true);
select vote_on_motion((select id from motions), 'no');
select vote_on_motion((select id from motions), 'yes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select vote_on_motion((select id from motions), 'yes');
select pg_temp.expect_error($$select close_motion((select id from motions))$$, 'Only the rating chair');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$select set_meeting_status((select id from meetings), 'closed')$$, 'open motion');
do $$ begin assert close_motion((select id from motions)) = 'passed', 'three yes votes pass'; end $$;
do $$ begin
  assert (select rating from public_ratings() where sail_number = 'MTG 1') = 180, 'consent agenda issued the rating';
  assert (select provisional from public_ratings() where sail_number = 'MTG 1'), 'issued as provisional';
  assert (select yes_count from motions) = 3 and (select remote_count from motions) = 3, 'tally recorded';
  assert (select outcome from meeting_items where consent) = 'approved', 'consent item approved';
  assert (select outcome from meeting_items where not consent) = 'pending', 'other items untouched';
end $$;
select pg_temp.expect_error($$select vote_on_motion((select id from motions), 'no')$$, 'closed');

-- a motion short of 3 yes fails
select open_motion((select id from meetings), 'item', 'Raise the fee', (select id from meeting_items where not consent));
select vote_on_motion((select id from motions where status = 'open'), 'yes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select vote_on_motion((select id from motions where status = 'open'), 'no');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin assert close_motion((select id from motions where status = 'open')) = 'failed', 'one yes fails'; end $$;
select set_item_outcome((select id from meeting_items where not consent), 'tabled');

-- closing the meeting freezes its record
select set_meeting_status((select id from meetings), 'closed');
select pg_temp.expect_error($$update meeting_items set proposed_rating = 1 where consent$$, 'closed');
select pg_temp.expect_error($$select attend_meeting((select id from meetings), false)$$, 'not started');

-- announcements and documents: committee posts, public sees only public ones
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into announcements (title, body, audience) values ('Spring meeting set', 'See you there', 'public'), ('Committee only', 'shh', 'committee');
insert into committee_documents (title, audience, storage_path, file_name) values
  ('Handbook', 'public', 'docs/handbook.pdf', 'handbook.pdf'), ('Draft minutes', 'committee', 'docs/draft.pdf', 'draft.pdf');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$insert into announcements (title) values ('spam')$$, 'row-level security');
do $$ begin
  assert (select count(*) from announcements) = 1, 'owners see public announcements only';
  assert (select count(*) from committee_documents) = 1, 'owners see public documents only';
  assert document_readable('docs/handbook.pdf') and not document_readable('docs/draft.pdf'), 'public file readable, committee file not';
end $$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  assert (select count(*) from announcements) = 1, 'anyone sees public announcements';
end $$;
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
update announcements set hidden_at = now() where title = 'Committee only';
do $$ begin assert (select count(*) from announcements where hidden_at is null) = 2, 'members cannot hide others'' posts'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update announcements set hidden_at = now() where title = 'Committee only';
do $$ begin assert (select hidden_at from announcements where title = 'Committee only') is not null, 'chair can hide'; end $$;

-- course marks: the Wednesday night courses carry their marks, the 0.46 nm
-- line-to-gap allowance, and the sheet's distances unchanged
reset role;
set role anon;
do $$ begin
  assert (select mark_codes from courses where name = 'A') = array['GAP', '71', 'GAP'], 'course A marks are public';
  assert (select start_finish_nm from courses where name = 'B') = 0.46, 'start/finish allowance';
  assert (select distance_nm from courses where name = 'A') = 6.36, 'start sheet distance kept';
end $$;

-- ---------------------------------------------------------------------------
-- The committee's side is out of reach of everyone else
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000010', 'pat@example.com'),
  ('00000000-0000-0000-0000-000000000011', 'nosy@example.com');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select import_applications('[{"sail_number":"PVT 1","boat_name":"Private","owner_name":"Pat","owner_email":"pat@example.com",
  "status":"rated","rating":"150","notes":"SECRET remark","folder_url":"https://drive.example/x","extra":{"Brooke to Confirm":"SECRET check"}}]'::jsonb, 'private.csv');
update boats set notes = 'SECRET boat note' where sail_number = 'PVT 1';
reset role;
create temp table t_pvt as select a.id, a.boat_id from applications a join boats b on b.id = a.boat_id where b.sail_number = 'PVT 1';
grant select on t_pvt to authenticated, anon;
set role authenticated;
-- the committee adds a file to that application
insert into attachments (application_id, storage_path, file_name) select id, id || '/committee.pdf', 'committee.pdf' from t_pvt;
insert into storage.objects (bucket_id, name, owner_id) select 'attachments', id || '/committee.pdf', auth.uid()::text from t_pvt;

create or replace function pg_temp.expect_no_committee_data(who text) returns void language plpgsql as $f$
declare t text; n int;
begin
  foreach t in array array['applications', 'boats', 'boat_owners', 'owners', 'ratings', 'votes', 'comments', 'activity', 'settings',
    'standard_ratings', 'import_batches', 'meetings', 'meeting_items', 'meeting_attendance', 'motions', 'motion_votes'] loop
    begin
      execute format('select count(*) from public.%I', t) into n;
    exception when insufficient_privilege then n := 0; end;
    assert n = 0, who || ' can read ' || t;
  end loop;
  assert (select count(*) from announcements where audience <> 'public' or hidden_at is not null) = 0, who || ' can read committee announcements';
  assert (select count(*) from committee_documents where audience <> 'public' or hidden_at is not null) = 0, who || ' can read committee documents';
end $f$;
grant execute on function pg_temp.expect_no_committee_data(text) to authenticated, anon;

-- the owner of an imported application sees it, without the committee's remarks or files
select pg_temp.as_user('00000000-0000-0000-0000-000000000010');
select pg_temp.expect_no_committee_data('an owner');
do $$ begin
  assert (select final_rating from my_applications()) = 150, 'owner sees their imported application and rating';
  assert (select x::text from my_applications() x) not like '%SECRET%', 'no imported remarks';
  assert (select x::text from my_applications() x) not like '%drive.example%', 'no folder link';
  assert (select x::text from my_boats() x) not like '%SECRET%', 'no boat notes';
  assert (select count(*) from attachments) = 0, 'no committee files';
  assert (select count(*) from storage.objects where bucket_id = 'attachments') = 0, 'committee files cannot be downloaded';
  assert (select count(*) from profiles) = 1, 'only their own profile';
end $$;
-- they can still send in a file and open it
insert into storage.objects (bucket_id, name, owner_id) select 'attachments', id || '/mine.jpg', auth.uid()::text from t_pvt returning name;
insert into attachments (application_id, storage_path, file_name) select id, id || '/mine.jpg', 'mine.jpg' from t_pvt;
do $$ begin
  assert (select count(*) from attachments) = 1, 'owner sees own file';
  assert (select count(*) from storage.objects where bucket_id = 'attachments') = 1, 'owner opens own file';
end $$;

-- applying with somebody else's sail number reveals none of the committee's records
select pg_temp.as_user('00000000-0000-0000-0000-000000000011');
select * from submit_application('{"type":"new","owner":{"full_name":"Nosy"},"boat":{"sail_number":"PVT-1"}}'::jsonb);
select pg_temp.expect_no_committee_data('someone who claimed a boat');
do $$ begin
  assert (select count(*) from my_applications()) = 1, 'only their own application';
  assert (select x::text from my_boats() x) not like '%SECRET%', 'no boat notes for a claimed boat';
  assert (select count(*) from my_application_history((select id from t_pvt))) = 0, 'no history of others'' applications';
  assert (select count(*) from attachments) = 0, 'no files of others';
end $$;
select pg_temp.expect_error($$select * from final_change_over_year((select boat_id from t_pvt), 0)$$, 'permission denied');

-- a note reaches the owner only when the chair asks for information
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_application_status((select id from applications where submitted_by = '00000000-0000-0000-0000-000000000011'), 'needs_info', null, 'Send a photo');
select set_application_status((select id from applications where submitted_by = '00000000-0000-0000-0000-000000000011'), 'in_review', null, 'INTERNAL');
select pg_temp.as_user('00000000-0000-0000-0000-000000000011');
do $$ begin
  assert (select string_agg(note, ',') from my_application_history((select id from my_applications()))) = 'Send a photo', 'only the request for information';
end $$;

-- a race officer is not on the committee; neither is a visitor
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_member_role('00000000-0000-0000-0000-000000000011', 'race_officer');
select pg_temp.as_user('00000000-0000-0000-0000-000000000011');
select pg_temp.expect_no_committee_data('a race officer');
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.expect_no_committee_data('a visitor');
select pg_temp.expect_error($$select * from my_applications()$$, 'permission denied');
do $$ begin
  assert (select count(*) from public_ratings()) > 0 and (select count(*) from courses) > 0, 'ratings and start times stay public';
end $$;

-- with no admin left, the next new person does not become one
reset role;
begin;
update profiles set role = 'owner' where role = 'admin';
insert into auth.users (email) values ('late@example.com');
do $$ begin assert (select role from profiles where email = 'late@example.com') = 'owner', 'only the first person ever becomes admin'; end $$;
rollback;

do $$ begin raise notice 'ALL DATABASE CHECKS PASSED'; end $$;
