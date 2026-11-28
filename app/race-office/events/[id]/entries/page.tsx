import { notFound } from "next/navigation";
import { requireRaceOfficer } from "@/lib/auth";
import { boatTitle, formatDateTime } from "@/lib/labels";
import { entryTitle, type Entry, type EntryDetails, type EventClass, type RaceEvent } from "@/lib/races";
import { Notice } from "@/components/Notice";
import { OfficeNav } from "@/components/OfficeNav";
import { SubmitButton } from "@/components/SubmitButton";
import { addEntry, refreshRatings, setEntryStatus, updateEntry } from "../../../actions";

export const metadata = { title: "Entries" };

export default async function EntriesPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer(`/race-office/events/${id}/entries`);
  const [{ data: ev }, { data: cl }, { data: en }, { data: bo }] = await Promise.all([
    supabase.from("events").select("*").eq("id", id).maybeSingle(),
    supabase.from("event_classes").select("*").eq("event_id", id).is("hidden_at", null).order("start_order"),
    supabase.from("event_entries").select("*").eq("event_id", id).order("status").order("sail_number"),
    supabase.from("boats").select("id, name, sail_number, make, model").order("name").limit(2000),
  ]);
  if (!ev) notFound();
  const e = ev as RaceEvent;
  const classes = (cl ?? []) as EventClass[];
  const entries = (en ?? []) as Entry[];
  const { data: de } = entries.length ? await supabase.from("entry_details").select("*").in("entry_id", entries.map((x) => x.id)) : { data: [] };
  const details = new Map(((de ?? []) as EntryDetails[]).map((x) => [x.entry_id, x]));
  const boats = (bo ?? []) as { id: string; name: string | null; sail_number: string | null; make: string | null; model: string | null }[];
  const active = entries.filter((x) => x.status === "entered");
  const emails = [...new Set(active.map((x) => details.get(x.id)?.email).filter(Boolean))] as string[];
  const flagged = active.filter((x) => x.rating == null || x.rating_note);
  const outOfBand = active.filter((x) => {
    const c = classes.find((k) => k.id === x.class_id);
    return c && x.rating != null && ((c.min_rating != null && x.rating < c.min_rating) || (c.max_rating != null && x.rating > c.max_rating));
  });

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <OfficeNav event={e} current="/entries" />
      <p className="row">
        <span><strong>{active.length}</strong> entered · {active.filter((x) => x.paid).length} paid · {active.filter((x) => x.checked_in_at).length} checked in</span>
        <a className="button secondary" href={`/race-office/events/${id}/entries.csv`}>Download for Sailwave (CSV)</a>
        {emails.length > 0 && <a className="button secondary" href={`mailto:?bcc=${encodeURIComponent(emails.join(","))}&subject=${encodeURIComponent(e.name)}`}>Email all entrants</a>}
      </p>
      {e.require_rating && flagged.length > 0 && (
        <p className="notice warn">{flagged.length} entr{flagged.length === 1 ? "y needs" : "ies need"} a look at the rating: {flagged.map((x) => `${entryTitle(x)} (${x.rating_note ?? "no rating"})`).join("; ")}.</p>
      )}
      {outOfBand.length > 0 && <p className="notice warn">Outside their class&apos;s rating band: {outOfBand.map(entryTitle).join(", ")}.</p>}
      <form action={refreshRatings} style={{ marginBottom: 12 }}>
        <input type="hidden" name="event_id" value={id} />
        <SubmitButton className="button secondary" pendingText="Checking…">Take current PHRF ratings again</SubmitButton>
        <span className="small muted"> Use this after ratings change before the event. Ratings you typed in by hand are kept.</span>
      </form>

      <div className="stack">
        {entries.map((x) => {
          const dt = details.get(x.id);
          return (
            <div key={x.id} className="card" style={{ margin: 0, opacity: x.status === "withdrawn" ? 0.6 : 1 }}>
              <form action={updateEntry} className="row">
                <input type="hidden" name="event_id" value={id} />
                <input type="hidden" name="id" value={x.id} />
                {x.checked_in_at && <input type="hidden" name="checked_in_at" value={x.checked_in_at} />}
                <label style={{ flex: "0 1 90px" }}>Sail<input name="sail_number" defaultValue={x.sail_number ?? ""} /></label>
                <label style={{ flex: "1 1 140px" }}>Boat<input name="boat_name" defaultValue={x.boat_name ?? ""} /></label>
                <label style={{ flex: "1 1 140px" }}>Skipper<input name="skipper_name" defaultValue={x.skipper_name} required /></label>
                <label style={{ flex: "1 1 140px" }}>Class
                  <select name="class_id" defaultValue={x.class_id ?? ""}><option value="">(none)</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                </label>
                <label style={{ flex: "0 1 80px" }}>Rating<input name="rating" inputMode="numeric" defaultValue={x.rating ?? ""} /></label>
                <label className="checkbox"><input type="checkbox" name="paid" defaultChecked={x.paid} /> Paid</label>
                <label className="checkbox"><input type="checkbox" name="checked_in" defaultChecked={!!x.checked_in_at} /> Checked in</label>
                <SubmitButton className="button secondary">Save</SubmitButton>
              </form>
              <div className="small" style={{ marginTop: 6 }}>
                {x.status === "withdrawn" && <span className="badge">Withdrawn</span>}{" "}
                {x.design && <span className="muted">{x.design} · </span>}
                {x.rating_note && <span className="badge badge-needs_info">{x.rating_note}</span>}{" "}
                {!x.boat_id && <span className="badge badge-needs_info">Not linked to a boat record</span>}{" "}
                {x.checked_in_at && <span className="muted">Checked in {formatDateTime(x.checked_in_at)} · </span>}
                <span className="muted">Entered {formatDateTime(x.created_at)}</span>
              </div>
              <details style={{ marginTop: 4 }}>
                <summary className="small">Contacts, crew and waiver</summary>
                {dt ? (
                  <dl className="facts small" style={{ marginTop: 6 }}>
                    <dt>Email</dt><dd>{dt.email ? <a href={`mailto:${dt.email}`}>{dt.email}</a> : "—"}</dd>
                    <dt>Phone</dt><dd>{dt.phone ?? "—"}</dd>
                    <dt>Emergency</dt><dd>{[dt.emergency_contact, dt.emergency_phone].filter(Boolean).join(", ") || "—"}</dd>
                    <dt>Crew</dt><dd style={{ whiteSpace: "pre-wrap" }}>{dt.crew ?? "—"}</dd>
                    <dt>Waiver</dt><dd>{dt.waiver_accepted_at ? `Accepted ${formatDateTime(dt.waiver_accepted_at)}` : <span className="badge badge-needs_info">Not accepted online</span>}</dd>
                    {dt.notes && (<><dt>Notes</dt><dd>{dt.notes}</dd></>)}
                  </dl>
                ) : <p className="small muted">No details.</p>}
                <form action={setEntryStatus} style={{ marginTop: 6 }}>
                  <input type="hidden" name="event_id" value={id} /><input type="hidden" name="id" value={x.id} />
                  <input type="hidden" name="status" value={x.status === "entered" ? "withdrawn" : "entered"} />
                  <SubmitButton className="button secondary">{x.status === "entered" ? "Withdraw entry" : "Reinstate entry"}</SubmitButton>
                </form>
              </details>
            </div>
          );
        })}
        {entries.length === 0 && <p className="muted">No entries yet.</p>}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Add an entry</h2>
        <p className="small muted">For entries taken at the dock or by phone. You can enter any boat, even after entries close.</p>
        <form action={addEntry} className="grid">
          <input type="hidden" name="event_id" value={id} />
          <label style={{ gridColumn: "span 2" }}>Boat on record
            <select name="boat_id" defaultValue="">
              <option value="">Not on record (type it in)</option>
              {boats.map((b) => <option key={b.id} value={b.id}>{boatTitle(b)}{b.make || b.model ? `, ${[b.make, b.model].filter(Boolean).join(" ")}` : ""}</option>)}
            </select>
          </label>
          <label>Sail number<input name="sail_number" /></label>
          <label>Boat name<input name="boat_name" /></label>
          <label>Design<input name="design" /></label>
          <label>Skipper *<input name="skipper_name" required /></label>
          <label>Club<input name="club" /></label>
          <label>Email<input name="email" type="email" /></label>
          <label>Phone<input name="phone" /></label>
          <label>Class
            <select name="class_id" defaultValue={classes[0]?.id ?? ""}><option value="">(none)</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
          <label className="checkbox" style={{ alignSelf: "end" }}><input type="checkbox" name="waiver" /> Waiver signed</label>
          <div style={{ alignSelf: "end" }}><SubmitButton>Add entry</SubmitButton></div>
        </form>
      </div>
    </>
  );
}
