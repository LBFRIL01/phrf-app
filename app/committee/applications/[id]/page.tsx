import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { TYPE_LABEL, boatTitle, formatDate, formatDateTime, hasRole, ratingLabel } from "@/lib/labels";
import { summarizeVotes } from "@/lib/voting";
import { matchStandard, suggestedRating, type StandardRating } from "@/lib/standard";
import type { Application, Boat, Owner, Rating, Settings, Vote } from "@/lib/types";
import { SailNumber, StatusBadge } from "@/components/StatusBadge";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { AttachmentList } from "@/components/AttachmentList";
import { AttachmentUploader } from "@/components/AttachmentUploader";
import { DetailsView } from "@/components/DetailsView";
import {
  addComment, castVote, finalize, removeVote, reopen, setProvisional, setStatus, toggleAttachment, toggleComment, updateApplicationInfo,
} from "../../actions";
import { addItem } from "../../meetings/actions";

export const metadata = { title: "Review application" };

type Person = { full_name: string; email: string } | null;

const BOAT_COMPARE: [keyof Boat, string][] = [
  ["name", "Name"], ["make", "Builder"], ["model", "Model"], ["year", "Year"], ["hull_number", "Hull #"],
  ["loa_ft", "LOA"], ["lwl_ft", "LWL"], ["beam_ft", "Beam"], ["draft_ft", "Draft"], ["displacement_lb", "Displacement"], ["home_port", "Home port"],
];

