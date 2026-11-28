import Link from "next/link";
import { requireRaceOfficer } from "@/lib/auth";
import type { Course } from "@/lib/races";
import { formatTime, parseTime } from "@/lib/scoring";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { saveCourse, toggleCourse } from "../actions";

export const metadata = { title: "Courses" };

function CourseFields({ c }: { c?: Course }) {
  return (
    <>
      <label>Name *<input name="name" required defaultValue={c?.name ?? ""} placeholder="A" /></label>
      <label>Distance (nm)<input name="distance_nm" inputMode="decimal" defaultValue={c?.distance_nm ?? ""} /></label>
      <label>Marks<input name="marks" defaultValue={c?.marks ?? ""} placeholder="Start, R2 (P), R4 (P), Finish" /></label>
      <label>Chart link<input name="chart_url" type="url" defaultValue={c?.chart_url ?? ""} /></label>
      <label>Pursuit: reference rating<input name="pursuit_ref_rating" inputMode="numeric" defaultValue={c?.pursuit_ref_rating ?? 225} /></label>
      <label>Pursuit: its start time<input name="pursuit_ref_time" defaultValue={formatTime(parseTime(c?.pursuit_ref_time ?? "18:00:00"))} /></label>
      <label>Order in lists<input name="sort_order" inputMode="numeric" defaultValue={c?.sort_order ?? 0} /></label>
      <label style={{ gridColumn: "1 / -1" }}>Notes<input name="description" defaultValue={c?.description ?? ""} /></label>
    </>
  );
}

export default async function CoursesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer("/race-office/courses");
  const { data } = await supabase.from("courses").select("*").order("sort_order").order("name");
  const courses = (data ?? []) as Course[];
  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <p className="small"><Link href="/race-office">← Race office</Link></p>
      <h1>Course library</h1>
      <p>
        Distances are used for time-on-distance scoring and for <Link href="/start-times">pursuit start times</Link>. In a
        pursuit, a boat with the reference rating starts at the reference time; slower boats start earlier by the distance
        in seconds for each second per mile, faster boats later.
      </p>
      <p className="notice warn small">
        Courses A, B, E and F were filled in from the May 2025 pursuit start sheet: the distances were worked back from its
        start times. Please check them against the course chart.
      </p>
      {courses.map((c) => (
        <details key={c.id} className="card" open={false}>
          <summary>
            <strong>Course {c.name}</strong> · {c.distance_nm ? `${Number(c.distance_nm)} nm` : "no distance"}
            {c.hidden_at && <span className="badge" style={{ marginLeft: 6 }}>hidden</span>}
            {c.marks && <span className="small muted"> · {c.marks}</span>}
          </summary>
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
      ))}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Add a course</h2>
        <form action={saveCourse} className="grid"><CourseFields /><div><SubmitButton>Add course</SubmitButton></div></form>
      </div>
    </>
  );
}
