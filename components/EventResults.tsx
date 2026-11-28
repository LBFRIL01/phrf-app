import { entryTitle, pts, type ClassResults } from "@/lib/races";
import { formatDuration, formatTime, METHOD_LABEL, type ScoringMethod } from "@/lib/scoring";

/** Series standings per class, with each race's details underneath. */
export function EventResults({ results, method, showProblems = false }: { results: ClassResults[]; method: ScoringMethod; showProblems?: boolean }) {
  const any = results.some((r) => r.races.length > 0);
  if (!any) return <p className="muted">No races scored yet.</p>;
  return (
    <>
      {results.map((cr) => (
        <section key={cr.cls?.id ?? "none"} style={{ marginBottom: 24 }}>
          <h3>{cr.cls?.name ?? "Not yet in a class"} <span className="small muted">({cr.entries.length} boat{cr.entries.length === 1 ? "" : "s"})</span></h3>
          {cr.discards > 0 && <p className="small muted">{cr.discards} discard{cr.discards === 1 ? "" : "s"}: scores in brackets don&apos;t count.</p>}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="num">Place</th><th>Boat</th><th className="hide-sm">Skipper</th><th className="num">Rating</th>
                  {cr.races.map((r) => <th key={r.race.id} className="num">R{r.race.number}</th>)}
                  <th className="num">Net</th><th className="num hide-sm">Total</th>
                </tr>
              </thead>
              <tbody>
                {cr.series.map((row) => {
                  const en = cr.entries.find((e) => e.id === row.key)!;
                  return (
                    <tr key={row.key}>
                      <td className="num"><strong>{row.rank}</strong>{row.tieNote && <div className="small muted" title={row.tieNote}>tie</div>}</td>
                      <td>{entryTitle(en)}<div className="small muted show-sm">{en.skipper_name}</div></td>
                      <td className="hide-sm">{en.skipper_name}</td>
                      <td className="num">{en.rating ?? "—"}</td>
                      {row.cells.map((c, i) => {
                        const label = `${pts(c.points)}${c.code ? ` ${c.code}` : ""}`;
                        return <td key={i} className="num">{c.discarded ? `(${label})` : label}</td>;
                      })}
                      <td className="num"><strong>{pts(row.net)}</strong></td>
                      <td className="num hide-sm">{pts(row.total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {cr.races.map(({ race, rows }) => (
            <details key={race.id} style={{ marginTop: 8 }}>
              <summary className="small">
                Race {race.number} details{race.course_name ? ` · course ${race.course_name}` : ""}
                {race.start_type === "pursuit" ? " · pursuit start" : ""} · {race.start_type === "pursuit" ? "finish order" : METHOD_LABEL[method].toLowerCase()}
              </summary>
              <div className="table-wrap">
                <table>
                  <thead><tr><th className="num">Place</th><th>Boat</th><th className="num">Start</th><th className="num">Finish</th><th className="num">Elapsed</th><th className="num">Corrected</th><th className="num">Points</th></tr></thead>
                  <tbody>
                    {[...rows.values()].map((r) => {
                      const en = cr.entries.find((e) => e.id === r.entryId)!;
                      return (
                        <tr key={r.entryId}>
                          <td className="num">{r.place ?? ""}</td>
                          <td>{entryTitle(en)}{showProblems && r.problem && <div className="small notice warn" style={{ margin: 0, padding: "2px 6px" }}>{r.problem}</div>}</td>
                          <td className="num">{formatTime(r.start)}</td>
                          <td className="num">{formatTime(r.finish)}</td>
                          <td className="num">{formatDuration(r.elapsed)}</td>
                          <td className="num">{formatDuration(r.corrected)}</td>
                          <td className="num">{pts(r.points)}{r.code ? ` ${r.code}` : ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </section>
      ))}
    </>
  );
}
