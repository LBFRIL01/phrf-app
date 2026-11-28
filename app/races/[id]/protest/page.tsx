import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { PROTEST_KIND_LABEL, entryTitle, type Entry, type Race, type RaceEvent } from "@/lib/races";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { fileProtest } from "../../actions";

export const metadata = { title: "File a protest" };

export default async function ProtestPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await requireRole("owner", `/races/${id}/protest`);
  const { data: ev } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
  if (!ev) notFound();
  const e = ev as RaceEvent;
  const [{ data: r }, { data: en }, { data: det }] = await Promise.all([
    supabase.from("races").select("*").eq("event_id", id).order("number"),
    supabase.from("event_entries").select("*").eq("event_id", id).eq("status", "entered").order("sail_number"),
    supabase.from("entry_details").select("entry_id"),
  ]);
  const races = (r ?? []) as Race[];
  const entries = (en ?? []) as Entry[];
  const mineIds = new Set(((det ?? []) as { entry_id: string }[]).map((x) => x.entry_id));
  const mine = entries.filter((x) => x.entered_by === profile.id || mineIds.has(x.id));

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <p className="small"><Link href={`/races/${id}`}>← {e.name}</Link></p>
      <h1>File a protest or request redress</h1>
      <p className="small">
        File within {e.protest_minutes} minutes after the last boat finishes the race, unless the Sailing Instructions say
        otherwise. A late protest is still received and marked late; the protest committee decides whether to extend the time.
        Remember to hail &quot;Protest&quot; and show a red flag at the time of the incident when the rules require it.
      </p>
      <form action={fileProtest} className="stack">
        <input type="hidden" name="event_id" value={id} />
        <div className="grid">
          <label>Type
            <select name="kind" defaultValue="protest">
              {Object.entries(PROTEST_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Race
            <select name="race_id" defaultValue={races.at(-1)?.id ?? ""}>
              <option value="">Not about one race</option>
              {races.map((x) => <option key={x.id} value={x.id}>Race {x.number}</option>)}
            </select>
          </label>
          {mine.length > 0 ? (
            <label>Your boat
              <select name="protestor_entry" defaultValue={mine[0].id}>
                {mine.map((x) => <option key={x.id} value={x.id}>{entryTitle(x)}</option>)}
              </select>
            </label>
          ) : (
            <label>Your name and boat<input name="protestor_name" defaultValue={profile.full_name} /></label>
          )}
        </div>
        <label>Boat(s) protested <span className="hint">(sail number and name)</span>
          <input name="protestees" list="entry-list" />
          <datalist id="entry-list">{entries.map((x) => <option key={x.id} value={entryTitle(x)} />)}</datalist>
        </label>
        <label>What happened? * <span className="hint">(where, when, and what each boat did; a sketch can be emailed to the race committee)</span>
          <textarea name="incident" required rows={6} />
        </label>
        <div className="grid">
          <label>Rules you think were broken<input name="rules" placeholder="e.g. 10, 18.2" /></label>
          <label>Witnesses<input name="witnesses" /></label>
        </div>
        <p className="small muted">Misconduct reports (rule 69) are kept private to the race committee and protest committee.</p>
        <SubmitButton pendingText="Filing…">File</SubmitButton>
      </form>
    </>
  );
}
