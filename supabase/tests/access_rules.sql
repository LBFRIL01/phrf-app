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
  assert (select count(*) from applications) = 1, 'owner sees own application';
  assert (select count(*) from boats) = 1, 'owner sees own boat';
  assert (select details->'sails'->>'spinnaker' from applications) = 'asymmetric', 'details kept';
end $$;
-- owner cannot vote, read votes, or change status
select pg_temp.expect_error($$insert into votes (application_id, proposed_rating) select id, 90 from applications$$, 'Voting is closed');
select pg_temp.expect_error($$select set_application_status((select id from applications), 'in_review')$$, 'Only the rating chair');

-- a stranger sees nothing
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
do $$ begin
  assert (select count(*) from applications) = 0, 'stranger sees no applications';
  assert (select count(*) from boats) = 0, 'stranger sees no boats';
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
do $$ begin assert (select review_deadline from applications where number like '%0001') = current_date + 7, 'default window'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into votes (application_id, proposed_rating, adjustments) select id, 90, '-6 asym' from applications where number like '%0001';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$insert into votes (application_id, proposed_rating) select id, 90 from applications where number like '%0001'$$, 'row-level security');
do $$ begin assert (select count(*) from votes) = 0, 'owner cannot read votes'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update votes set proposed_rating = 87;
insert into comments (application_id, body) select id, 'Looks like a standard J/105' from applications where number like '%0001';
-- a committee member is not the chair
select pg_temp.expect_error($$select finalize_application((select id from applications where number like '%0001'), 87)$$, 'Only the rating chair');

-- chair issues a rating; public list shows it
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select finalize_application((select id from applications where number like '%0001'), 87, 'Spinnaker', '-6 asym');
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
insert into storage.objects (bucket_id, name) select 'attachments', id || '/photo.jpg' from applications where number like '%0001';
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


-- standard ratings: anyone signed in can read, only admins change; loads are undoable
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
do $$ begin assert (select count(*) from standard_ratings) = 5, 'owners can look up standard ratings'; end $$;
select pg_temp.expect_error($$insert into standard_ratings (design, rating) values ('Fake 1', 1)$$, 'row-level security');
update standard_ratings set rating = 1 where design = 'J 105';
do $$ begin assert (select rating from standard_ratings where design = 'J 105') = 87, 'owners cannot edit the list'; end $$;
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
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin assert (select count(*) from standard_ratings) = 4, 'hidden rows are not shown to owners'; end $$;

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
  assert (s ->> 'replaced')::int = 1, 'Windward rating replaced: ' || s;
  assert (select count(*) from boats where name ilike 'kinderspel%') = 1, 'Kinderspel² matched by sail despite spelling';
  assert (select count(*) from boats where name = 'Merlin') = 2, 'a different Merlin (other design) is a new boat';
  assert (select count(*) from boats where name = 'T-Rex') = 1, 'T-Rex matched by name and design';
  assert (select count(*) from boat_owners bo join boats b on b.id = bo.boat_id where b.name = 'T-Rex') = 1, 'T-Rex keeps its current owner only';
  assert (select count(*) from boats where sail_number = '270') = 2, 'two boats sharing a sail number stay separate';
  assert (select count(*) from boats where name = 'Biggles') = 1, 'Biggles is one boat';
  assert (select count(*) from public_ratings() where boat_name = 'Biggles') = 2, 'with two configurations';
  assert (select count(*) from owners where full_name = 'Rick Bell') = 1, 'one Rick Bell';
  assert (select rating from public_ratings() where boat_name = 'Windward') = 99, 'new rating published';
  assert (select adjustments from ratings r join boats b on b.id = r.boat_id where b.name = 'Vesper') = 'Provisional', 'note kept';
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

reset role;
do $$ begin raise notice 'ALL DATABASE CHECKS PASSED'; end $$;
