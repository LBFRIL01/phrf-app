import Link from "next/link";
import { notFound } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { formatDate } from "@/lib/labels";
import { eventResults, loadEvent, pts, type RaceEvent, type Series } from "@/lib/races";
import { discardCount, scoreSeries, type SeriesCell } from "@/lib/scoring";

export const dynamic = "force-dynamic";
export const metadata = { title: "Series" };

// Season standings: every sailed race of every event in the series, per class
// (classes with the same name are combined). Boats are matched across events
// by their boat record, or by sail number when they have none.
export default async function SeriesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await getViewer();
  const { data: s } = await supabase.from("series").select("*").eq("id", id).maybeSingle();
  if (!s) notFound();
  const series = s as Series;
  const { data: ev } = await supabase.from("events").select("*").eq("series_id", id).order("starts_on");
  const events = ((ev ?? []) as RaceEvent[]).filter((e) => e.results_status !== "hidden");
  const loaded = (await Promise.all(events.map((e) => loadEvent(supabase, e.id)))).filter((x) => x != null);

  type Comp = { key: string; label: string; skipper: string };
  type Group = { comps: Map<string, Comp>; races: { id: string; label: string; cells: Map<string, SeriesCell> }[] };
  const byClass = new Map<string, Group>();
  for (const d of loaded) {
    for (const cr of eventResults(d)) {
      const cname = cr.cls?.name ?? "Unclassed";
      const g: Group = byClass.get(cname) ?? { comps: new Map(), races: [] };
      byClass.set(cname, g);
      const keyOf = new Map(cr.entries.map((en) => [en.id, en.boat_id ?? `sail:${(en.sail_number ?? en.boat_name ?? en.id).toUpperCase().replace(/[\s-]/g, "")}`]));
      for (const en of cr.entries) {
        g.comps.set(keyOf.get(en.id)!, { key: keyOf.get(en.id)!, label: [en.sail_number, en.boat_name].filter(Boolean).join(" "), skipper: en.skipper_name });
      }
      for (const r of cr.races) {
        const cells = new Map<string, SeriesCell>();
        for (const [entryId, row] of r.rows) cells.set(keyOf.get(entryId)!, { points: row.points, code: row.code, discardable: row.discardable });
        g.races.push({ id: r.race.id, label: `${formatDate(r.race.sailed_on ?? d.event.starts_on)} R${r.race.number}`, cells });
      }
    }
  }

  return (
    <>
      <p className="small"><Link href="/races">← All races</Link></p>
      <h1>{series.name}{series.season ? ` (${series.season})` : ""}</h1>
      {series.description && <p style={{ whiteSpace: "pre-wrap" }}>{series.description}</p>}
      <p className="small muted">
        Events: {events.map((e, i) => <span key={e.id}>{i > 0 && ", "}<Link href={`/races/${e.id}`}>{e.name}</Link></span>)}
        {events.length === 0 && "none with posted results yet"}.
        {" "}Low Point scoring; a boat that missed a race scores the number of boats in its class plus one.
        {series.discard_rule && ` Discards once ${series.discard_rule} races are sailed.`}
      </p>
      {[...byClass.entries()].map(([cname, g]) => {
        const comps = [...g.comps.values()];
        // In a season series a missing boat counts as DNC: class size + 1.
        const dnf = comps.length + 1;
        const races = g.races.map((r) => ({ id: r.id, cells: new Map([...r.cells].map(([k, c]) => [k, c.code === "DNC" ? { ...c, points: dnf } : c])) }));
        const rows = scoreSeries(comps.map((c) => c.key), races, dnf, series.discard_rule);
        const n = discardCount(series.discard_rule, races.length);
        return (
          <section key={cname}>
            <h2>{cname}</h2>
            {n > 0 && <p className="small muted">{n} discard{n === 1 ? "" : "s"}.</p>}
            <div className="table-wrap">
              <table>
                <thead><tr><th className="num">Place</th><th>Boat</th><th className="hide-sm">Skipper</th>{g.races.map((r) => <th key={r.id} className="num small">{r.label}</th>)}<th className="num">Net</th></tr></thead>
                <tbody>
                  {rows.map((row) => {
                    const c = g.comps.get(row.key)!;
                    return (
                      <tr key={row.key}>
                        <td className="num"><strong>{row.rank}</strong></td>
                        <td>{c.label}</td>
                        <td className="hide-sm">{c.skipper}</td>
                        {row.cells.map((x, i) => { const t = `${pts(x.points)}${x.code ? ` ${x.code}` : ""}`; return <td key={i} className="num">{x.discarded ? `(${t})` : t}</td>; })}
                        <td className="num"><strong>{pts(row.net)}</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
