import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRaceOfficer } from "@/lib/auth";
import { entryTitle, eventResults, loadEvent, pts, type Protest } from "@/lib/races";
import { CODES, CODE_LIST, formatDuration, formatTime, parseTime } from "@/lib/scoring";
import { Notice } from "@/components/Notice";
import { OfficeNav } from "@/components/OfficeNav";
import { SubmitButton } from "@/components/SubmitButton";
import { RaceSetupFields } from "@/components/RaceSetupFields";
import { FinishRecorder } from "@/components/FinishRecorder";
import { saveFinish, saveRace } from "../../../../actions";

export const metadata = { title: "Race" };

export default async function RacePage({ params, searchParams }: {
  params: Promise<{ id: string; raceId: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id, raceId } = await params;
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer(`/race-office/events/${id}/races/${raceId}`);
  const d = await loadEvent(supabase, id);
  const race = d?.races.find((r) => r.id === raceId);
  if (!d || !race) notFound();
  const { data: pr } = await supabase.from("protests").select("*").eq("event_id", id).order("filed_at");
  const protests = (pr ?? []) as Protest[];
  const active = d.entries.filter((x) => x.status === "entered");
  // score this race as if it were sailed, so the preview shows while recording
  const preview = eventResults({ ...d, races: d.races.map((r) => (r.id === raceId ? { ...r, status: "sailed" as const } : r)) });
  const finishes = new Map(d.finishes.filter((f) => f.race_id === raceId).map((f) => [f.entry_id, f]));
  const className = (cid: string | null) => d.classes.find((c) => c.id === cid)?.name ?? "No class";

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <OfficeNav event={d.event} current="/races" />
      <h2 style={{ marginTop: 0 }}>Race {race.number}{race.status === "abandoned" ? " (abandoned)" : ""}</h2>

      <details className="card">
        <summary><strong>Race setup</strong>: {race.course_name ?? "course not set"}{race.distance_nm ? `, ${Number(race.distance_nm)} nm` : ""}, {race.start_type === "pursuit" ? "pursuit start" : "class starts"}</summary>
        <form action={saveRace} className="stack" style={{ marginTop: 10 }}>
          <input type="hidden" name="event_id" value={id} />
          <input type="hidden" name="id" value={race.id} />
          <RaceSetupFields d={d} race={race} number={race.number} />
          <SubmitButton>Save race</SubmitButton>
        </form>
      </details>

      <h3>Record finishes</h3>
      <FinishRecorder raceId={raceId} options={active.map((x) => ({ id: x.id, label: `${entryTitle(x)}${finishes.get(x.id)?.finish_time ? ` (has ${finishes.get(x.id)!.finish_time})` : ""}` }))} />

      <h3 id="finishes">Scores</h3>
      <p className="small muted">
        Type a finish time, or pick a code for a boat that didn&apos;t finish. A boat with nothing here scores DNC. RDG needs the
        points the protest committee gave (leave blank for its average); DPI adds points; SCP and ZFP add a percent of the DNF
        score (20% if blank). Every change is kept in the record with who made it.
      </p>
      <div className="stack">
        {active.map((x) => {
          const f = finishes.get(x.id);
          const row = preview.flatMap((c) => c.races).find((r) => r.race.id === raceId)?.rows.get(x.id);
          return (
            <form key={x.id} action={saveFinish} className="card row" style={{ margin: 0 }}>
              <input type="hidden" name="event_id" value={id} />
              <input type="hidden" name="race_id" value={raceId} />
              <input type="hidden" name="entry_id" value={x.id} />
              <div style={{ flex: "1 1 180px" }}>
                <strong>{entryTitle(x)}</strong>
                <div className="small muted">{className(x.class_id)} · rating {x.rating ?? "none"}</div>
                {row && (
                  <div className="small">
                    {row.start != null && <>Start {formatTime(row.start)} · </>}
                    {row.elapsed != null && <>Elapsed {formatDuration(row.elapsed)} · </>}
                    {row.corrected != null && <>Corrected {formatDuration(row.corrected)} · </>}
                    <strong>{pts(row.points)} pts{row.code ? ` ${row.code}` : ""}</strong>
                    {row.problem && <span className="badge badge-needs_info" style={{ marginLeft: 6 }}>{row.problem}</span>}
                  </div>
                )}
              </div>
              <label style={{ flex: "0 1 110px" }}>Finish<input name="finish_time" defaultValue={formatTime(parseTime(f?.finish_time))} placeholder="19:02:30" /></label>
              <label style={{ flex: "0 1 110px" }}>Code
                <select name="code" defaultValue={f?.code ?? ""}>
                  <option value="">—</option>
                  {CODE_LIST.map((c) => <option key={c} value={c} title={CODES[c]}>{c}</option>)}
                </select>
              </label>
              <label style={{ flex: "0 1 80px" }}>Points<input name="points_override" inputMode="decimal" defaultValue={f?.points_override ?? ""} /></label>
              <label style={{ flex: "0 1 70px" }}>%<input name="penalty_pct" inputMode="decimal" defaultValue={f?.penalty_pct ?? ""} /></label>
              {protests.length > 0 && (
                <label style={{ flex: "0 1 150px" }}>From protest
                  <select name="protest_id" defaultValue={f?.protest_id ?? ""}>
                    <option value="">—</option>
                    {protests.map((p, i) => <option key={p.id} value={p.id}>#{i + 1} {p.protestees ?? p.kind}</option>)}
                  </select>
                </label>
              )}
              <label style={{ flex: "1 1 140px" }}>Note<input name="note" defaultValue={f?.note ?? ""} /></label>
              <SubmitButton className="button secondary">Save</SubmitButton>
            </form>
          );
        })}
        {active.length === 0 && <p className="muted">No boats entered yet. Add entries on the <Link href={`/race-office/events/${id}/entries`}>Entries</Link> tab.</p>}
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>
        Recording a finish marks the race as sailed, so it counts in the results. Mark it abandoned in the race setup if it
        shouldn&apos;t count.
      </p>
    </>
  );
}
