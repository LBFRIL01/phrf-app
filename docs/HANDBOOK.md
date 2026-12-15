# Handbook

How to run the PHRF app day to day, how to change it, and how to hand it to
someone else. Written for people who do not write code.

## How an application moves

1. **Owner applies** at `/apply`. They sign in with a link sent by email, fill in the
   boat, sails and prop, and upload photos and sail sheets. The boat is matched
   to an existing record by sail number ("USA 1234", "usa-1234" and "USA1234"
   count as the same boat).
2. **It appears under Committee → Applications.** Anyone on the committee can look.
   A new boat can race at once if the chair issues a **provisional (P) rating**
   (Chair actions → *Issue rating now*); the handbook lets the chair do that alone (Art. IV 2a).
3. **The chair starts the review** (Chair actions → Move to *In review*). The
   due date defaults to the review window set on the Admin page.
   If something is missing, choose *Needs info from owner* and write a note;
   the owner sees that note on their application page and can upload more files.
4. **Members post a recommended rating online**: seconds per mile, the
   adjustments and reasons, and an optional comment, or *recuse* for a conflict
   of interest. Each member's **Your to-do** box on the Committee page lists
   what still needs their recommendation. Discussion goes in the Discussion box
   and stays with the application as the record. Owners never see
   recommendations or the discussion.
5. **The chair puts it on a meeting agenda** (Chair actions → *Add to agenda*,
   or from the meeting page). The proposed rating starts as the members'
   median recommendation, with a P for new boats. Items members agree on go on
   the **consent agenda**.
6. **The chair emails the owners** from the meeting page at least two weeks
   before the meeting (Art. IV 7) and presses *I sent it today* to record it.
