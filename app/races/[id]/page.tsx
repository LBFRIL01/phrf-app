import Link from "next/link";
import { notFound } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { canRunRaces, formatDate, formatDateTime } from "@/lib/labels";
import {
  EVENT_STATUS_SHORT, NOTICE_KIND_LABEL, PROTEST_KIND_LABEL, PROTEST_STATUS_LABEL, RESULTS_LABEL, entryTitle, eventResults,
  loadEvent, pgTime, raceSetupFor, type EntryDetails, type Notice as BoardNotice, type Volunteer,
} from "@/lib/races";
import { METHOD_LABEL, formatTime, pursuitStart } from "@/lib/scoring";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { EventResults } from "@/components/EventResults";
import { saveMyEntryDetails, volunteer, withdrawMyEntry } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Event" };

interface Hearing { id: string; race_number: number | null; kind: string; protestor: string | null; protestees: string | null; status: string; hearing_at: string | null; hearing_place: string | null; decision: string | null }

export default async function EventPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await getViewer();
  const d = await loadEvent(supabase, id);
  if (!d) notFound();
  const { event: e } = d;
  const ro = canRunRaces(profile?.role);
  const [{ data: n }, { data: v }, { data: h }, { data: mine }] = await Promise.all([
    supabase.from("event_notices").select("*").eq("event_id", id).is("hidden_at", null).order("posted_at", { ascending: false }),
    supabase.from("event_volunteers").select("*").eq("event_id", id).is("hidden_at", null).order("job"),
    supabase.rpc("public_hearings", { p_event: id }),
    profile ? supabase.from("entry_details").select("*").in("entry_id", d.entries.map((x) => x.id)) : Promise.resolve({ data: [] }),
  ]);
  const notices = (n ?? []) as BoardNotice[];
  const vols = (v ?? []) as Volunteer[];
  const hearings = (h ?? []) as Hearing[];
  const myDetails = (mine ?? []) as EntryDetails[];
  // entries this person can manage (as entrant) - race officers see all details, so only count their own
  const myEntries = d.entries.filter((x) => x.status === "entered" && (x.entered_by === profile?.id || (!ro && myDetails.some((m) => m.entry_id === x.id))));
  const active = d.entries.filter((x) => x.status === "entered");
  const showResults = e.results_status !== "hidden" || ro;
  const results = showResults ? eventResults(d) : [];
  const today = new Date().toISOString().slice(0, 10);
  const canEnter = e.status === "open" && (!e.entry_closes_on || today <= e.entry_closes_on);
  const className = (cid: string | null) => d.classes.find((c) => c.id === cid)?.name ?? "";

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <p className="small"><Link href="/races">← All races</Link>{ro && <> · <Link href={`/race-office/events/${id}`}>Open in race office</Link></>}</p>
      <h1>{e.name}</h1>
      <p>
        <span className={`badge ${e.status === "open" ? "badge-rated" : ""}`}>{EVENT_STATUS_SHORT[e.status]}</span>{" "}
        {formatDate(e.starts_on)}{e.ends_on && e.ends_on !== e.starts_on ? ` to ${formatDate(e.ends_on)}` : ""}
        {e.venue ? ` · ${e.venue}` : ""}
      </p>
      {e.status === "draft" && <p className="notice warn">This is a draft. Only race officers can see it until its status is changed.</p>}

      <div className="two-col">
        <div>
          {e.description && <p style={{ whiteSpace: "pre-wrap" }}>{e.description}</p>}
          <dl className="facts card">
            {e.host_club && (<><dt>Host</dt><dd>{e.host_club}</dd></>)}
            {e.organizing_authority && (<><dt>Organizing authority</dt><dd>{e.organizing_authority}</dd></>)}
            {e.race_officers && (<><dt>Race officers</dt><dd style={{ whiteSpace: "pre-wrap" }}>{e.race_officers}</dd></>)}
            {e.contacts && (<><dt>Contact</dt><dd style={{ whiteSpace: "pre-wrap" }}>{e.contacts}</dd></>)}
            {e.entry_fee && (<><dt>Entry fee</dt><dd>{e.entry_fee}</dd></>)}
            {e.entry_closes_on && (<><dt>Entries close</dt><dd>{formatDate(e.entry_closes_on)}</dd></>)}
            <dt>Scoring</dt><dd>{METHOD_LABEL[e.scoring_method]}, Low Point (RRS Appendix A){e.discard_rule ? `, discards after ${e.discard_rule} races` : ""}</dd>
          </dl>
          <p className="row">
            {canEnter && <Link className="button" href={`/races/${id}/enter`}>Enter a boat</Link>}
            {e.status !== "draft" && <Link className="button secondary" href={`/races/${id}/protest`}>File a protest</Link>}
          </p>
        </div>
        <div>
          <h2 style={{ marginTop: 0 }}>Notice board</h2>
          {notices.length === 0 && <p className="muted small">Nothing posted yet.</p>}
          <ul className="plain stack">
            {notices.map((x) => (
              <li key={x.id} className="card" style={{ margin: 0 }}>
                <div className="small muted">{NOTICE_KIND_LABEL[x.kind] ?? x.kind} · posted {formatDateTime(x.posted_at)}</div>
                <strong>{x.url ? <a href={x.url}>{x.title}</a> : x.title}</strong>
                {x.body && <div className="small" style={{ whiteSpace: "pre-wrap" }}>{x.body}</div>}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {myEntries.length > 0 && (
        <>
          <h2>Your entries</h2>
          {myEntries.map((en) => {
            const det = myDetails.find((m) => m.entry_id === en.id);
            return (
              <div key={en.id} className="card">
                <strong>{entryTitle(en)}</strong> · {className(en.class_id) || "class to be assigned"} · rating {en.rating ?? "none"}
                {en.rating_note && <span className="badge badge-needs_info" style={{ marginLeft: 6 }}>{en.rating_note}</span>}
                {det && (
                  <details style={{ marginTop: 8 }}>
                    <summary className="small">Crew and contact details</summary>
                    <form action={saveMyEntryDetails} className="grid" style={{ marginTop: 8 }}>
                      <input type="hidden" name="event_id" value={id} />
                      <input type="hidden" name="entry_id" value={en.id} />
                      <label>Email<input name="email" type="email" defaultValue={det.email ?? ""} /></label>
                      <label>Phone<input name="phone" defaultValue={det.phone ?? ""} /></label>
                      <label>Emergency contact<input name="emergency_contact" defaultValue={det.emergency_contact ?? ""} /></label>
                      <label>Emergency phone<input name="emergency_phone" defaultValue={det.emergency_phone ?? ""} /></label>
                      <label style={{ gridColumn: "1 / -1" }}>Crew <span className="hint">(one per line)</span><textarea name="crew" defaultValue={det.crew ?? ""} /></label>
                      <label style={{ gridColumn: "1 / -1" }}>Notes for the race committee<input name="notes" defaultValue={det.notes ?? ""} /></label>
                      <div><SubmitButton>Save</SubmitButton></div>
                    </form>
                  </details>
                )}
                <form action={withdrawMyEntry} style={{ marginTop: 8 }}>
                  <input type="hidden" name="event_id" value={id} />
                  <input type="hidden" name="entry_id" value={en.id} />
                  <SubmitButton className="button secondary" confirm="Withdraw this entry?">Withdraw this entry</SubmitButton>
                </form>
              </div>
            );
          })}
        </>
      )}

      {d.races.length > 0 && (
        <>
          <h2>Races and start times</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Race</th><th>Date</th><th>Course</th><th>Starts</th></tr></thead>
              <tbody>
                {d.races.map((r) => {
                  const setup = raceSetupFor(d, r, null);
                  return (
                    <tr key={r.id}>
                      <td>{r.number}{r.status === "abandoned" && <span className="badge" style={{ marginLeft: 6 }}>Abandoned</span>}</td>
                      <td>{formatDate(r.sailed_on ?? e.starts_on)}</td>
                      <td>{r.course_name ?? d.courses.find((c) => c.id === r.course_id)?.name ?? ""}{setup.distanceNm ? ` · ${setup.distanceNm} nm` : ""}</td>
                      <td className="small">
                        {r.start_type === "pursuit" ? (
                          setup.pursuit ? (() => {
                            const list = active.filter((x) => x.rating != null)
                              .map((x) => ({ x, t: pursuitStart(x.rating!, setup.pursuit!) })).sort((a, b) => a.t - b.t);
                            return (
                              <details>
                                <summary>Pursuit start{list.length ? `, first boat ${formatTime(list[0].t)}` : ""}</summary>
                                <table><tbody>
                                  {list.map(({ x, t }) => <tr key={x.id}><td>{formatTime(t)}</td><td>{entryTitle(x)}</td><td className="num">{x.rating}</td></tr>)}
                                </tbody></table>
                              </details>
                            );
                          })()
                          : "Pursuit start (distance to be set)"
                        ) : (
                          d.starts.filter((s) => s.race_id === r.id).sort((a, b) => (pgTime(a.start_time) ?? 0) - (pgTime(b.start_time) ?? 0))
                            .map((s) => <div key={s.class_id}>{className(s.class_id)}: {formatTime(pgTime(s.start_time))}</div>)
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 id="entries">Entry list <span className="small muted">({active.length})</span></h2>
      {active.length === 0 ? <p className="muted">No entries yet.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Sail</th><th>Boat</th><th className="hide-sm">Design</th><th>Skipper</th><th>Class</th><th className="num">Rating</th></tr></thead>
            <tbody>
              {active.map((x) => (
                <tr key={x.id}>
                  <td>{x.sail_number}</td>
                  <td>{x.boat_name}</td>
                  <td className="hide-sm">{x.design}</td>
                  <td>{x.skipper_name}{x.club && <div className="small muted">{x.club}</div>}</td>
                  <td>{className(x.class_id)}</td>
                  <td className="num">{x.rating ?? "—"}{x.rating_note && e.require_rating && <div className="small muted">{x.rating_note}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 id="results">Results {e.results_status !== "hidden" && <span className={`badge ${e.results_status === "final" ? "badge-rated" : "badge-needs_info"}`}>{RESULTS_LABEL[e.results_status]}{e.results_posted_at ? `, posted ${formatDateTime(e.results_posted_at)}` : ""}</span>}</h2>
      {!showResults ? <p className="muted">Results will appear here once the race committee posts them.</p> : (
        <>
          {ro && e.results_status === "hidden" && <p className="notice warn">Only race officers can see these results until they are posted.</p>}
          <EventResults results={results} method={e.scoring_method} />
          {e.results_status !== "hidden" && <p className="small"><a href={`/races/${id}/results.csv`}>Download results (CSV)</a></p>}
        </>
      )}

      {hearings.length > 0 && (
        <>
          <h2>Protest hearings</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Race</th><th>Type</th><th>Protestor</th><th>Protestee</th><th>Hearing</th><th>Decision</th></tr></thead>
              <tbody>
                {hearings.map((x) => (
                  <tr key={x.id}>
                    <td>{x.race_number ?? ""}</td>
                    <td>{PROTEST_KIND_LABEL[x.kind] ?? x.kind}</td>
                    <td>{x.protestor}</td>
                    <td>{x.protestees}</td>
                    <td>{x.hearing_at ? `${formatDateTime(x.hearing_at)}${x.hearing_place ? `, ${x.hearing_place}` : ""}` : PROTEST_STATUS_LABEL[x.status]}</td>
                    <td className="small" style={{ whiteSpace: "pre-wrap" }}>{x.decision}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {vols.length > 0 && (
        <>
          <h2 id="volunteers">Race committee volunteers</h2>
          <p className="small muted">Help run the racing. Sign in and pick an open job.</p>
          <div className="table-wrap">
            <table>
              <tbody>
                {vols.map((x) => (
                  <tr key={x.id}>
                    <td>{x.job}</td>
                    <td>{x.volunteer_name || <span className="muted">Open</span>}</td>
                    <td>
                      {profile && !x.volunteer_name && !x.profile_id && (
                        <form action={volunteer}><input type="hidden" name="event_id" value={id} /><input type="hidden" name="slot_id" value={x.id} /><input type="hidden" name="join" value="1" /><SubmitButton className="button secondary">Sign me up</SubmitButton></form>
                      )}
                      {profile && x.profile_id === profile.id && (
                        <form action={volunteer}><input type="hidden" name="event_id" value={id} /><input type="hidden" name="slot_id" value={x.id} /><input type="hidden" name="join" value="0" /><SubmitButton className="button secondary">Drop this job</SubmitButton></form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!profile && <p className="small"><Link href={`/login?next=/races/${id}`}>Sign in</Link> to volunteer.</p>}
        </>
      )}
    </>
  );
}
