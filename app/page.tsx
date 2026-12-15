import Link from "next/link";
import { CommitteeNav } from "@/components/CommitteeNav";
import { getViewer } from "@/lib/auth";
import { formatDate, hasRole, ratingLabel } from "@/lib/labels";
import { formatTime, parseTime } from "@/lib/scoring";
import type { Course, RaceMark } from "@/lib/races";
import { CourseInfo, MarkList } from "@/components/CourseInfo";
import {
  COMMITTEE_FILTERS, FILTERS, SORT_KEYS, matches, passes, sortBoats, startTime,
  type Filter, type ListBoat, type ListCourse, type SortKey,
} from "@/lib/boatList";
import { Notice } from "@/components/Notice";
import { SailNumber } from "@/components/StatusBadge";
import { MyBoatBanner, StarButton, type MyBoatSummary } from "@/components/MyBoat";

export const dynamic = "force-dynamic";
export const metadata = { title: "Boats & ratings" };

interface PublicRating {
  boat_id: string; sail_number: string | null; boat_name: string | null; make: string | null; model: string | null;
  year: number | null; rating: number; provisional: boolean; effective_on: string; expires_on: string | null;
}
type CommitteeBoat = {
  id: string; sail_number: string | null; name: string | null; make: string | null; model: string | null; year: number | null;
  boat_owners: { owners: { full_name: string } | null }[];
};