7. **The meeting** is held on a video call. Everyone opens the meeting page and
   presses *I'm here*. The chair moves the consent agenda as one motion, then
   any items for discussion; members press Yes, No or Abstain; the chair closes
   the vote. A motion needs 3 members present and 3 yes votes (Art. IV 5).
   **Passed ratings are published straight away.** Closing the meeting freezes
   its record, and the **minutes** are written from it (who attended, every
   motion and how each member voted, each item's outcome).
8. **Made a mistake?** Press *Undo rating* on the application. The old rating
   comes back and the review reopens. A closed meeting can be reopened by the
   chair to correct its record.

An **appeal** is just another application with type *Appeal*; the chair moves
it to *Appealed* to open the review.

**Fully virtual meetings.** The 2023 handbook allows at most 2 of the members
present to attend remotely. The app records how many were remote and notes it
in the minutes when that is exceeded. To make all-online meetings official,
the MORF membership would need to amend Art. IV 5. When it does, raise
*Members who may attend remotely* on the Admin page.

## Announcements & documents

**Committee → Announcements & documents** (also at `/announcements`) is the
one place for committee news and files. Any committee member can post an
announcement or upload a document, marked **Committee only** or **Everyone**.
Public announcements also appear at the top of Boats & ratings. Scheduling a
meeting can post its date publicly in one tick. Minutes of closed meetings are
listed there automatically. Nothing is deleted: hide an item to take it down.

## Roles

| Role | Can |
| --- | --- |
| Boat owner | Apply, upload files, see their own applications |
| Committee member | Everything above for all applications, plus recommend ratings, discuss, attend and vote at meetings, post announcements and documents, and edit boat records |
| Rating chair | Also start reviews, ask for info, schedule and run meetings (agenda, motions), issue P ratings, and undo ratings |
| Admin | Also change roles, the rating rules, and import or undo imports; and everything a race officer can do |
| Race officer | Run events: entries, races, finishes, results, protests, volunteers (not part of the rating committee) |

Everyone signs in as a boat owner first; an admin then changes their role on
the Admin page. Keep **at least two admins**.

## Importing past applications

The 2025+ applications found in the old email archive come as a spreadsheet.
To bring them in:

1. Open the spreadsheet in Google Sheets and choose **File → Download →
   Comma-separated values (.csv)**.
2. In the app go to **Admin → Import from a spreadsheet**, choose **Past
   applications**, and pick the file.
3. Check the preview. Problems are listed by row; anything marked as an error
   must be fixed in the spreadsheet first. Unrecognized columns are kept as
   extra details.
4. Press **Import**. Rows marked rated (or that have a rating) publish that
   rating. If something looks wrong afterwards, press **Undo import**.

Each row needs a sail number or a boat name. A boat without a sail number
shows **Sail # needed** in the committee pages; open the boat and add it, or
it is filled in automatically when the owner applies online with the same
boat name. The template linked on the import page shows
every column the app understands. Attachments stay in Google Drive: put the
folder link in the "Drive folder" column and it appears on the application.

## How the app follows the PHRF Fleet Handbook

The app follows the South Texas PHRF Fleet Handbook (Vol. 7, 2023):

- **One rating per boat**, at the largest sails and rig it carries. Issuing a
  rating replaces whatever the boat had before (kept in its history).
- **Provisional (P).** A new boat's rating is issued as provisional by default
  and shows as, for example, **195P**. When the committee agrees the boat is
  performing within 6, the chair presses **Remove P (make final)** on the
  application.
- **Final ratings move at most 6 a year.** Issuing a change of more than 6 from
  a final rating asks the chair for the reason (for example a reported change
  to the boat). The reason is saved with the decision.
- **Steps of 3.** A rating that isn't a step of 3 needs a tick to confirm.
- **Valid through December 31** of the year issued.
- **Two weeks' notice.** A review stays open at least 14 days. The review page
  has an **Email the owner the review notice** link, and the owner's page shows
  when the review closes.
- **Appeals** show the date they must be heard by (3 months from filing) and a
  reminder to notify MORF members 7 days before the hearing.
- **Multihulls** can't apply: the form sends them to TOMA.
- **The application form** asks what the handbook's Enclosure A asks and
  includes its agreement paragraph.

## Ratings already assigned

Ratings that were issued before the app (for example the pursuit start sheet)
load the same way: choose **Ratings already assigned** on the import page.
Each boat is matched to the one already in the app by sail number, or by boat
name when there is no sail number (the sail number is then filled in). A
rating the boat already has is left alone; a different one replaces it and the
old one stays in the boat's history. A rating ending in **p** is recorded as
provisional (P). Lines for a whole class ("Any ODR J22") are skipped. Undo works
as for applications and brings back any rating that was replaced.

## Standard ratings

**Standard ratings** (a tab under **Committee**) is the base handicap list for
common designs. On each application the committee sees the base rating for
that design; when the design matches exactly and nobody has voted yet, the
chair's rating box is filled in with it as a starting point.

Admins can fix a line (press **Edit**), hide a line, or add a design on that
page. To load a newer complete list, choose **Standard ratings list** on the
import page and tick **This is a complete new list**; the old list is hidden,
not deleted, and **Undo import** brings it back.

## Running races

Racing lives under **Races** (public) and **Race office** (race officers and
admins). An admin gives someone the **Race officer** role on the Admin page;
race officers are not part of the rating committee.

**Boats & ratings and pursuit start times.** The home page, **Boats &
ratings**, is the one list of every rated boat: rating, P flag, expiry and
start time for the chosen course (or all courses side by side). It is sorted
earliest start first (the same as highest rating first, on every course);
click a column heading to sort by boat, sail, design or rating. Racers can
star their own boat to keep it highlighted on their device. Committee members
see extra columns (owners), boats with no rating yet, and a link to each boat
record. Start times are worked out from each rating: a boat with the
course's reference rating (225) starts at the reference time, and each second
per mile slower starts *distance* seconds earlier. Racers can search for
their boat and change the reference time. The page keeps working offline once
it has been opened. Course distances and reference times are on **Race office
→ Course library**. Write each course as its marks in order (for example
`GAP 5 GAP`) and tick *Work out the distance from the marks*: the app adds
up the legs from the mark positions on the CCYC Corpus Christi Bay Race
Course Marks chart (rev. 2/1/2010), which are listed on the same page and can
be edited or added to. Computed legs agree with the chart's distance table to
within about 0.02 nm. Courses A, B, E and F start with distances worked back
from the May 2025 pursuit sheet until their marks are entered.

**An event, start to finish.**

1. **Race office → New event.** It starts as a *draft* that only race
   officers can see, with one class called PHRF.
2. **Setup tab.** Fill in the details from the Notice of Race, pick the
   scoring (time on distance, time on time, or finish order), discards (for
   example `4,8`: one discard from 4 races, two from 8) and the protest time
   limit. Add classes; *Rating used* says which of a boat's ratings to take
   (Spinnaker, Non-spinnaker...). Post the NOR and SI on the notice board as
   links to Google Drive. Set the status to **Entries open**.
3. **Entries.** Owners enter online from the event page; their current
   rating comes with the entry. Boats with no current or an expiring rating
   are flagged. On the Entries tab you can change a class, type a rating by
   hand, tick paid and checked in, add dock entries, withdraw or reinstate,
   email everyone, and download the list for Sailwave. *Take current PHRF
   ratings again* refreshes them if ratings changed after people entered.
4. **Races and scoring.** Add each race with its course, start type (class
   starts or pursuit) and class start times. On race day open the race on a
   phone and tap **Finish** as each boat crosses, then pick the boat. Taps
   are kept on the phone until you press **Send**, so a lost signal loses
   nothing. Fix times or add codes (DNF, OCS, RDG...) in the Scores list.
5. **Results** work themselves out as scores change (Low Point, RRS
   Appendix A, ties broken by A8). Press **Post as provisional**, then
   **Post as final**. The public event page shows them with the time posted,
   plus a CSV download. Season standings appear on the series page.
6. **Protests.** Racers file from the event page; late ones are marked. On the
   Protests tab, schedule the hearing (it shows on the public page unless
   marked private), record the decision, and link any score change to it.
7. **Volunteers and record.** Add race committee jobs; open ones can be
   claimed from the public page. Record hours afterwards. The record lists
   every entry and score change with who made it and the old value.

Nothing is deleted: entries are withdrawn, notices taken down, classes and
courses hidden, and score changes are kept in the record.

## Making changes to the app

You do not need to touch code. Ask Claude (in this project) for the change in
plain words, for example "add a field for the boat's hull color" or "email the
committee when a new application arrives". Claude will:

1. make the change on a separate copy (a *branch*) and open a *pull request*
   on GitHub;
2. Vercel posts a **preview link** on that pull request, a full working copy
   of the app with the change, so you can try it;
3. when you are happy, you (or Claude, with your OK) press **Merge** and the
   live app updates within a couple of minutes.

If an update causes trouble, Vercel can switch back to the previous version
instantly: **Vercel → the project → Deployments → pick the last good one →
Promote to Production** (sometimes labelled *Instant Rollback*).

Changes to the database are added as new numbered files in
`supabase/migrations/`. Each one is run once, in order, in the Supabase SQL
Editor (or by Claude with your permission). Never edit a file that has
already been run; add a new one instead.

## Backups and getting your data out

- **Ratings list**: the *Download this list as a spreadsheet* link on the home page.
- **Everything**: in Supabase, **Table Editor → pick a table → Export to CSV**
  for `boats`, `owners`, `applications`, `votes`, `comments` and `ratings`
  (and, for racing, `events`, `event_entries`, `entry_details`, `races`,
  `race_finishes` and `protests`).
  Do this at the end of each season and keep the files in the committee's
  Google Drive.
- **Files**: in Supabase **Storage → attachments**.
- The free Supabase plan does not keep automatic backups you can restore; the
  Pro plan ($25/month) does. The season-end export above is the free safety net.

## Handing the app to someone else

The app is not tied to any one person. Everything lives in three accounts,
each of which can be shared or transferred:

| What | Where | To share | To hand over completely |
| --- | --- | --- | --- |
| The code | GitHub repository `phrf-app` | Settings → Collaborators → add them | Settings → *Transfer ownership* (to them or to a GitHub organization for the club) |
| Data, files, sign-in | Supabase organization | Organization settings → Team → invite them as Owner | Project settings → *Transfer project* to their organization |
| The web address | Vercel project | Free plan: one person only; Pro allows team members | Project settings → *Transfer project* to their account or team |
| Admin role in the app | Admin page | Make them an Admin | Make them an Admin, then they change your role |

Recommended when the time comes: create a shared committee email (for
example a free Gmail like `southtexasphrf@gmail.com`) and a GitHub
organization for the committee, then transfer all three into them. After
that, whoever holds the committee email holds the app, and volunteers can
change over without anything breaking. Nothing in the code needs to change
for a transfer. If the web address changes, update the **Site URL** in
Supabase (Authentication → URL Configuration).

Checklist for the new maintainer:

- [ ] Has access to the GitHub repository, the Supabase organization and the Vercel project
- [ ] Is an Admin in the app
- [ ] Has read this handbook and `docs/SETUP.md`
- [ ] Knows where the season-end exports are kept

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| The site says "Almost there" | The two Supabase settings are missing in Vercel → Settings → Environment Variables. Add them and redeploy. |
| Error loading anything, after a quiet spell | The free Supabase project paused. Open the Supabase dashboard and press **Restore project**. |
| "Too many codes were sent recently" | The built-in email limit. Wait an hour, or set up custom SMTP (see SETUP). |
| Sign-in link says it didn't work | Links work once and expire after an hour. Request a new one (wait a minute between requests). |
| Someone can't see the Committee menu | Their role is still *Boat owner*. Change it on the Admin page. |
