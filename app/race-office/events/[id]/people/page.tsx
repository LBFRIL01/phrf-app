import { notFound } from "next/navigation";
import { requireRaceOfficer } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";
import { VOLUNTEER_JOBS, entryTitle, type Entry, type RaceEvent, type Volunteer } from "@/lib/races";
import { Notice } from "@/components/Notice";
import { OfficeNav } from "@/components/OfficeNav";
import { SubmitButton } from "@/components/SubmitButton";
import { hideVolunteer, saveVolunteer } from "../../../actions";

export const metadata = { title: "Volunteers and record" };

const ACTION_LABEL: Record<string, string> = {
  entered: "Entry added", entry_withdrawn: "Entry withdrawn", entry_entered: "Entry reinstated", ratings_refreshed: "Ratings taken again",
  finish_recorded: "Score recorded", finish_changed: "Score changed", results_hidden: "Results taken down",
  results_provisional: "Results posted (provisional)", results_final: "Results posted (final)", protest_filed: "Protest filed",
  volunteered: "Volunteer signed up", volunteer_dropped: "Volunteer dropped out",
};

export default async function PeoplePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer(`/race-office/events/${id}/people`);
  const [{ data: ev }, { data: vo }, { data: ac }, { data: en }] = await Promise.all([
    supabase.from("events").select("*").eq("id", id).maybeSingle(),
    supabase.from("event_volunteers").select("*").eq("event_id", id).is("hidden_at", null).order("job"),
    supabase.from("activity").select("*, profiles(full_name, email)").eq("event_id", id).order("at", { ascending: false }).limit(300),
    supabase.from("event_entries").select("*").eq("event_id", id),
  ]);
  if (!ev) notFound();
  const e = ev as RaceEvent;
  const vols = (vo ?? []) as Volunteer[];
  const entries = (en ?? []) as Entry[];
  const log = (ac ?? []) as { id: number; at: string; action: string; details: Record<string, unknown>; profiles: { full_name: string; email: string } | null }[];
  const describe = (d: Record<string, unknown>) => {
    const en = entries.find((x) => x.id === d.entry);
    const parts: string[] = [];
    if (en) parts.push(entryTitle(en));
    const fmt = (v: unknown) => { const o = v as { time?: string; code?: string; points?: number } | null; return o ? [o.time, o.code, o.points != null ? `${o.points} pts` : ""].filter(Boolean).join(" ") || "blank" : ""; };
    if (d.before) parts.push(`${fmt(d.before)} → ${fmt(d.after)}`);
    else if (d.after) parts.push(fmt(d.after));
    if (d.note) parts.push(`"${d.note}"`);
    if (d.job) parts.push(String(d.job));
    if (d.late) parts.push("filed late");
    return parts.join(" · ");
  };

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <OfficeNav event={e} current="/people" />
      <h2 style={{ marginTop: 0 }}>Race committee jobs</h2>
      <p className="small muted">Open jobs (no name) show on the public event page so people can sign themselves up. Record hours afterwards for the season tally.</p>
      <div className="stack">
        {vols.map((v) => (
          <div key={v.id} className="card row" style={{ margin: 0 }}>
            <form action={saveVolunteer} className="row" style={{ flex: "1 1 auto" }}>
              <input type="hidden" name="event_id" value={id} /><input type="hidden" name="id" value={v.id} />
              <label style={{ flex: "1 1 150px" }}>Job<input name="job" defaultValue={v.job} list="jobs" required /></label>
              <label style={{ flex: "1 1 150px" }}>Volunteer<input name="volunteer_name" defaultValue={v.volunteer_name ?? ""} placeholder="Open" /></label>
              <label style={{ flex: "0 1 80px" }}>Hours<input name="hours" inputMode="decimal" defaultValue={v.hours ?? ""} /></label>
              <label style={{ flex: "1 1 150px" }}>Notes<input name="notes" defaultValue={v.notes ?? ""} /></label>
              <SubmitButton className="button secondary">Save</SubmitButton>
            </form>
            <form action={hideVolunteer}>
              <input type="hidden" name="event_id" value={id} /><input type="hidden" name="id" value={v.id} />
              <SubmitButton className="button secondary" confirm="Remove this job?">Remove</SubmitButton>
            </form>
          </div>
        ))}
      </div>
      <datalist id="jobs">{VOLUNTEER_JOBS.map((j) => <option key={j} value={j} />)}</datalist>
      <form action={saveVolunteer} className="card row" style={{ marginTop: 8 }}>
        <input type="hidden" name="event_id" value={id} />
        <label style={{ flex: "1 1 150px" }}>New job *<input name="job" list="jobs" required placeholder="Mark boat" /></label>
        <label style={{ flex: "1 1 150px" }}>Volunteer <span className="hint">(blank = open)</span><input name="volunteer_name" /></label>
        <SubmitButton>Add job</SubmitButton>
      </form>

      <h2>Record</h2>
      <p className="small muted">Every entry, score change and posting for this event, newest first.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
          <tbody>
            {log.map((a) => (
              <tr key={a.id}>
                <td className="small">{formatDateTime(a.at)}</td>
                <td className="small">{a.profiles?.full_name || a.profiles?.email}</td>
                <td>{ACTION_LABEL[a.action] ?? a.action}</td>
                <td className="small">{describe(a.details)}</td>
              </tr>
            ))}
            {log.length === 0 && <tr><td colSpan={4} className="muted">Nothing yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