export default async function BoatsAndRatings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await getViewer();
  const committee = hasRole(profile?.role, "committee");

  const [ratingsRes, coursesRes, boatsRes, newsRes, marksRes] = await Promise.all([
    supabase.rpc("public_ratings"),
    supabase.from("courses").select("*").is("hidden_at", null).order("sort_order").order("name"),
    committee
      ? supabase.from("boats").select("id, sail_number, name, make, model, year, boat_owners(owners(full_name))").limit(5000)
      : Promise.resolve({ data: null }),
    supabase.from("announcements").select("id, title, body, pinned, created_at").eq("audience", "public").is("hidden_at", null)
      .order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(3),
    supabase.from("race_marks").select("*").is("hidden_at", null).order("sort_order").order("code"),
  ]);
  const marks = ((marksRes.data ?? []) as RaceMark[]).map((m) => ({ ...m, lat: Number(m.lat), lon: Number(m.lon) }));
  const news = (newsRes.data ?? []) as { id: string; title: string; body: string; pinned: boolean; created_at: string }[];

  // One row per boat: its current rating, plus (committee only) boats with no rating yet and their owners.
  const rated = (ratingsRes.data ?? []) as PublicRating[];
  const byId = new Map<string, ListBoat>(rated.map((r) => [r.boat_id, {
    boat_id: r.boat_id, sail_number: r.sail_number, boat_name: r.boat_name, make: r.make, model: r.model, year: r.year,
    rating: r.rating, provisional: r.provisional, expires_on: r.expires_on,
  }]));
  for (const b of (boatsRes.data ?? []) as unknown as CommitteeBoat[]) {
    const owners = b.boat_owners.map((o) => o.owners?.full_name).filter(Boolean).join(", ");
    const have = byId.get(b.id);
    if (have) have.owners = owners;
    else byId.set(b.id, {
      boat_id: b.id, sail_number: b.sail_number, boat_name: b.name, make: b.make, model: b.model, year: b.year,
      rating: null, provisional: false, expires_on: null, owners,
    });
  }
  const all = [...byId.values()];

  const refOverride = parseTime(sp.time);
  const courses: ListCourse[] = ((coursesRes.data ?? []) as Course[]).filter((c) => c.distance_nm).map((c) => ({
    name: c.name, distanceNm: Number(c.distance_nm), refRating: c.pursuit_ref_rating,
    refTime: refOverride ?? parseTime(c.pursuit_ref_time) ?? 64800,
  }));
  const showAll = sp.course === "all";
  const course = showAll ? null : courses.find((c) => c.name === sp.course) ?? courses[0] ?? null;
  const shownCourses = showAll ? courses : course ? [course] : [];
  const shownCourseRows = ((coursesRes.data ?? []) as Course[]).filter((c) => shownCourses.some((sc) => sc.name === c.name));

  const sort: SortKey = SORT_KEYS.includes(sp.sort as SortKey) ? (sp.sort as SortKey) : "start";
  const desc = sp.dir === "desc";
  const filters = FILTERS.filter(([f]) => committee || !COMMITTEE_FILTERS.includes(f));
  const filter: Filter = filters.some(([f]) => f === sp.show) ? (sp.show as Filter) : "all";
  const q = (sp.q ?? "").trim();
  const today = new Date().toISOString().slice(0, 10);
  const rows = sortBoats(all.filter((b) => matches(b, q) && passes(b, filter, today)), sort, desc);

  const params = { course: sp.course, q: q || undefined, show: filter !== "all" ? filter : undefined, sort: sort !== "start" ? sort : undefined, dir: desc ? "desc" : undefined, time: sp.time };
  const link = (change: Partial<typeof params>) => {
    const p = Object.entries({ ...params, ...change }).filter(([, v]) => v) as [string, string][];
    return p.length ? `/?${new URLSearchParams(p)}` : "/";
  };
  const sortLink = (key: SortKey) => link({ sort: key === "start" ? undefined : key, dir: key === sort && !desc ? "desc" : undefined });
  const SortHead = ({ k, label, className }: { k: SortKey; label: string; className?: string }) => (
    <th className={className} aria-sort={sort === k ? (desc ? "descending" : "ascending") : undefined}>
      <Link href={sortLink(k)} className="sort">{label}{sort === k ? (desc ? " ▼" : " ▲") : ""}</Link>
    </th>
  );

  const summaries: Record<string, MyBoatSummary> = Object.fromEntries(all.filter((b) => b.rating != null).map((b) => [b.boat_id, {
    name: b.boat_name || b.sail_number || "Your boat",
    rating: ratingLabel({ rating: b.rating!, provisional: b.provisional }),
    starts: shownCourses.map((c) => ({ course: c.name, time: formatTime(startTime(b.rating, c)) })),
  }]));
  const cols = 4 + shownCourses.length + (committee ? 2 : 1);

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      {committee && <CommitteeNav role={profile?.role} current="/" />}
      <h1>Boats &amp; ratings</h1>
      <p className="muted">
        Every rated boat, its PHRF rating (seconds per mile, valid through December 31; <strong>P</strong> means provisional) and
        its pursuit start time. Need a rating? <Link href="/apply">Apply online</Link>.
      </p>

      {news.length > 0 && (
        <div className="notice ok small">
          {news.map((n) => (
            <div key={n.id} style={{ marginBottom: 4 }}><strong>{n.pinned && "📌 "}{n.title}</strong> <span className="muted">· {formatDate(n.created_at)}</span>
              {n.body && <div style={{ whiteSpace: "pre-wrap" }}>{n.body.length > 240 ? n.body.slice(0, 240) + "…" : n.body}</div>}</div>
          ))}
          <Link href="/announcements">All PHRF announcements and documents</Link>
        </div>
      )}

      {courses.length > 0 && (
        <nav className="tabs" aria-label="Course for start times">
          {courses.map((c) => (
            <Link key={c.name} href={link({ course: c.name })} className={course?.name === c.name ? "active" : undefined}>
              Course {c.name} · {c.distanceNm} nm
            </Link>
          ))}
          {courses.length > 1 && <Link href={link({ course: "all" })} className={showAll ? "active" : undefined}>All courses</Link>}
        </nav>
      )}
      <CourseInfo courses={shownCourseRows} marks={marks} />

      <form className="row" role="search" style={{ marginBottom: 8 }}>
        {sp.course && <input type="hidden" name="course" value={sp.course} />}
        {params.sort && <input type="hidden" name="sort" value={params.sort} />}
        {params.dir && <input type="hidden" name="dir" value={params.dir} />}
        <label style={{ flex: "1 1 240px" }}>
          Find a boat
          <input name="q" defaultValue={q} placeholder={committee ? "Sail number, boat, design or owner" : "Sail number, boat name or design"} />
        </label>
        <label style={{ flex: "0 1 170px" }}>
          Show
          <select name="show" defaultValue={filter}>{filters.map(([f, l]) => <option key={f} value={f}>{l}</option>)}</select>
        </label>
        {shownCourses.length > 0 && (
          <label style={{ flex: "0 1 140px" }}>
            Reference start <span className="hint">optional</span>
            <input name="time" defaultValue={sp.time ?? ""} placeholder={formatTime(shownCourses[0].refTime)} />
          </label>
        )}
        <button className="button" type="submit">Show</button>
        {(q || filter !== "all" || sp.time) && <Link className="button secondary" href={link({ q: undefined, show: undefined, time: undefined })}>Clear</Link>}
      </form>

      <MyBoatBanner boats={summaries} />

      {ratingsRes.error && <p className="notice error">Could not load ratings: {ratingsRes.error.message}</p>}
      <p className="small muted">
        {rows.length} boat{rows.length === 1 ? "" : "s"}. Click a column heading to sort by it; click again to reverse.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th aria-label="My boat"></th>
              {shownCourses.map((c) => <SortHead key={c.name} k="start" label={showAll ? `Start ${c.name}` : "Start"} />)}
              <SortHead k="name" label="Boat" />
              <SortHead k="sail" label="Sail" />
              <SortHead k="design" label="Design" className="hide-sm" />
              <SortHead k="rating" label="Rating" className="num" />
              {committee ? <th className="hide-sm">Owners</th> : null}
              <th className="hide-sm">Valid to</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.boat_id} data-boat={b.boat_id}>
                <td>{b.rating != null && <StarButton boatId={b.boat_id} label={b.boat_name || b.sail_number || "this boat"} />}</td>
                {shownCourses.map((c) => (
                  <td key={c.name}><strong style={{ fontVariantNumeric: "tabular-nums" }}>{formatTime(startTime(b.rating, c))}</strong></td>
                ))}
                <td>{committee ? <Link href={`/committee/boats/${b.boat_id}`}>{b.boat_name || "(no name)"}</Link> : b.boat_name}</td>
                <td><SailNumber value={b.sail_number} /></td>
                <td className="hide-sm">{[b.make, b.model].filter(Boolean).join(" ")}{b.year ? ` (${b.year})` : ""}</td>
                <td className="num">{b.rating != null ? <strong>{ratingLabel({ rating: b.rating, provisional: b.provisional })}</strong> : <span className="muted small">none</span>}</td>
                {committee ? <td className="small hide-sm">{b.owners}</td> : null}
                <td className="small hide-sm">
                  {b.expires_on && <>{formatDate(b.expires_on)}{b.expires_on < today && <span className="badge badge-needs_info" style={{ marginLeft: 6 }}>Expired</span>}</>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={cols} className="muted">{q || filter !== "all" ? "No boats match." : "No ratings published yet."}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {shownCourses.length > 0 && (
        <details className="small muted" style={{ marginTop: 8 }}>
          <summary>How start times are worked out</summary>
          In a pursuit race each boat starts at its own time, worked out from its rating and the course length, so that if
          everyone sails to their rating, everyone finishes together. The slowest boat (highest rating) always starts first,
          so the list order is the same on every course.{" "}
          {shownCourses.map((c) => `Course ${c.name}: a boat rated ${c.refRating} starts at ${formatTime(c.refTime)}, and each second per mile slower starts ${c.distanceNm} seconds earlier.`).join(" ")}{" "}
          The race committee&apos;s sailing instructions and signals always win over this page.
        </details>
      )}
      <MarkList marks={marks} />
      <p className="small">
        {all.length > 0 && <><a href="/ratings.csv">Download the ratings as a spreadsheet (CSV)</a> for scoring software such as Sailwave. · </>}
        <Link href="/announcements">PHRF announcements &amp; documents</Link>
      </p>
    </>
  );
}
