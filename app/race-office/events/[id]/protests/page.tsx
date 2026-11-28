import { notFound } from "next/navigation";
import { requireRaceOfficer } from "@/lib/auth";
import { formatDateTime, isoToCentralInput } from "@/lib/labels";
import { PROTEST_KIND_LABEL, PROTEST_STATUS_LABEL, entryTitle, type Entry, type Protest, type Race, type RaceEvent } from "@/lib/races";
import { Notice } from "@/components/Notice";
import { OfficeNav } from "@/components/OfficeNav";
import { SubmitButton } from "@/components/SubmitButton";
import { updateProtest } from "../../../actions";

export const metadata = { title: "Protests" };

export default async function ProtestsOffice({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireRaceOfficer(`/race-office/events/${id}/protests`);
  const [{ data: ev }, { data: pr }, { data: ra }, { data: en }] = await Promise.all([
    supabase.from("events").select("*").eq("id", id).maybeSingle(),
    supabase.from("protests").select("*").eq("event_id", id).order("filed_at"),
    supabase.from("races").select("*").eq("event_id", id),
    supabase.from("event_entries").select("*").eq("event_id", id),
  ]);
  if (!ev) notFound();
  const e = ev as RaceEvent;
  const protests = (pr ?? []) as Protest[];
  const races = (ra ?? []) as Race[];
  const entries = (en ?? []) as Entry[];

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <OfficeNav event={e} current="/protests" />
      <p className="small muted">
        Protests filed online appear here, marked late if they came in more than {e.protest_minutes} minutes after the
        race&apos;s last finish. Scheduling a hearing posts it on the public event page; ticking <strong>Private</strong> keeps it
        off (use it for rule 69 and misconduct matters). After a decision that changes a score, change the score on the race
        page and pick the protest there, so the record links the two.
      </p>
      {protests.length === 0 && <p className="muted">No protests filed.</p>}
      <div className="stack">
        {protests.map((p, i) => {
          const pe = entries.find((x) => x.id === p.protestor_entry);
          return (
            <div key={p.id} className="card" style={{ margin: 0 }}>
              <div className="small muted">
                #{i + 1} · {PROTEST_KIND_LABEL[p.kind] ?? p.kind} · filed {formatDateTime(p.filed_at)}
                {p.filed_late && <span className="badge badge-needs_info" style={{ marginLeft: 6 }}>Filed late</span>}
                {p.private && <span className="badge" style={{ marginLeft: 6 }}>Private</span>}
              </div>
              <p style={{ margin: "4px 0" }}>
                <strong>{pe ? entryTitle(pe) : p.protestor_name ?? "Race committee"}</strong> protests <strong>{p.protestees ?? "—"}</strong>
                {p.race_id && <> in race {races.find((r) => r.id === p.race_id)?.number}</>}
              </p>
              <p className="small" style={{ whiteSpace: "pre-wrap", margin: "4px 0" }}>{p.incident}</p>
              {(p.rules || p.witnesses) && <p className="small muted">{p.rules && `Rules: ${p.rules}. `}{p.witnesses && `Witnesses: ${p.witnesses}.`}</p>}
              <form action={updateProtest} className="grid" style={{ marginTop: 8 }}>
                <input type="hidden" name="event_id" value={id} />
                <input type="hidden" name="id" value={p.id} />
                <label>Status<select name="status" defaultValue={p.status}>{Object.entries(PROTEST_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label>Hearing time<input name="hearing_at" type="datetime-local" defaultValue={isoToCentralInput(p.hearing_at)} /></label>
                <label>Hearing place<input name="hearing_place" defaultValue={p.hearing_place ?? ""} /></label>
                <label className="checkbox" style={{ alignSelf: "end" }}><input type="checkbox" name="private" defaultChecked={p.private} /> Private</label>
                <label style={{ gridColumn: "1 / -1" }}>Facts found and decision<textarea name="decision" defaultValue={p.decision ?? ""} /></label>
                <div><SubmitButton>Save</SubmitButton></div>
              </form>
            </div>
          );
        })}
      </div>
    </>
  );
}