export default async function ReviewApplication({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await requireRole("committee", `/committee/applications/${id}`);
  const isChair = hasRole(profile.role, "chair");

  const { data } = await supabase.from("applications").select("*, boats(*), owners(*)").eq("id", id).maybeSingle();
  if (!data) notFound();
  const app = data as Application & { boats: Boat; owners: Owner | null };
  const boat = app.boats;

  const [votesRes, commentsRes, settingsRes, ratingsRes, activityRes, standardRes, agendaRes, meetingsRes] = await Promise.all([
    supabase.from("votes").select("*, profiles(full_name, email)").eq("application_id", id).order("created_at"),
    supabase.from("comments").select("*, profiles(full_name, email)").eq("application_id", id).order("created_at"),
    supabase.from("settings").select("*").eq("id", 1).single(),
    supabase.from("ratings").select("*").eq("boat_id", boat.id).order("created_at", { ascending: false }),
    supabase.from("activity").select("*, profiles(full_name, email)").eq("application_id", id).order("at", { ascending: false }),
    supabase.from("standard_ratings").select("id, design, rating, notes").is("hidden_at", null).limit(5000),
    supabase.from("meeting_items").select("id, meetings(id, title, meets_at, status)").eq("application_id", id).is("removed_at", null),
    supabase.from("meetings").select("id, title, meets_at").in("status", ["planned", "open"]).order("meets_at").limit(20),
  ]);
  const agendaItems = (agendaRes.data ?? []) as unknown as { id: string; meetings: { id: string; title: string; meets_at: string; status: string } }[];
  const openMeetings = ((meetingsRes.data ?? []) as { id: string; title: string; meets_at: string }[])
    .filter((m) => !agendaItems.some((i) => i.meetings.id === m.id));
  const votes = (votesRes.data ?? []) as (Vote & { profiles: Person })[];
  const comments = (commentsRes.data ?? []) as { id: string; author_id: string; body: string; created_at: string; hidden_at: string | null; profiles: Person }[];
  const settings = settingsRes.data as Settings;
  const boatRatings = (ratingsRes.data ?? []) as Rating[];
  const activity = (activityRes.data ?? []) as { id: number; at: string; action: string; details: Record<string, unknown>; profiles: Person }[];

  let sisters: { rating: number; configuration: string; boats: Pick<Boat, "id" | "name" | "sail_number" | "year"> }[] = [];
  if (boat.model) {
    const { data: s } = await supabase.from("ratings")
      .select("rating, configuration, boats!inner(id, name, sail_number, year, model)")
      .is("withdrawn_at", null).ilike("boats.model", boat.model).neq("boat_id", boat.id).limit(20);
    sisters = (s ?? []) as unknown as typeof sisters;
  }

  const summary = summarizeVotes(votes, settings?.quorum ?? 3);
  const design = [boat.make, boat.model].filter(Boolean).join(" ");
  const standards = matchStandard(design, (standardRes.data ?? []) as StandardRating[]);
  const standardRating = suggestedRating(standards);
  const mine = votes.find((v) => v.member_id === profile.id);
  const voting = app.status === "in_review" || app.status === "appealed";
  const submittedBoat = ((app.details?.boat ?? {}) as Record<string, string>);
  const diffs = BOAT_COMPARE.filter(([k]) => submittedBoat[k] && String(submittedBoat[k]) !== String(boat[k] ?? ""));
  const current = boatRatings.filter((r) => !r.withdrawn_at);
  const currentFinal = current.find((r) => !r.provisional) ?? null;
  // New boats get a provisional (P) rating (handbook Art. V 10); so does a boat whose rating is still P.
  const suggestProvisional = current.length === 0 || current.some((r) => r.provisional);
  const here = `/committee/applications/${app.id}`;
  const hearBy = new Date(new Date(app.received_at).getTime() + 92 * 24 * 3600 * 1000).toISOString();
  const noticeHref = app.owners?.email && app.review_deadline ? `mailto:${app.owners.email}?subject=${encodeURIComponent(
    `South Texas PHRF rating review: ${boatTitle(boat)}`)}&body=${encodeURIComponent(
    `Hello ${app.owners.full_name},\n\nThe South Texas PHRF Committee is reviewing the rating for ${boatTitle(boat)} (application ${app.number}). ` +
    `The review closes on ${formatDate(app.review_deadline)}. You are welcome to take part and to send the committee any information before then, ` +
    `but it is not required for the review to go ahead.\n\nSouth Texas PHRF Committee`)}` : null;
  const name = (p: Person) => p?.full_name || p?.email || "Someone";

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <p className="small"><Link href="/committee">← All applications</Link></p>
      <h1>{app.number}: {boatTitle(boat)}</h1>
      <p><StatusBadge status={app.status} /> <span className="muted">{TYPE_LABEL[app.type]} · received {formatDate(app.received_at)}
        {app.source === "import" && " · imported from the email archive"}
        {voting && app.review_deadline && <> · votes due <strong>{formatDate(app.review_deadline)}</strong></>}</span></p>

      <div className="two-col">
        <div>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Boat</h2>
            <dl className="facts">
              <dt>Sail number</dt><dd><Link href={`/committee/boats/${boat.id}`}>{boat.sail_number || "Add sail number"}</Link>{!boat.sail_number && <> <SailNumber value={null} /></>}</dd>
              <dt>Design</dt><dd>{[boat.make, boat.model].filter(Boolean).join(" ")}{boat.year ? `, ${boat.year}` : ""}</dd>
              {boat.loa_ft && <><dt>LOA</dt><dd>{boat.loa_ft} ft</dd></>}
              <dt>Current rating</dt>
              <dd>
                {current.length ? current.map((r) => (
                  <div key={r.id}>
                    <strong>{ratingLabel(r)}</strong> <span className="muted small">{r.provisional ? "provisional" : "final"}, since {formatDate(r.effective_on)}</span>
                    {isChair && (
                      <form action={setProvisional} style={{ display: "inline", marginLeft: 8 }}>
                        <input type="hidden" name="rating_id" value={r.id} />
                        <input type="hidden" name="final" value={r.provisional ? "1" : "0"} />
                        <input type="hidden" name="return" value={here} />
                        <SubmitButton className="linkish" confirm={r.provisional ? "Remove the P? The committee agrees the boat is performing within 6 seconds a mile, and from now on its rating can change by at most 6 a year." : "Make this rating provisional (P) again?"}>
                          {r.provisional ? "Remove P (make final)" : "Mark as P"}
                        </SubmitButton>
                      </form>
                    )}
                  </div>
                )) : <span className="muted">None</span>}
                {current.length > 1 && <p className="notice warn small" style={{ margin: "4px 0 0" }}>This boat has {current.length} current ratings. The handbook allows one rating per boat; issuing a new rating replaces them all.</p>}
              </dd>
              <dt>Standard rating</dt>
              <dd>
                {standards.length === 0 ? <span className="muted">No match for this design in the <Link href="/standards">standard list</Link></span> : (
                  <ul className="plain">
                    {standards.map((m) => (
                      <li key={m.id}>
                        <strong>{m.rating ?? "none listed"}</strong> {m.design}{!m.exact && <span className="muted"> (close match)</span>}
                        {m.notes && <span className="muted small">: {m.notes}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </dl>
            {diffs.length > 0 && (
              <>
                <h3>Differences from the boat record</h3>
                <table className="small">
                  <thead><tr><th>Field</th><th>On record</th><th>Submitted</th></tr></thead>
                  <tbody>{diffs.map(([k, l]) => <tr key={k} className="diff"><td>{l}</td><td>{String(boat[k] ?? "")}</td><td>{submittedBoat[k]}</td></tr>)}</tbody>
                </table>
                <p className="small muted">The boat record is not changed automatically. Edit it on the <Link href={`/committee/boats/${boat.id}`}>boat page</Link> if the new details are right.</p>
              </>
            )}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Application details</h2>
            <DetailsView details={app.details} />
            {app.owner_notes && <><h3>Owner&apos;s notes</h3><p style={{ whiteSpace: "pre-wrap" }}>{app.owner_notes}</p></>}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Files</h2>
            {app.folder_url && <p>Folder: <a href={app.folder_url} target="_blank" rel="noreferrer">{app.folder_url}</a></p>}
            <AttachmentList supabase={supabase} applicationId={app.id} showHidden
              hideAction={toggleAttachment} />
            <p className="small muted">Files added here are for the committee; the owner sees only the files they sent in.</p>
            <AttachmentUploader applicationId={app.id} />
          </div>

          <div className="card" id="discussion">
            <h2 style={{ marginTop: 0 }}>Discussion</h2>
            <p className="small muted">Visible to the committee only. Kept as the record of how the rating was decided.</p>
            {comments.length === 0 && <p className="muted">No comments yet.</p>}
            {comments.map((c) => (
              <div className="comment" key={c.id} style={c.hidden_at ? { opacity: 0.5 } : undefined}>
                <div className="small"><strong>{name(c.profiles)}</strong> <span className="muted">{formatDateTime(c.created_at)}</span>
                  {(c.author_id === profile.id || isChair) && (
                    <form action={toggleComment} style={{ display: "inline", marginLeft: 8 }}>
                      <input type="hidden" name="application_id" value={app.id} />
                      <input type="hidden" name="comment_id" value={c.id} />
                      <input type="hidden" name="hide" value={c.hidden_at ? "0" : "1"} />
                      <button className="linkish small muted">{c.hidden_at ? "Show again" : "Hide"}</button>
                    </form>
                  )}
                </div>
                <div style={{ whiteSpace: "pre-wrap" }}>{c.hidden_at ? <em>Hidden</em> : c.body}</div>
              </div>
            ))}
            <form action={addComment} className="stack" style={{ marginTop: 12 }}>
              <input type="hidden" name="application_id" value={app.id} />
              <label>Add a comment<textarea name="body" required /></label>
              <SubmitButton pendingText="Posting…">Post comment</SubmitButton>
            </form>
          </div>
        </div>

        <div>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Recommendations</h2>
            <p className="small muted" style={{ marginTop: 0 }}>Each member posts the rating they recommend before the meeting. The committee decides by motion at the meeting.</p>
            <p>
              {summary.cast} of {summary.quorum} needed{summary.recused ? `, ${summary.recused} recused` : ""}.{" "}
              {summary.quorumMet ? <strong>Enough to take to a meeting.</strong> : <span className="muted">Waiting for more members.</span>}
            </p>
            {summary.median !== null && (
              <p>Median <span className="big-number">{summary.median}</span>
                <span className="muted"> (range {summary.low} to {summary.high}){summary.agreement ? ", members agree" : ", members differ: discuss before rating"}</span></p>
            )}
            <table className="small">
              <tbody>
                {votes.map((v) => (
                  <tr key={v.id}>
                    <td>{name(v.profiles)}</td>
                    <td className="num"><strong>{v.recused ? "Recused" : v.proposed_rating}</strong></td>
                    <td>{v.adjustments}{v.comment && <div className="muted">{v.comment}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {voting ? (
              <form action={castVote} className="stack" style={{ marginTop: 12 }}>
                <input type="hidden" name="application_id" value={app.id} />
                <h3>{mine ? "Change your recommendation" : "Your recommendation"}</h3>
                <label>Recommended rating <span className="hint">seconds per mile</span>
                  <input name="proposed_rating" inputMode="numeric" pattern="-?\d{1,3}" defaultValue={mine?.proposed_rating ?? ""} placeholder={standardRating !== null ? `Standard ${standardRating}` : undefined} /></label>
                <label>Adjustments and reasons <span className="hint">e.g. base 90, -3 asym, +3 fixed prop</span>
                  <textarea name="adjustments" defaultValue={mine?.adjustments ?? ""} /></label>
                <label>Comment<input name="comment" defaultValue={mine?.comment ?? ""} /></label>
                <label style={{ fontWeight: 400 }}><input type="checkbox" name="recused" defaultChecked={mine?.recused} /> I have a conflict of interest and recuse myself</label>
                <div className="row">
                  <SubmitButton>{mine ? "Update recommendation" : "Save recommendation"}</SubmitButton>
                </div>
              </form>
            ) : (
              <p className="small muted">Recommendations open when the chair starts the review.</p>
            )}
            {voting && mine && (
              <form action={removeVote} style={{ marginTop: 8 }}>
                <input type="hidden" name="application_id" value={app.id} />
                <SubmitButton className="linkish small" confirm="Remove your recommendation?">Remove my recommendation</SubmitButton>
              </form>
            )}
          </div>

          {isChair && (
            <div className="card">
              <h2 style={{ marginTop: 0 }}>Chair actions</h2>
              {app.status === "rated" ? (
                <>
                  <p>Rated <strong>{app.final_rating}</strong> on {formatDate(app.decided_at)}.</p>
                  <form action={reopen} className="stack">
                    <input type="hidden" name="application_id" value={app.id} />
                    <label>Reason<input name="reason" placeholder="e.g. wrong number entered, appeal" /></label>
                    <SubmitButton className="button secondary" confirm="Undo this rating? The previous rating (if any) comes back and the review reopens.">Undo rating</SubmitButton>
                  </form>
                </>
              ) : (
                <>
                  <form action={setStatus} className="stack">
                    <input type="hidden" name="application_id" value={app.id} />
                    <label>Move to
                      <select name="status" defaultValue={app.status === "received" ? "in_review" : app.status}>
                        <option value="in_review">In review (members recommend)</option>
                        <option value="needs_info">Needs info from owner</option>
                        <option value="appealed">Appealed (members recommend)</option>
                        <option value="received">Received</option>
                        <option value="withdrawn">Withdrawn (close without rating)</option>
                      </select>
                    </label>
                    <label>Recommendations due <span className="hint">blank = {Math.max(14, settings?.review_days ?? 14)} days from today; the owner gets at least two weeks&apos; notice</span><input type="date" name="deadline" defaultValue={app.review_deadline ?? ""} /></label>
                    <label>Note <span className="hint">the owner sees this when you ask for info</span><input name="note" /></label>
                    <SubmitButton className="button secondary">Update status</SubmitButton>
                  </form>
                  {(app.status === "in_review" || app.status === "appealed") && (
                    <p className="small" style={{ marginBottom: 0 }}>
                      {noticeHref ? <a href={noticeHref}>Email the owner the review notice</a> : <span className="muted">No owner email on file for the review notice.</span>}
                      <span className="muted"> The handbook asks for at least two weeks&apos; notice by email.</span>
                    </p>
                  )}
                  {(app.type === "appeal" || app.status === "appealed") && (
                    <p className="notice warn small">Appeal: notify the MORF membership at least 7 days before the hearing, and hear it by {formatDate(hearBy)} (within 3 months of filing).</p>
                  )}
                  <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "16px 0" }} />
                  <h3>Meeting agenda</h3>
                  {agendaItems.length > 0 && (
                    <p className="small" style={{ marginTop: 0 }}>On the agenda of {agendaItems.map((i, n) => (
                      <span key={i.id}>{n ? ", " : ""}<Link href={`/committee/meetings/${i.meetings.id}`}>{i.meetings.title}</Link> ({formatDate(i.meetings.meets_at)})</span>
                    ))}.</p>
                  )}
                  {openMeetings.length > 0 ? (
                    <form action={addItem} className="stack">
                      <input type="hidden" name="application_id" value={app.id} />
                      <input type="hidden" name="from" value={here} />
                      <label>Meeting
                        <select name="meeting_id" required>{openMeetings.map((m) => <option key={m.id} value={m.id}>{m.title}, {formatDate(m.meets_at)}</option>)}</select>
                      </label>
                      <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                        <label>Proposed rating <span className="hint">blank = median</span><input name="proposed_rating" inputMode="numeric" pattern="-?\d{1,3}" placeholder={summary.median !== null ? String(summary.median) : undefined} /></label>
                        <label>Provisional (P)<select name="provisional" defaultValue={suggestProvisional ? "yes" : "no"}><option value="yes">Yes</option><option value="no">No</option></select></label>
                      </div>
                      <SubmitButton className="button secondary">Add to agenda</SubmitButton>
                    </form>
                  ) : <p className="small muted" style={{ marginTop: 0 }}>No meeting scheduled. <Link href="/committee/meetings">Schedule one</Link>.</p>}
                  <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "16px 0" }} />
                  <form action={finalize} className="stack">
                    <input type="hidden" name="application_id" value={app.id} />
                    <h3>Issue rating now</h3>
                    <p className="small muted" style={{ margin: 0 }}>Ratings are normally decided by a motion at a meeting (add the application to an agenda above). Use this for a provisional (P) rating the chair grants a new boat (handbook Art. IV 2a), or to record a decision made outside the app.</p>
                    <label>Final rating *<input name="rating" required inputMode="numeric" pattern="-?\d{1,3}" defaultValue={summary.median ?? standardRating ?? ""} /></label>
                    {summary.median === null && standardRating !== null && <p className="small muted" style={{ margin: 0 }}>Filled in from the standard rating for this design, since nobody has voted yet.</p>}
                    <p className="small muted" style={{ margin: 0 }}>One rating per boat, at the largest sails and rig it carries. Ratings normally move in steps of 3.</p>
                    <label className="checkbox"><input type="checkbox" name="provisional" defaultChecked={suggestProvisional} /> Provisional (P) <span className="hint">&nbsp;for a boat new to the area, for at least four regattas</span></label>
                    <label className="checkbox"><input type="checkbox" name="odd_ok" /> Not a step of 3 on purpose</label>
                    {currentFinal && (
                      <label>Reason for a change of more than 6 <span className="hint">current final rating is {currentFinal.rating}; a final rating can move at most 6 a year unless, for example, the boat was changed; the owner sees this reason</span>
                        <input name="override_reason" /></label>
                    )}
                    <label>Adjustments<textarea name="adjustments" defaultValue={mine?.adjustments ?? ""} /></label>
                    <label>Note to owner<input name="notes" /></label>
                    <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                      <label>Effective<input type="date" name="effective" /></label>
                      <label>Expires <span className="hint">blank = December 31</span><input type="date" name="expires" /></label>
                    </div>
                    <SubmitButton confirm="Issue and publish this rating?">Issue rating</SubmitButton>
                  </form>
                </>
              )}
              <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "16px 0" }} />
              <form action={updateApplicationInfo} className="stack">
                <input type="hidden" name="application_id" value={app.id} />
                <label>Google Drive folder link<input name="folder_url" type="url" defaultValue={app.folder_url ?? ""} /></label>
                <input type="hidden" name="review_deadline" value={app.review_deadline ?? ""} />
                <SubmitButton className="button secondary">Save link</SubmitButton>
              </form>
            </div>
          )}

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Owner</h2>
            {app.owners ? (
              <dl className="facts">
                <dt>Name</dt><dd>{app.owners.full_name}</dd>
                {app.owners.email && <><dt>Email</dt><dd><a href={`mailto:${app.owners.email}?subject=${encodeURIComponent(`PHRF application ${app.number}`)}`}>{app.owners.email}</a></dd></>}
                {app.owners.phone && <><dt>Phone</dt><dd><a href={`tel:${app.owners.phone}`}>{app.owners.phone}</a></dd></>}
                {app.owners.club && <><dt>Club</dt><dd>{app.owners.club}</dd></>}
                {app.owners.us_sailing_number && <><dt>US Sailing</dt><dd>{app.owners.us_sailing_number}</dd></>}
              </dl>
            ) : <p className="muted">No owner on file.</p>}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Sister ships</h2>
            {sisters.length === 0 ? <p className="muted small">No other rated boats of this model.</p> : (
              <table className="small"><tbody>
                {sisters.map((s, i) => (
                  <tr key={i}><td><Link href={`/committee/boats/${s.boats.id}`}>{boatTitle(s.boats)}</Link>{s.boats.year ? ` ${s.boats.year}` : ""}</td><td className="num"><strong>{s.rating}</strong></td></tr>
                ))}
              </tbody></table>
            )}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>History</h2>
            <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
              {activity.map((a) => <li key={a.id}>{formatDateTime(a.at)}: {name(a.profiles)} {describe(a.action, a.details)}</li>)}
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}

function describe(action: string, d: Record<string, unknown>): string {
  switch (action) {
    case "submitted": return "submitted the application";
    case "status_changed": return `moved it from ${String(d.from).replace("_", " ")} to ${String(d.to).replace("_", " ")}${d.note ? ` (“${d.note}”)` : ""}`;
    case "vote_cast": return d.recused ? "recused" : "voted";
    case "vote_changed": return "changed their vote";
    case "vote_removed": return "removed their vote";
    case "rated": return `issued rating ${d.rating}${d.provisional ? "P" : ""}${d.override ? ` (change over 6: ${d.override})` : ""}`;
    case "made_final": return `removed the P from ${d.rating}`;
    case "made_provisional": return `marked ${d.rating} provisional again`;
    case "rating_undone": return `undid the rating${d.reason ? ` (“${d.reason}”)` : ""}`;
    default: return action.replace("_", " ");
  }
}
