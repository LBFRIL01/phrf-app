import { notFound } from "next/navigation";
import { requireRaceOfficer } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";
import { EVENT_STATUS_LABEL, NOTICE_KIND_LABEL, type EventClass, type Notice as BoardNotice, type RaceEvent, type Series } from "@/lib/races";
import { METHOD_LABEL } from "@/lib/scoring";
import { Notice } from "@/components/Notice";
import { OfficeNav } from "@/components/OfficeNav";
import { SubmitButton } from "@/components/SubmitButton";
import { hideClass, postNotice, saveClass, saveEvent, toggleNotice } from "../../actions";

export const metadata = { title: "Event setup" };

export default async function EventSetup({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer(`/race-office/events/${id}`);
  const [{ data: ev }, { data: se }, { data: cl }, { data: no }] = await Promise.all([
    supabase.from("events").select("*").eq("id", id).maybeSingle(),
    supabase.from("series").select("*").is("hidden_at", null).order("name"),
    supabase.from("event_classes").select("*").eq("event_id", id).is("hidden_at", null).order("start_order").order("name"),
    supabase.from("event_notices").select("*").eq("event_id", id).order("posted_at", { ascending: false }),
  ]);
  if (!ev) notFound();
  const e = ev as RaceEvent;
  const series = (se ?? []) as Series[];
  const classes = (cl ?? []) as EventClass[];
  const notices = (no ?? []) as BoardNotice[];

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <OfficeNav event={e} current="" />

      <form action={saveEvent} className="card">
        <input type="hidden" name="id" value={id} />
        <div className="grid">
          <label style={{ gridColumn: "span 2" }}>Name *<input name="name" required defaultValue={e.name} /></label>
          <label>Status
            <select name="status" defaultValue={e.status}>
              {Object.entries(EVENT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>First day *<input name="starts_on" type="date" required defaultValue={e.starts_on} /></label>
          <label>Last day<input name="ends_on" type="date" defaultValue={e.ends_on ?? ""} /></label>
          <label>Entries close<input name="entry_closes_on" type="date" defaultValue={e.entry_closes_on ?? ""} /></label>
          <label>Series
            <select name="series_id" defaultValue={e.series_id ?? ""}><option value="">None</option>{series.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label>Venue<input name="venue" defaultValue={e.venue ?? ""} /></label>
          <label>Host club<input name="host_club" defaultValue={e.host_club ?? ""} /></label>
          <label>Organizing authority<input name="organizing_authority" defaultValue={e.organizing_authority ?? ""} /></label>
          <label>Entry fee<input name="entry_fee" defaultValue={e.entry_fee ?? ""} placeholder="$40; $50 after Friday" /></label>
          <label>Race officers<textarea name="race_officers" rows={2} defaultValue={e.race_officers ?? ""} placeholder="PRO: ..." /></label>
          <label>Contacts<textarea name="contacts" rows={2} defaultValue={e.contacts ?? ""} /></label>
          <label style={{ gridColumn: "1 / -1" }}>About this event<textarea name="description" defaultValue={e.description ?? ""} /></label>
        </div>
        <h3>Scoring</h3>
        <div className="grid">
          <label>Corrected time by
            <select name="scoring_method" defaultValue={e.scoring_method}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Time on time A <span className="hint">(corrected = elapsed × A ÷ (B + rating))</span><input name="tot_a" inputMode="numeric" defaultValue={e.tot_a} /></label>
          <label>Time on time B<input name="tot_b" inputMode="numeric" defaultValue={e.tot_b} /></label>
          <label>Discards after <span className="hint">(races; e.g. 4,8)</span><input name="discard_rule" defaultValue={e.discard_rule} /></label>
          <label>Protest time limit (minutes)<input name="protest_minutes" type="number" min={0} defaultValue={e.protest_minutes} /></label>
          <label className="checkbox" style={{ alignSelf: "end" }}><input type="checkbox" name="require_rating" defaultChecked={e.require_rating} /> Flag boats without a current PHRF rating</label>
        </div>
        <p style={{ marginTop: 12 }}><SubmitButton>Save event</SubmitButton></p>
        <p className="small muted">Set the status to <strong>Entries open</strong> when you are ready for boats to enter. Drafts are only visible to race officers.</p>
      </form>

      <h2 id="classes">Classes</h2>
      <p className="small muted">Each class is scored separately and can have its own start. &quot;Rating used&quot; picks which of a boat&apos;s ratings to take (for example Spinnaker or Non-spinnaker).</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Class</th><th>Rating used</th><th>Rating band</th><th>Start order</th><th></th></tr></thead>
          <tbody>
            {classes.map((c) => (
              <tr key={c.id}>
                <td colSpan={5}>
                  <form action={saveClass} className="row">
                    <input type="hidden" name="event_id" value={id} />
                    <input type="hidden" name="id" value={c.id} />
                    <label style={{ flex: "2 1 160px" }}>Name<input name="name" defaultValue={c.name} required /></label>
                    <label style={{ flex: "1 1 130px" }}>Rating used<input name="configuration" defaultValue={c.configuration} list="configs" /></label>
                    <label style={{ flex: "0 1 80px" }}>From<input name="min_rating" inputMode="numeric" defaultValue={c.min_rating ?? ""} /></label>
                    <label style={{ flex: "0 1 80px" }}>To<input name="max_rating" inputMode="numeric" defaultValue={c.max_rating ?? ""} /></label>
                    <label style={{ flex: "0 1 80px" }}>Order<input name="start_order" inputMode="numeric" defaultValue={c.start_order} /></label>
                    <label style={{ flex: "2 1 160px" }}>Notes<input name="notes" defaultValue={c.notes ?? ""} /></label>
                    <SubmitButton className="button secondary">Save</SubmitButton>
                  </form>
                  <form action={hideClass} style={{ marginTop: 4 }}>
                    <input type="hidden" name="event_id" value={id} /><input type="hidden" name="id" value={c.id} />
                    <SubmitButton className="linkish small" confirm={`Remove the ${c.name} class from this event?`}>Remove class</SubmitButton>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <datalist id="configs"><option value="Spinnaker" /><option value="Non-spinnaker" /><option value="Cruising" /><option value="OV" /></datalist>
      <form action={saveClass} className="card row" style={{ marginTop: 8 }}>
        <input type="hidden" name="event_id" value={id} />
        <label style={{ flex: "2 1 160px" }}>New class *<input name="name" required placeholder="PHRF Non-spinnaker" /></label>
        <label style={{ flex: "1 1 130px" }}>Rating used<input name="configuration" defaultValue="Spinnaker" list="configs" /></label>
        <label style={{ flex: "0 1 80px" }}>From<input name="min_rating" inputMode="numeric" /></label>
        <label style={{ flex: "0 1 80px" }}>To<input name="max_rating" inputMode="numeric" /></label>
        <label style={{ flex: "0 1 80px" }}>Order<input name="start_order" inputMode="numeric" defaultValue={classes.length + 1} /></label>
        <SubmitButton>Add class</SubmitButton>
      </form>

      <h2 id="notices">Notice board</h2>
      <p className="small muted">Post the Notice of Race, Sailing Instructions, amendments and race-day notices. Each is time-stamped. To attach a file, put it in Google Drive and paste the share link.</p>
      <form action={postNotice} className="card grid">
        <input type="hidden" name="event_id" value={id} />
        <label>Type<select name="kind" defaultValue="notice">{Object.entries(NOTICE_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label style={{ gridColumn: "span 2" }}>Title *<input name="title" required placeholder="Amendment 1: start time changed" /></label>
        <label>Link<input name="url" type="url" placeholder="https://drive.google.com/..." /></label>
        <label style={{ gridColumn: "1 / -1" }}>Text<textarea name="body" /></label>
        <div><SubmitButton>Post</SubmitButton></div>
      </form>
      <ul className="plain stack">
        {notices.map((x) => (
          <li key={x.id} className="card" style={{ margin: 0, opacity: x.hidden_at ? 0.6 : 1 }}>
            <div className="small muted">{NOTICE_KIND_LABEL[x.kind]} · {formatDateTime(x.posted_at)}{x.hidden_at && " · taken down"}</div>
            <strong>{x.url ? <a href={x.url}>{x.title}</a> : x.title}</strong>
            {x.body && <div className="small" style={{ whiteSpace: "pre-wrap" }}>{x.body}</div>}
            <form action={toggleNotice} style={{ marginTop: 6 }}>
              <input type="hidden" name="event_id" value={id} /><input type="hidden" name="id" value={x.id} />
              <input type="hidden" name="hide" value={x.hidden_at ? "0" : "1"} />
              <SubmitButton className="linkish small">{x.hidden_at ? "Put back up" : "Take down"}</SubmitButton>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
