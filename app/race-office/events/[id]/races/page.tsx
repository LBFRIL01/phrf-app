import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRaceOfficer } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/labels";
import { RESULTS_LABEL, eventResults, loadEvent } from "@/lib/races";
import { Notice } from "@/components/Notice";
import { OfficeNav } from "@/components/OfficeNav";
import { SubmitButton } from "@/components/SubmitButton";
import { EventResults } from "@/components/EventResults";
import { RaceSetupFields } from "@/components/RaceSetupFields";
import { saveRace, setResults } from "../../../actions";

export const metadata = { title: "Races and scoring" };

export default async function RacesOffice({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer(`/race-office/events/${id}/races`);
  const d = await loadEvent(supabase, id);
  if (!d) notFound();
  const e = d.event;
  const results = eventResults(d);
  const next = (d.races.at(-1)?.number ?? 0) + 1;

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <OfficeNav event={e} current="/races" />
      <div className="table-wrap">
        <table>
          <thead><tr><th>Race</th><th>Date</th><th>Course</th><th>Start</th><th>Status</th><th className="num">Finishes</th></tr></thead>
          <tbody>
            {d.races.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/race-office/events/${id}/races/${r.id}`}>Race {r.number}</Link></td>
                <td>{formatDate(r.sailed_on ?? e.starts_on)}</td>
                <td>{r.course_name ?? ""}{r.distance_nm ? ` · ${Number(r.distance_nm)} nm` : ""}</td>
                <td>{r.start_type === "pursuit" ? "Pursuit" : "By class"}</td>
                <td><span className="badge">{r.status === "sailed" ? "Sailed" : r.status === "abandoned" ? "Abandoned" : "Scheduled"}</span></td>
                <td className="num">{d.finishes.filter((f) => f.race_id === r.id).length}</td>
              </tr>
            ))}
            {d.races.length === 0 && <tr><td colSpan={6} className="muted">No races yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <details className="card" style={{ marginTop: 12 }} open={d.races.length === 0}>
        <summary><strong>Add race {next}</strong></summary>
        <form action={saveRace} className="stack" style={{ marginTop: 10 }}>
          <input type="hidden" name="event_id" value={id} />
          <RaceSetupFields d={d} number={next} />
          <SubmitButton>Add race</SubmitButton>
        </form>
      </details>

      <h2>Results</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          Now: <strong>{RESULTS_LABEL[e.results_status]}</strong>{e.results_posted_at && e.results_status !== "hidden" ? `, posted ${formatDateTime(e.results_posted_at)}` : ""}.
          Results update by themselves as you change scores; posting makes them public on the event page.
        </p>
        <div className="row">
          {(["provisional", "final", "hidden"] as const).filter((x) => x !== e.results_status).map((x) => (
            <form key={x} action={setResults}>
              <input type="hidden" name="event_id" value={id} /><input type="hidden" name="status" value={x} />
              <SubmitButton className={x === "hidden" ? "button secondary" : "button"}>
                {x === "provisional" ? "Post as provisional" : x === "final" ? "Post as final" : "Take results down"}
              </SubmitButton>
            </form>
          ))}
          <a className="button secondary" href={`/races/${id}/results.csv`}>Download (CSV)</a>
        </div>
      </div>
      <EventResults results={results} method={e.scoring_method} showProblems />
    </>
  );
}
