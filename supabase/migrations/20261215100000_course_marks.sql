-- The Wednesday night courses, from the column headings of the May 2025
-- pursuit start sheet ("71p-TH", "1p-10p-TH", "5p - F", "1p-19p-F"; p = round
-- to port). Brooke confirmed (2026-12-15) that every course finishes at the
-- finish line (F), and that each course adds 0.46 nm at the start and again
-- at the finish for the run between the line and the GAP.
--
-- The distances used for start times are NOT changed: they stay as the sheet
-- has them. Measured on the chart (with the 0.46 nm at each end) the courses
-- come out within 0.04 nm of the sheet: A 6.39, B 4.14, E 7.07, F 6.13.
--
-- This file only adds a column and fills in course details.

alter table public.courses add column start_finish_nm numeric not null default 0
  check (start_finish_nm >= 0);
comment on column public.courses.start_finish_nm is
  'Extra distance sailed at the start and again at the finish (line to the first and from the last listed mark).';

update public.courses set mark_codes = array['GAP', '71', 'GAP'], marks = 'GAP – 71 – GAP', start_finish_nm = 0.46,
  description = 'Start, go out through the GAP, round 71 to port, come back through the GAP and finish.'
  where name = 'A' and hidden_at is null;
update public.courses set mark_codes = array['GAP', '1', '10', 'GAP'], marks = 'GAP – 1 – 10 – GAP', start_finish_nm = 0.46,
  description = 'Start, go out through the GAP, round 1 to port, round 10 to port, come back through the GAP and finish.'
  where name = 'B' and hidden_at is null;
update public.courses set mark_codes = array['GAP', '5', 'GAP'], marks = 'GAP – 5 – GAP', start_finish_nm = 0.46,
  description = 'Start, go out through the GAP, round 5 to port, come back through the GAP and finish.'
  where name = 'E' and hidden_at is null;
update public.courses set mark_codes = array['GAP', '1', '19', 'GAP'], marks = 'GAP – 1 – 19 – GAP', start_finish_nm = 0.46,
  description = 'Start, go out through the GAP, round 1 to port, round 19 to port, come back through the GAP and finish.'
  where name = 'F' and hidden_at is null;
