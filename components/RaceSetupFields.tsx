import type { EventData, Race } from "@/lib/races";
import { formatTime, parseTime } from "@/lib/scoring";

/** The fields for adding or editing a race, including each class's start time. */
export function RaceSetupFields({ d, race, number }: { d: EventData; race?: Race; number: number }) {
  const startOf = (classId: string) => d.starts.find((s) => s.race_id === race?.id && s.class_id === classId)?.start_time;
  const courses = d.courses.filter((c) => !c.hidden_at || c.id === race?.course_id);
  return (
    <>
      <div className="grid">
        <label>Race number<input name="number" type="number" min={1} defaultValue={race?.number ?? number} required /></label>
        <label>Date<input name="sailed_on" type="date" defaultValue={race?.sailed_on ?? d.event.starts_on} /></label>
        <label>Course
          <select name="course_id" defaultValue={race?.course_id ?? ""}>
            <option value="">(not from the library)</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}{c.distance_nm ? ` · ${Number(c.distance_nm)} nm` : ""}</option>)}
          </select>
        </label>
        <label>Distance (nm) <span className="hint">(blank = the course&apos;s)</span><input name="distance_nm" inputMode="decimal" defaultValue={race?.distance_nm ?? ""} /></label>
        <label>Course name as sailed <span className="hint">(optional)</span><input name="course_name" defaultValue={race?.course_name ?? ""} /></label>
        <label>Start
          <select name="start_type" defaultValue={race?.start_type ?? "class"}>
            <option value="class">By class (one gun per class)</option>
            <option value="pursuit">Pursuit (each boat its own time)</option>
          </select>
        </label>
        {race && (
          <label>Status
            <select name="status" defaultValue={race.status}>
              <option value="scheduled">Scheduled</option><option value="sailed">Sailed (counts in results)</option><option value="abandoned">Abandoned (doesn&apos;t count)</option>
            </select>
          </label>
        )}
      </div>
      <fieldset>
        <legend>Class start times</legend>
        <p className="small muted" style={{ marginTop: 0 }}>For a class start. Leave blank for a pursuit race.</p>
        <div className="grid">
          {d.classes.map((c) => <label key={c.id}>{c.name}<input name={`start_${c.id}`} placeholder="18:05:00" defaultValue={formatTime(parseTime(startOf(c.id)))} /></label>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>Pursuit settings <span className="hint">(blank = the course&apos;s)</span></legend>
        <div className="grid">
          <label>Reference rating<input name="pursuit_ref_rating" inputMode="numeric" defaultValue={race?.pursuit_ref_rating ?? ""} /></label>
          <label>Its start time<input name="pursuit_ref_time" placeholder="18:00:00" defaultValue={formatTime(parseTime(race?.pursuit_ref_time))} /></label>
        </div>
      </fieldset>
      <label>Notes<input name="notes" defaultValue={race?.notes ?? ""} /></label>
    </>
  );
}
