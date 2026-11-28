import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatTime, parseTime, pursuitStart } from "@/lib/scoring";
import type { Course } from "@/lib/races";
import { SailNumber } from "@/components/StatusBadge";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pursuit start times" };

interface PublicRating { boat_id: string; sail_number: string | null; boat_name: string | null; make: string | null; model: string | null; rating: number; configuration: string }

export default async function StartTimesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: c }, { data: r }] = await Promise.all([
    supabase.from("courses").select("*").is("hidden_at", null).order("sort_order").order("name"),
    supabase.rpc("public_ratings"),
  ]);
  const courses = ((c ?? []) as Course[]).filter((x) => x.distance_nm);
  const course = courses.find((x) => x.name === sp.course) ?? courses[0];
  const q = (sp.q ?? "").trim().toLowerCase();
  const config = sp.config ?? "Spinnaker";
  const all = ((r ?? []) as PublicRating[]);
  const configs = [...new Set(all.map((x) => x.configuration))].sort();
  // a boat's rating in the chosen configuration, else its Spinnaker rating
  const byBoat = new Map<string, PublicRating>();
  for (const x of all) {
    const have = byBoat.get(x.boat_id);
    if (!have || (x.configuration === config && have.configuration !== config)) byBoat.set(x.boat_id, x);
  }
  const refTime = parseTime(sp.time) ?? parseTime(course?.pursuit_ref_time) ?? 64800;
  const setup = course ? { distanceNm: Number(course.distance_nm), refRating: course.pursuit_ref_rating, refTime } : null;
  const rows = [...byBoat.values()]
    .filter((x) => !q || [x.sail_number, x.boat_name, x.make, x.model].some((v) => v?.toLowerCase().includes(q)))
    .map((x) => ({ ...x, start: setup ? pursuitStart(x.rating, setup) : null }))
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || (a.boat_name ?? "").localeCompare(b.boat_name ?? ""));
  const link = (extra: Record<string, string>) => `/start-times?${new URLSearchParams({ ...(course ? { course: course.name } : {}), ...(q ? { q } : {}), ...(sp.time ? { time: sp.time } : {}), ...(config !== "Spinnaker" ? { config } : {}), ...extra })}`.replace(/&?time=(&|$)/, "$1");

  return (
    <>
      <h1>Pursuit start times</h1>
      <p className="small muted">Slowest boats start first; first boat across the line wins.</p>
      {courses.length === 0 ? (
        <p className="notice warn">No courses with a distance yet. A race officer can add them on the Courses page.</p>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Course">
            {courses.map((x) => (
              <Link key={x.id} href={link({ course: x.name, time: "" })} className={x.id === course?.id ? "active" : undefined}>
                Course {x.name} · {Number(x.distance_nm)} nm
              </Link>
            ))}
          </div>
          {course && (
            <details className="small muted" style={{ marginBottom: 8 }}>
              <summary>How these times are worked out</summary>
              Each boat starts at its own time, worked out from its PHRF rating and the course length, so that if everyone
              sails to their rating, everyone finishes together. 
              Course {course.name}{course.marks ? `: ${course.marks}` : ""}. A boat rated {course.pursuit_ref_rating} starts at{" "}
              {formatTime(refTime)}; each second per mile slower starts {Number(course.distance_nm)} seconds earlier, each second
              faster that much later.{course.chart_url && <> <a href={course.chart_url}>Course chart</a>.</>}
            </details>
          )}
          <form className="row" role="search" style={{ marginBottom: 12 }}>
            <input type="hidden" name="course" value={course?.name ?? ""} />
            <label style={{ flex: "1 1 220px" }}>Find your boat<input name="q" defaultValue={sp.q ?? ""} placeholder="Sail number, boat name or design" /></label>
            <label style={{ flex: "0 1 150px" }}>Reference start<input name="time" defaultValue={sp.time ?? formatTime(refTime)} placeholder="18:00:00" /></label>
            {configs.length > 1 && (
              <label style={{ flex: "0 1 170px" }}>Rating
                <select name="config" defaultValue={config}>{configs.map((x) => <option key={x}>{x}</option>)}</select>
              </label>
            )}
            <button className="button" type="submit">Show</button>
          </form>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Start</th><th>Boat</th><th>Sail</th><th className="hide-sm">Design</th><th className="num">Rating</th></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.boat_id}>
                    <td><strong style={{ fontVariantNumeric: "tabular-nums" }}>{formatTime(x.start)}</strong></td>
                    <td>{x.boat_name}</td>
                    <td><SailNumber value={x.sail_number} /></td>
                    <td className="hide-sm">{[x.make, x.model].filter(Boolean).join(" ")}</td>
                    <td className="num">{x.rating}{x.configuration !== "Spinnaker" && <span className="small muted"> {x.configuration}</span>}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={5} className="muted">{q ? "No boats match that search." : "No ratings published yet."}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="small muted">
            Times are for the boats on the <Link href="/">current ratings list</Link>. The race committee&apos;s sailing
            instructions and signals always win over this page. For a particular race night, see its page under{" "}
            <Link href="/races">Races</Link>.
          </p>
        </>
      )}
    </>
  );
}
