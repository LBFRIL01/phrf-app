import Link from "next/link";
import { requireRaceOfficer } from "@/lib/auth";
import { formatDate } from "@/lib/labels";
import { EVENT_STATUS_SHORT, RESULTS_LABEL, type RaceEvent, type Series } from "@/lib/races";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { saveEvent, saveSeries } from "./actions";

export const metadata = { title: "Race office" };

export default async function RaceOffice({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer("/race-office");
  const [{ data: ev }, { data: se }, { data: counts }] = await Promise.all([
    supabase.from("events").select("*").order("starts_on", { ascending: false }),
    supabase.from("series").select("*").order("season", { ascending: false }).order("name"),
    supabase.from("event_entries").select("event_id").eq("status", "entered"),
  ]);
  const events = (ev ?? []) as RaceEvent[];
  const series = (se ?? []) as Series[];
  const n = (id: string) => ((counts ?? []) as { event_id: string }[]).filter((c) => c.event_id === id).length;

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <h1>Race office</h1>
      <p>
        Set up regattas and race nights, take entries, record finishes and post results. Ratings come straight from the PHRF
        records. <Link href="/race-office/courses">Course library</Link> · <Link href="/start-times">Pursuit start times</Link>
      </p>

      <h2>Events</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Event</th><th>Status</th><th className="num">Entries</th><th>Results</th></tr></thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td>{formatDate(e.starts_on)}</td>
                <td><Link href={`/race-office/events/${e.id}`}>{e.name}</Link>{e.series_id && <div className="small muted">{series.find((s) => s.id === e.series_id)?.name}</div>}</td>
                <td><span className="badge">{EVENT_STATUS_SHORT[e.status]}</span></td>
                <td className="num">{n(e.id)}</td>
                <td className="small">{RESULTS_LABEL[e.results_status]}</td>
              </tr>
            ))}
            {events.length === 0 && <tr><td colSpan={5} className="muted">No events yet. Add the first one below.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>New event</h2>
        <form action={saveEvent} className="grid">
          <label style={{ gridColumn: "span 2" }}>Name *<input name="name" required placeholder="Wednesday Night Series, Race 1" /></label>
          <label>First day *<input name="starts_on" type="date" required /></label>
          <label>Last day<input name="ends_on" type="date" /></label>
          <label>Series
            <select name="series_id" defaultValue=""><option value="">None</option>{series.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label>Venue<input name="venue" placeholder="Corpus Christi Bay" /></label>
          <label>Host club<input name="host_club" defaultValue="Bay Yacht Club" /></label>
          <label>Entries close<input name="entry_closes_on" type="date" /></label>
          <div style={{ alignSelf: "end" }}><SubmitButton>Create event</SubmitButton></div>
        </form>
        <p className="small muted">It starts as a draft that only race officers can see. You can copy details from the Notice of Race on the next page.</p>
      </div>

      <h2>Series</h2>
      <p className="small muted">A series combines the results of several events (for example a season of Wednesday nights).</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Season</th><th>Discards after</th><th></th></tr></thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.id}>
                <td><Link href={`/races/series/${s.id}`}>{s.name}</Link></td>
                <td>{s.season}</td>
                <td>{s.discard_rule || "no discards"}</td>
                <td>
                  <details>
                    <summary className="small">Edit</summary>
                    <form action={saveSeries} className="stack" style={{ minWidth: 240 }}>
                      <input type="hidden" name="id" value={s.id} />
                      <label>Name<input name="name" defaultValue={s.name} required /></label>
                      <label>Season<input name="season" inputMode="numeric" defaultValue={s.season ?? ""} /></label>
                      <label>Discards <span className="hint">(e.g. 4,8)</span><input name="discard_rule" defaultValue={s.discard_rule} /></label>
                      <label>Description<textarea name="description" defaultValue={s.description ?? ""} /></label>
                      <SubmitButton>Save</SubmitButton>
                    </form>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form action={saveSeries} className="card row" style={{ marginTop: 12 }}>
        <label style={{ flex: "2 1 220px" }}>New series *<input name="name" required placeholder="2027 Wednesday Night Series" /></label>
        <label style={{ flex: "0 1 100px" }}>Season<input name="season" inputMode="numeric" defaultValue={new Date().getFullYear() + 1} /></label>
        <label style={{ flex: "0 1 140px" }}>Discards after<input name="discard_rule" placeholder="4,8" /></label>
        <SubmitButton>Add series</SubmitButton>
      </form>
    </>
  );
}
