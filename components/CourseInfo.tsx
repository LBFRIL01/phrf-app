import { courseLegs, parseMarkList, type Mark } from "@/lib/marks";
import type { Course } from "@/lib/courses";

// The note the app wrote on every course when it loaded the marks chart. It is
// meant for whoever keeps the course library, so racers don't see it.
const SETUP_NOTE = "Distance worked out from the May 2025 pursuit start sheet";

function codesFor(c: Course, marks: Mark[]): string[] {
  if (c.mark_codes?.length) return c.mark_codes;
  return parseMarkList(c.marks, marks).codes;
}

/** What a course is: its marks in order, what each mark is, the legs and any notes. */
export function CourseInfo({ courses, marks }: { courses: Course[]; marks: Mark[] }) {
  if (!courses.length) return null;
  const byCode = new Map(marks.map((m) => [m.code, m]));
  return (
    <div className="card small" style={{ padding: 12 }}>
      {courses.map((c) => {
        const codes = codesFor(c, marks);
        const { legs } = courseLegs(codes, marks);
        const lead = Number(c.start_finish_nm ?? 0);
        const route = lead > 0 && codes.length ? ["Start", ...codes, "Finish"] : codes;
        const note = c.description && !c.description.startsWith(SETUP_NOTE) ? c.description : null;
        const unique = [...new Set(codes)];
        return (
          <div key={c.id} style={{ marginBottom: courses.length > 1 ? 10 : 0 }}>
            <strong>Course {c.name}</strong>
            {c.distance_nm ? <> · {Number(c.distance_nm)} nm</> : null}
            {codes.length ? (
              <>
                {": "}<span style={{ fontWeight: 600 }}>{route.join(" → ")}</span>
                {note && <div>{note}</div>}
                {legs.length > 0 && (
                  <div className="muted">
                    Legs: {[
                      ...(lead > 0 ? [`Start→${codes[0]} ${lead.toFixed(2)} nm`] : []),
                      ...legs.map((l) => `${l.from}→${l.to} ${l.nm.toFixed(2)} nm at ${Math.round(l.bearing)}°`),
                      ...(lead > 0 ? [`${codes[codes.length - 1]}→Finish ${lead.toFixed(2)} nm`] : []),
                    ].join(" · ")}
                  </div>
                )}
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {unique.map((code) => (
                    <li key={code}><strong>{code}</strong>{byCode.get(code)?.description ? `: ${byCode.get(code)!.description}` : ""}</li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                {note && <> · {note}</>}
                <span className="muted"> · The marks for this course haven&apos;t been entered yet. Check the sailing instructions.</span>
              </>
            )}
            {c.chart_url && <div><a href={c.chart_url} target="_blank" rel="noreferrer">Course chart</a></div>}
          </div>
        );
      })}
    </div>
  );
}

/** Every race mark, for racers who want to look one up. */
export function MarkList({ marks }: { marks: Mark[] }) {
  if (!marks.length) return null;
  return (
    <details className="small muted" style={{ marginTop: 8 }}>
      <summary>Race marks on Corpus Christi Bay</summary>
      From the CCYC Corpus Christi Bay Race Course Marks chart (rev. 2/1/2010). Bearings above are true, not magnetic.
      <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
        {marks.map((m) => (
          <li key={m.code}><strong>{m.code}</strong>{m.description ? `: ${m.description}` : ""} ({m.lat.toFixed(4)}, {m.lon.toFixed(4)})</li>
        ))}
      </ul>
    </details>
  );
}
