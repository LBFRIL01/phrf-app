import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { boatTitle, formatDate } from "@/lib/labels";
import type { EventClass, RaceEvent } from "@/lib/races";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { enterEvent } from "../../actions";

export const metadata = { title: "Enter" };

export default async function EnterPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await requireRole("owner", `/races/${id}/enter`);
  const { data: ev } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
  if (!ev) notFound();
  const e = ev as RaceEvent;
  const [{ data: cl }, { data: mine }, { data: owner }] = await Promise.all([
    supabase.from("event_classes").select("*").eq("event_id", id).is("hidden_at", null).order("start_order"),
    supabase.from("boat_owners").select("boats(id, name, sail_number, make, model), owners!inner(profile_id)").eq("owners.profile_id", profile.id),
    supabase.from("owners").select("full_name, club, phone").eq("profile_id", profile.id).limit(1).maybeSingle(),
  ]);
  const classes = (cl ?? []) as EventClass[];
  const boats = ((mine ?? []) as unknown as { boats: { id: string; name: string | null; sail_number: string | null; make: string | null; model: string | null } | null }[])
    .map((x) => x.boats).filter((b): b is NonNullable<typeof b> => !!b);
  const today = new Date().toISOString().slice(0, 10);
  const closed = e.status !== "open" || (e.entry_closes_on && today > e.entry_closes_on);

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <p className="small"><Link href={`/races/${id}`}>← {e.name}</Link></p>
      <h1>Enter {e.name}</h1>
      {closed ? (
        <p className="notice warn">Entries are not open for this event. Contact the race committee if you need to enter late.</p>
      ) : (
        <form action={enterEvent} className="stack">
          <input type="hidden" name="event_id" value={id} />
          <fieldset>
            <legend>Boat</legend>
            {boats.length > 0 ? (
              <label>Which boat?
                <select name="boat_id" defaultValue={boats[0].id}>
                  {boats.map((b) => <option key={b.id} value={b.id}>{boatTitle(b)}{b.make || b.model ? `, ${[b.make, b.model].filter(Boolean).join(" ")}` : ""}</option>)}
                  <option value="other">Another boat (type it below)</option>
                </select>
              </label>
            ) : (
              <p className="small muted">
                We don&apos;t have a boat on record for you yet, so type it in below. The race committee will match it to its
                PHRF rating. (Boats you have applied for a rating for appear here.)
              </p>
            )}
            <div className="grid" style={{ marginTop: 8 }}>
              <label>Sail number<input name="sail_number" /></label>
              <label>Boat name<input name="boat_name" /></label>
              <label>Design<input name="design" placeholder="e.g. J/105" /></label>
            </div>
            {boats.length > 0 && <p className="small muted">Only fill these in if you chose &quot;Another boat&quot;.</p>}
            {classes.length > 0 && (
              <label style={{ marginTop: 8 }}>Class
                <select name="class_id" defaultValue="">
                  <option value="">Let the race committee decide</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}{c.min_rating != null || c.max_rating != null ? ` (${c.min_rating ?? ""} to ${c.max_rating ?? ""})` : ""}</option>)}
                </select>
              </label>
            )}
          </fieldset>
          <fieldset>
            <legend>Skipper and crew</legend>
            <div className="grid">
              <label>Skipper *<input name="skipper_name" required defaultValue={owner?.full_name ?? profile.full_name} /></label>
              <label>Club<input name="club" defaultValue={owner?.club ?? ""} /></label>
              <label>Email<input name="email" type="email" defaultValue={profile.email} /></label>
              <label>Phone<input name="phone" defaultValue={owner?.phone ?? profile.phone ?? ""} /></label>
            </div>
            <label style={{ marginTop: 8 }}>Crew <span className="hint">(one per line; you can change this later)</span><textarea name="crew" /></label>
          </fieldset>
          <fieldset>
            <legend>Emergency contact (kept private)</legend>
            <div className="grid">
              <label>Name<input name="emergency_contact" /></label>
              <label>Phone<input name="emergency_phone" /></label>
            </div>
          </fieldset>
          <label>Anything the race committee should know?<input name="notes" /></label>
          {e.entry_fee && <p className="small">Entry fee: {e.entry_fee}. Pay as the Notice of Race says; the race committee marks entries paid.</p>}
          <label className="checkbox">
            <input type="checkbox" name="waiver" required />
            <span>
              I accept the waiver: I race at my own risk (RRS 3, Decision to Race), I am responsible for my boat and crew, and I
              will follow the Racing Rules of Sailing, the Notice of Race and the Sailing Instructions.
            </span>
          </label>
          {e.entry_closes_on && <p className="small muted">Entries close {formatDate(e.entry_closes_on)}.</p>}
          <SubmitButton pendingText="Entering…">Enter</SubmitButton>
        </form>
      )}
    </>
  );
}
