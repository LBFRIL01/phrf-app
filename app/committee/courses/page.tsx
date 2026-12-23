import Link from "next/link";
import { requireRaceOfficer } from "@/lib/auth";
import type { Course, RaceMark } from "@/lib/races";
import { courseLegs, type Mark } from "@/lib/marks";
import { formatTime, parseTime } from "@/lib/scoring";
import { Notice } from "@/components/Notice";
import { CommitteeNav } from "@/components/CommitteeNav";
import { SubmitButton } from "@/components/SubmitButton";
import { hideMark, saveCourse, saveMark, toggleCourse } from "./actions";

export const metadata = { title: "Courses" };

function CourseFields({ c }: { c?: Course }) {
  return (
    <>
      <label>Name *<input name="name" required defaultValue={c?.name ?? ""} placeholder="A" /></label>
      <label style={{ gridColumn: "span 2" }}>Marks in order <span className="hint">(e.g. GAP 5 GAP)</span>
        <input name="mark_list" defaultValue={(c?.mark_codes ?? []).join(" ")} placeholder="THead 4 19 THead" />
      </label>
      <label className="checkbox" style={{ alignSelf: "end" }}>
        <input type="checkbox" name="distance_from_marks" defaultChecked={c ? c.distance_from_marks : true} /> Work out the distance from the marks
      </label>
      <label>Line to first mark (nm) <span className="hint">(added at start and finish)</span><input name="start_finish_nm" inputMode="decimal" defaultValue={c?.start_finish_nm ?? 0} /></label>
      <label>Distance (nm) <span className="hint">(if not from the marks)</span><input name="distance_nm" inputMode="decimal" defaultValue={c?.distance_nm ?? ""} /></label>
      <label>Chart link<input name="chart_url" type="url" defaultValue={c?.chart_url ?? ""} /></label>
      <label>Pursuit: reference rating<input name="pursuit_ref_rating" inputMode="numeric" defaultValue={c?.pursuit_ref_rating ?? 225} /></label>
      <label>Pursuit: its start time<input name="pursuit_ref_time" defaultValue={formatTime(parseTime(c?.pursuit_ref_time ?? "18:00:00"))} /></label>
      <label>Order in lists<input name="sort_order" inputMode="numeric" defaultValue={c?.sort_order ?? 0} /></label>
      <label style={{ gridColumn: "1 / -1" }}>Notes<input name="description" defaultValue={c?.description ?? ""} placeholder="Round all marks to port" /></label>
    </>
  );
}

const fmtDeg = (v: number, pos: string, neg: string) => {
  const a = Math.abs(v);
  const d = Math.floor(a);
  return `${d}° ${((a - d) * 60).toFixed(4)}′ ${v >= 0 ? pos : neg}`;
};

