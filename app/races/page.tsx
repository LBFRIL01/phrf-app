import Link from "next/link";
import { getViewer } from "@/lib/auth";
import { canRunRaces, formatDate } from "@/lib/labels";
import { EVENT_STATUS_SHORT, RESULTS_LABEL, type RaceEvent, type Series } from "@/lib/races";
import { Notice } from "@/components/Notice";

export const dynamic = "force-dynamic";
export const metadata = { title: "Races" };

export default async function RacesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await getViewer();
  const [{ data: ev }, { data: se }] = await Promise.all([
    supabase.from("events").select("*").order("starts_on"),
    supabase.from("series").select("*").is("hidden_at", null).order("season", { ascending: false }).order("name"),
  ]);
  const events = (ev ?? []) as RaceEvent[];
  const series = (se ?? []) as Series[];
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = events.filter((e) => (e.ends_on ?? e.starts_on) >= today);
  const past = events.filter((e) => (e.ends_on ?? e.starts_on) < today).reverse();

  const list = (rows: RaceEvent[]) => (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Event</th><th className="hide-sm">Where</th><th>Status</th><th>Results</th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td>{formatDate(e.starts_on)}{e.ends_on && e.ends_on !== e.starts_on ? ` to ${formatDate(e.ends_on)}` : ""}</td>
              <td><Link href={`/races/${e.id}`}>{e.name}</Link>{series.find((s) => s.id === e.series_id) && <div className="small muted">{series.find((s) => s.id === e.series_id)!.name}</div>}</td>
              <td className="hide-sm">{e.venue}</td>
              <td><span className={`badge ${e.status === "open" ? "badge-rated" : ""}`}>{EVENT_STATUS_SHORT[e.status]}</span></td>
              <td>{e.results_status !== "hidden" ? <Link href={`/races/${e.id}#results`}>{RESULTS_LABEL[e.results_status]}</Link> : <span className="muted small">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <h1>Races</h1>
      <p>
        Regattas and race nights run by the club. Each one has its notices, entry list, and results once posted.{" "}
        <Link href="/start-times">Pursuit start times</Link> for every rated boat are always available.
      </p>
      {canRunRaces(profile?.role) && <p><Link className="button secondary" href="/race-office">Race office</Link></p>}

      <h2>Coming up</h2>
      {upcoming.length ? list(upcoming) : <p className="muted">Nothing scheduled yet.</p>}

      {series.length > 0 && (
        <>
          <h2>Series</h2>
          <ul>
            {series.map((s) => <li key={s.id}><Link href={`/races/series/${s.id}`}>{s.name}</Link>{s.season ? ` (${s.season})` : ""}</li>)}
          </ul>
        </>
      )}

      {past.length > 0 && (<><h2>Past events</h2>{list(past)}</>)}
    </>
  );
}
