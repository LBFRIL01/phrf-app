import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";
import { MOTION_LABEL, OUTCOME_LABEL, type Attendance, type Meeting, type MeetingItem, type Motion, type MotionVote } from "@/lib/meetings";

export const metadata = { title: "Minutes" };

type Person = { full_name: string; email: string } | null;
const name = (p: Person) => p?.full_name || p?.email || "Member";

/** Minutes written from the meeting's record: who attended, every motion and how each member voted, and each item's outcome. */
export default async function Minutes({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireRole("committee", `/committee/meetings/${id}/minutes`);
  const { data: m } = await supabase.from("meetings").select("*").eq("id", id).maybeSingle();
  if (!m) notFound();
  const meeting = m as Meeting;
  const [{ data: att }, { data: mo }, { data: it }, { data: settings }] = await Promise.all([
    supabase.from("meeting_attendance").select("*, profiles(full_name, email)").eq("meeting_id", id).order("joined_at"),
    supabase.from("motions").select("*, motion_votes(vote, profiles(full_name, email))").eq("meeting_id", id).order("opened_at"),
    supabase.from("meeting_items").select("*").eq("meeting_id", id).is("removed_at", null).order("position"),
    supabase.from("settings").select("org_name, max_remote").eq("id", 1).single(),
  ]);
  const attendance = (att ?? []) as (Attendance & { profiles: Person })[];
  const motions = (mo ?? []) as unknown as (Motion & { motion_votes: { vote: MotionVote; profiles: Person }[] })[];
  const items = (it ?? []) as MeetingItem[];
  const maxRemote = (settings as { max_remote?: number } | null)?.max_remote ?? 2;
  const remote = attendance.filter((a) => a.remote).length;
  const org = (settings as { org_name?: string } | null)?.org_name ?? "South Texas PHRF";

  return (
    <article className="minutes">
      <p className="small hide-print"><Link href={`/committee/meetings/${id}`}>← Back to the meeting</Link> · Use your browser&apos;s Print to save as PDF.</p>
      <h1>{org} Committee: minutes</h1>
      <p><strong>{meeting.title}</strong>, {formatDateTime(meeting.meets_at)} (Central){meeting.location ? `, ${meeting.location}` : ""}.</p>
      <p>Opened {formatDateTime(meeting.opened_at)}{meeting.closed_at ? `; closed ${formatDateTime(meeting.closed_at)}` : " (not closed yet)"}.</p>

      <h2>Attendance</h2>
      <ul>
        {attendance.map((a) => (
          <li key={a.member_id}>{name(a.profiles)}: {a.remote ? "remote" : "in person"}, joined {formatDateTime(a.joined_at)}{a.left_at ? `, left ${formatDateTime(a.left_at)}` : ""}</li>
        ))}
        {attendance.length === 0 && <li>No attendance recorded.</li>}
      </ul>
      {remote > maxRemote && (
        <p className="small">Note: {remote} members attended remotely; the 2023 handbook (Art. IV 5) allows at most {maxRemote}.</p>
      )}

      <h2>Motions</h2>
      <ol>
        {motions.map((x) => (
          <li key={x.id} style={{ marginBottom: 8 }}>
            {x.body}. <strong>{MOTION_LABEL[x.status]}</strong>
            {x.status !== "withdrawn" && x.status !== "open" && <> ({x.yes_count} yes, {x.no_count} no, {x.abstain_count} abstain; {x.present_count} present, {x.remote_count} remote)</>}
            {x.motion_votes.length > 0 && (
              <div className="small">{(["yes", "no", "abstain"] as MotionVote[]).map((v) => {
                const who = x.motion_votes.filter((y) => y.vote === v).map((y) => name(y.profiles));
                return who.length ? `${v[0].toUpperCase()}${v.slice(1)}: ${who.join(", ")}` : null;
              }).filter(Boolean).join(". ")}</div>
            )}
          </li>
        ))}
        {motions.length === 0 && <li>No motions.</li>}
      </ol>

      <h2>Agenda items</h2>
      <table className="small">
        <thead><tr><th>Item</th><th>Consent</th><th>Proposed</th><th>Outcome</th></tr></thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <td>{i.title}</td><td>{i.consent ? "Yes" : ""}</td>
              <td>{i.proposed_rating != null ? `${i.proposed_rating}${i.proposed_provisional ? "P" : ""}` : ""}</td>
              <td>{OUTCOME_LABEL[i.outcome]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {meeting.notes && <><h2>Notes</h2><p style={{ whiteSpace: "pre-wrap" }}>{meeting.notes}</p></>}
    </article>
  );
}
