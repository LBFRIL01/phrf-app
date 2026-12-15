import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { formatDateTime, hasRole } from "@/lib/labels";
import { MEETING_STATUS_LABEL, type Meeting } from "@/lib/meetings";
import { CommitteeNav } from "@/components/CommitteeNav";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { createMeeting } from "./actions";

export const metadata = { title: "Committee meetings" };

export default async function Meetings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireRole("committee", "/committee/meetings");
  const isChair = hasRole(profile.role, "chair");
  const { data } = await supabase.from("meetings").select("*, meeting_items(id, removed_at)").order("meets_at", { ascending: false }).limit(200);
  const meetings = (data ?? []) as (Meeting & { meeting_items: { id: string; removed_at: string | null }[] })[];
  const upcoming = meetings.filter((m) => m.status === "planned" || m.status === "open").reverse();
  const past = meetings.filter((m) => m.status === "closed" || m.status === "cancelled");

  const row = (m: (typeof meetings)[number]) => (
    <tr key={m.id}>
      <td><Link href={`/committee/meetings/${m.id}`}>{m.title}</Link></td>
      <td>{formatDateTime(m.meets_at)}</td>
      <td><span className={`badge ${m.status === "open" ? "badge-in_review" : m.status === "closed" ? "badge-rated" : ""}`}>{MEETING_STATUS_LABEL[m.status]}</span></td>
      <td className="num">{m.meeting_items.filter((i) => !i.removed_at).length}</td>
      <td>{m.status === "closed" && <Link href={`/committee/meetings/${m.id}/minutes`}>Minutes</Link>}</td>
    </tr>
  );

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <CommitteeNav role={profile.role} current="/committee/meetings" />
      <h1>Meetings</h1>
      <details className="small muted" style={{ marginBottom: 12 }}>
        <summary>How meetings work</summary>
        Members review applications and post a recommended rating online beforehand. The chair puts them on a meeting
        agenda and emails the owners at least two weeks ahead (handbook Art. IV 7). At the meeting, held on a video call,
        each member marks themselves present on the meeting page and votes on each motion there. Items everyone already
        agrees on go on the consent agenda and pass in one motion. A motion needs 3 members present and 3 yes votes
        (Art. IV 5). Passed ratings are published straight away, and the minutes are written from the record.
      </details>

      <h2>Coming up</h2>
      {upcoming.length === 0 ? <p className="muted">No meetings scheduled.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Meeting</th><th>When (Central)</th><th>Status</th><th className="num">Items</th><th></th></tr></thead>
          <tbody>{upcoming.map(row)}</tbody>
        </table></div>
      )}

      {isChair && (
        <form action={createMeeting} className="card stack" style={{ marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Schedule a meeting</h2>
          <div className="grid">
            <label>Title<input name="title" placeholder="Spring meeting" /></label>
            <label>Date and time (Central)<input name="meets_at" type="datetime-local" required /></label>
            <label>Video call link or place<input name="location" placeholder="https://meet.google.com/..." /></label>
          </div>
          <label>Agenda notes <span className="hint">optional</span><textarea name="notes" /></label>
          <label className="checkbox"><input type="checkbox" name="announce" defaultChecked /> Post a public announcement of the meeting date (the handbook asks that members be told the schedule)</label>
          <div><SubmitButton>Schedule meeting</SubmitButton></div>
        </form>
      )}

      <h2>Past meetings</h2>
      {past.length === 0 ? <p className="muted">None yet.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Meeting</th><th>When (Central)</th><th>Status</th><th className="num">Items</th><th></th></tr></thead>
          <tbody>{past.map(row)}</tbody>
        </table></div>
      )}
    </>
  );
}