export default async function CoursesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireRaceOfficer("/committee/courses");
  const [{ data }, { data: md }] = await Promise.all([
    supabase.from("courses").select("*").order("sort_order").order("name"),
    supabase.from("race_marks").select("*").is("hidden_at", null).order("sort_order").order("code"),
  ]);
  const courses = (data ?? []) as Course[];
  const marks = ((md ?? []) as RaceMark[]).map((m) => ({ ...m, lat: Number(m.lat), lon: Number(m.lon) }));
  const markList: Mark[] = marks;

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <CommitteeNav role={profile.role} current="/committee/courses" />
      <h1>Course library</h1>
      <p>
        Write each course as its marks in order and the app works out the distance from the charted positions below.
        Distances are used for the <Link href="/">pursuit start times</Link> on Boats &amp; ratings (the race site copies these courses separately): a boat
        with the reference rating starts at the reference time; slower boats start earlier by the distance in seconds for
        each second per mile, faster boats later.
      </p>
      {courses.some((c) => !c.mark_codes?.length) && (
        <p className="notice warn small">
          Courses without marks still use a distance worked out from the May 2025 pursuit start sheet. Type in each
          course&apos;s marks (from the sailing instructions) to use the chart instead.
        </p>
      )}
      {courses.map((c) => {
        const { legs, total } = courseLegs(c.mark_codes ?? [], markList);
        return (
          <details key={c.id} className="card">
            <summary>
              <strong>Course {c.name}</strong> · {c.distance_nm ? `${Number(c.distance_nm)} nm` : "no distance"}
              {c.mark_codes?.length ? <span className="small"> · {c.mark_codes.join(" – ")}{c.distance_from_marks ? " (from the chart)" : ""}</span> : <span className="small muted"> · marks not entered</span>}
              {c.hidden_at && <span className="badge" style={{ marginLeft: 6 }}>hidden</span>}
            </summary>
            {legs.length > 0 && (
              <table className="small" style={{ marginTop: 8, maxWidth: 420 }}>
                <thead><tr><th>Leg</th><th className="num">nm</th><th className="num">True bearing</th></tr></thead>
                <tbody>
                  {legs.map((l, i) => <tr key={i}><td>{l.from} → {l.to}</td><td className="num">{l.nm.toFixed(2)}</td><td className="num">{l.bearing}°</td></tr>)}
                  {Number(c.start_finish_nm ?? 0) > 0 && <tr><td>Line ↔ first/last mark, both ends</td><td className="num">{(2 * Number(c.start_finish_nm)).toFixed(2)}</td><td></td></tr>}
                  <tr><td><strong>Total</strong></td><td className="num"><strong>{total != null ? (total + 2 * Number(c.start_finish_nm ?? 0)).toFixed(2) : ""}</strong></td><td></td></tr>
                </tbody>
              </table>
            )}
            <form action={saveCourse} className="grid" style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={c.id} />
              <CourseFields c={c} />
              <div><SubmitButton>Save</SubmitButton></div>
            </form>
            <form action={toggleCourse} style={{ marginTop: 8 }}>
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="hide" value={c.hidden_at ? "0" : "1"} />
              <SubmitButton className="button secondary">{c.hidden_at ? "Put back in the library" : "Hide this course"}</SubmitButton>
            </form>
          </details>
        );
      })}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Add a course</h2>
        <form action={saveCourse} className="grid"><CourseFields /><div><SubmitButton>Add course</SubmitButton></div></form>
      </div>

      <h2 id="marks">Race marks</h2>
      <p className="small muted">
        From the CCYC Corpus Christi Bay Race Course Marks chart (GPS data by Karl Stein and Owen Hopkins, 2006; well points
        recalculated 2009; rev. 2/1/2010). Positions are in decimal degrees; west is negative.
      </p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Mark</th><th>Description</th><th>Position</th><th></th></tr></thead>
          <tbody>
            {marks.map((m) => (
              <tr key={m.id}>
                <td><strong>{m.code}</strong></td>
                <td className="small">{m.description}</td>
                <td className="small" style={{ whiteSpace: "nowrap" }}>{fmtDeg(m.lat, "N", "S")}<br />{fmtDeg(m.lon, "E", "W")}</td>
                <td>
                  <details>
                    <summary className="small">Edit</summary>
                    <form action={saveMark} className="stack" style={{ minWidth: 220 }}>
                      <input type="hidden" name="id" value={m.id} />
                      <label>Name<input name="code" defaultValue={m.code} required /></label>
                      <label>Description<input name="description" defaultValue={m.description ?? ""} /></label>
                      <label>Latitude<input name="lat" inputMode="decimal" defaultValue={m.lat} /></label>
                      <label>Longitude<input name="lon" inputMode="decimal" defaultValue={m.lon} /></label>
                      <label>Order<input name="sort_order" inputMode="numeric" defaultValue={m.sort_order} /></label>
                      <SubmitButton>Save mark</SubmitButton>
                    </form>
                    <form action={hideMark} style={{ marginTop: 6 }}>
                      <input type="hidden" name="id" value={m.id} />
                      <SubmitButton className="linkish small" confirm={`Take mark ${m.code} off the list?`}>Take off the list</SubmitButton>
                    </form>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form action={saveMark} className="card row" style={{ marginTop: 8 }}>
        <label style={{ flex: "0 1 100px" }}>New mark *<input name="code" required /></label>
        <label style={{ flex: "2 1 200px" }}>Description<input name="description" /></label>
        <label style={{ flex: "1 1 120px" }}>Latitude<input name="lat" inputMode="decimal" placeholder="27.7926" required /></label>
        <label style={{ flex: "1 1 120px" }}>Longitude<input name="lon" inputMode="decimal" placeholder="-97.3883" required /></label>
        <SubmitButton>Add mark</SubmitButton>
      </form>
    </>
  );
}
