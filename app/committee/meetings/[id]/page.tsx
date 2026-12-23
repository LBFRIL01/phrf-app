import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { formatDate, formatDateTime, hasRole, isoToCentralInput } from "@/lib/labels";
import { summarizeVotes } from "@/lib/voting";
import {
  MEETING_STATUS_LABEL, MOTION_LABEL, OUTCOME_LABEL, itemMotionText, noticeCheck, quorumCheck,
  type Attendance, type Meeting, type MeetingItem, type Motion, type MotionVote,
} from "@/lib/meetings";
import type { AppStatus, Settings } from "@/lib/types";
import { CommitteeNav } from "@/components/CommitteeNav";
import { Notice } from "@/components/Notice";
import { StatusBadge } from "@/components/StatusBadge";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import {
  addItem, attend, closeMotion, markNotice, openMotion, removeItem, setItemOutcome, setMeetingStatus, updateItem, updateMeeting, vote, withdrawMotion,
} from "../actions";

export const metadata = { title: "Meeting" };

type Person = { full_name: string; email: string } | null;
type Item = MeetingItem & {
  applications: {
    id: string; number: string; status: AppStatus; owners: { full_name: string; email: string | null } | null;
    votes: { proposed_rating: number | null; recused: boolean }[];
  } | null;
};
type MotionRow = Motion & { motion_votes: { member_id: string; vote: MotionVote; profiles: Person }[] };

const VOTE_LABEL: Record<MotionVote, string> = { yes: "Yes", no: "No", abstain: "Abstain" };
const name = (p: Person) => p?.full_name || p?.email || "Member";

export default async function MeetingPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const here = `/committee/meetings/${id}`;
  const { supabase, profile } = await requireRole("committee", here);
  const isChair = hasRole(profile.role, "chair");

  const { data: m } = await supabase.from("meetings").select("*").eq("id", id).maybeSingle();
  if (!m) notFound();
  const meeting = m as Meeting;

  const [itemsRes, attRes, motionsRes, membersRes, settingsRes, candidatesRes] = await Promise.all([
    supabase.from("meeting_items")
      .select("*, applications(id, number, status, owners(full_name, email), votes(proposed_rating, recused))")
      .eq("meeting_id", id).is("removed_at", null).order("position").order("created_at"),
    supabase.from("meeting_attendance").select("*, profiles(full_name, email)").eq("meeting_id", id).order("joined_at"),
    supabase.from("motions").select("*, motion_votes(member_id, vote, profiles(full_name, email))").eq("meeting_id", id).order("opened_at"),
    supabase.from("profiles").select("id, full_name, email, role").in("role", ["committee", "chair", "admin"]).order("full_name"),
    supabase.from("settings").select("*").eq("id", 1).single(),
    isChair
      ? supabase.from("applications").select("id, number, status, boats(name, sail_number)")
        .in("status", ["received", "needs_info", "in_review", "appealed"]).order("received_at").limit(300)
      : Promise.resolve({ data: [] }),
  ]);
  const items = (itemsRes.data ?? []) as unknown as Item[];
  const attendance = (attRes.data ?? []) as (Attendance & { profiles: Person })[];
  const motions = (motionsRes.data ?? []) as unknown as MotionRow[];
  const members = (membersRes.data ?? []) as { id: string; full_name: string; email: string }[];
  const settings = settingsRes.data as (Settings & { max_remote?: number }) | null;
  const quorum = settings?.quorum ?? 3;
  const maxRemote = settings?.max_remote ?? 2;
  const onAgenda = new Set(items.map((i) => i.application_id).filter(Boolean));
  const candidates = ((candidatesRes.data ?? []) as unknown as { id: string; number: string; status: AppStatus; boats: { name: string | null; sail_number: string | null } }[])
    .filter((a) => !onAgenda.has(a.id));

  const present = attendance.filter((a) => !a.left_at);
  const me = present.find((a) => a.member_id === profile.id);
  const q = quorumCheck(present, quorum, maxRemote);
  const isOpen = meeting.status === "open";
  const editable = meeting.status === "planned" || meeting.status === "open";
  const openMotionRow = motions.find((x) => x.status === "open");
  const closedMotions = motions.filter((x) => x.status !== "open");
  const consentItems = items.filter((i) => i.consent);
  const discussItems = items.filter((i) => !i.consent);
  const pendingConsent = consentItems.filter((i) => i.outcome === "pending");
  const notice = noticeCheck(meeting.meets_at, meeting.notice_sent_at);
  const owners = items.map((i) => i.applications?.owners).filter((o): o is { full_name: string; email: string } => !!o?.email);
  const ownerEmails = [...new Set(owners.map((o) => o.email))];
  const when = new Date(meeting.meets_at).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short", timeZone: "America/Chicago" });
  const noticeHref = ownerEmails.length ? `mailto:?bcc=${encodeURIComponent(ownerEmails.join(","))}&subject=${encodeURIComponent(
    `South Texas PHRF Committee meeting ${formatDate(meeting.meets_at)}: your rating`)}&body=${encodeURIComponent(
    `Hello,\n\nThe South Texas PHRF Committee will review your boat's rating at its meeting on ${when} (Central time).` +
    (meeting.location ? `\n\nJoin here: ${meeting.location}` : "") +
    `\n\nYou are welcome to take part and to send the committee any information before then, but it is not required for the review to go ahead.\n\nSouth Texas PHRF Committee`)}` : null;

  const ItemRow = ({ it }: { it: Item }) => {
    const rec = it.applications ? summarizeVotes(it.applications.votes, quorum) : null;
    return (
      <div className="card" key={it.id} style={{ marginBottom: 8 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
          <div>
            <strong>{it.applications ? <Link href={`/committee/applications/${it.applications.id}`}>{it.title}</Link> : it.title}</strong>
            {it.applications && <> <StatusBadge status={it.applications.status} /></>}
          </div>
          <span className={`badge ${it.outcome === "approved" ? "badge-rated" : it.outcome === "pending" ? "" : "badge-needs_info"}`}>{OUTCOME_LABEL[it.outcome]}</span>
        </div>
        <p className="small" style={{ margin: "6px 0" }}>
          {rec && (rec.cast ? <>Recommendations: <strong>{rec.cast}</strong>, median <strong>{rec.median}</strong> (range {rec.low} to {rec.high}){rec.agreement ? ", members agree." : ", members differ."}</> : <span className="muted">No recommendations yet.</span>)}
          {it.proposed_rating != null && <> Proposed: <strong>{it.proposed_rating}{it.proposed_provisional ? "P" : ""}</strong>.</>}
        </p>
        {isChair && editable && it.outcome === "pending" && (
          <details>
            <summary className="small">Edit, move or remove</summary>
            <form action={updateItem} className="row" style={{ marginTop: 8 }}>
              <input type="hidden" name="meeting_id" value={id} />
              <input type="hidden" name="item_id" value={it.id} />
              <label style={{ flex: "1 1 220px" }}>Title<input name="title" defaultValue={it.title} /></label>
              <label style={{ flex: "0 1 110px" }}>Rating<input name="proposed_rating" inputMode="numeric" pattern="-?\d{1,3}" defaultValue={it.proposed_rating ?? ""} /></label>
              <label className="checkbox"><input type="checkbox" name="proposed_provisional" defaultChecked={it.proposed_provisional} /> P</label>
              <label className="checkbox"><input type="checkbox" name="consent" defaultChecked={it.consent} /> Consent agenda</label>
              <label style={{ flex: "1 1 100%" }}>Reason if a final rating moves more than 6 <span className="hint">optional; the owner sees it</span><input name="change_reason" defaultValue={it.change_reason ?? ""} /></label>
              <SubmitButton className="button secondary">Save</SubmitButton>
            </form>
            <div className="row" style={{ marginTop: 8 }}>
              {isOpen && !openMotionRow && (
                <form action={openMotion}>
                  <input type="hidden" name="meeting_id" value={id} />
                  <input type="hidden" name="kind" value="item" />
                  <input type="hidden" name="item_id" value={it.id} />
                  <input type="hidden" name="body" value={itemMotionText(it.title, it.proposed_rating, it.proposed_provisional)} />
                  <SubmitButton className="button">Move: {itemMotionText(it.title, it.proposed_rating, it.proposed_provisional)}</SubmitButton>
                </form>
              )}
              {isOpen && (["tabled", "rejected"] as const).map((o) => (
                <form action={setItemOutcome} key={o}>
                  <input type="hidden" name="meeting_id" value={id} />
                  <input type="hidden" name="item_id" value={it.id} />
                  <input type="hidden" name="outcome" value={o} />
                  <SubmitButton className="button secondary">Mark {OUTCOME_LABEL[o].toLowerCase()}</SubmitButton>
                </form>
              ))}
              <form action={removeItem}>
                <input type="hidden" name="meeting_id" value={id} />
                <input type="hidden" name="item_id" value={it.id} />
                <SubmitButton className="linkish small" confirm="Take this item off the agenda?">Remove from agenda</SubmitButton>
              </form>
            </div>
          </details>
        )}
        {isChair && editable && it.outcome !== "pending" && it.outcome !== "approved" && (
          <form action={setItemOutcome}>
            <input type="hidden" name="meeting_id" value={id} />
            <input type="hidden" name="item_id" value={it.id} />
            <input type="hidden" name="outcome" value="pending" />
            <SubmitButton className="linkish small">Put back to decide</SubmitButton>
          </form>
        )}
      </div>
    );
  };

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      {isOpen && <AutoRefresh seconds={8} />}
      <CommitteeNav role={profile.role} current="/committee/meetings" />
      <p className="small"><Link href="/committee/meetings">← All meetings</Link>{meeting.status === "closed" && <> · <Link href={`${here}/minutes`}>Minutes</Link></>}</p>
      <h1>{meeting.title} <span className={`badge ${isOpen ? "badge-in_review" : meeting.status === "closed" ? "badge-rated" : ""}`}>{MEETING_STATUS_LABEL[meeting.status]}</span></h1>
      <p>
        <strong>{when}</strong> (Central)
        {meeting.location && <> · {/^https?:\/\//.test(meeting.location)
          ? <a className="button" href={meeting.location} target="_blank" rel="noreferrer">Join the video call</a>
          : meeting.location}</>}
      </p>
      {meeting.notes && <p style={{ whiteSpace: "pre-wrap" }}>{meeting.notes}</p>}

      {isChair && (
        <div className="row" style={{ marginBottom: 16 }}>
          {(meeting.status === "planned" || meeting.status === "closed") && (
            <form action={setMeetingStatus}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="status" value="open" />
              <SubmitButton confirm={meeting.status === "closed" ? "Reopen this meeting to correct its record?" : undefined}>{meeting.status === "closed" ? "Reopen meeting" : "Start the meeting"}</SubmitButton></form>
          )}
          {isOpen && (
            <form action={setMeetingStatus}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="status" value="closed" />
              <SubmitButton className="button secondary" confirm="Close the meeting? Its record becomes the minutes.">Close the meeting</SubmitButton></form>
          )}
          {meeting.status === "planned" && (
            <form action={setMeetingStatus}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="status" value="cancelled" />
              <SubmitButton className="button secondary" confirm="Cancel this meeting?">Cancel meeting</SubmitButton></form>
          )}
          {meeting.status === "cancelled" && (
            <form action={setMeetingStatus}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="status" value="planned" />
              <SubmitButton className="button secondary">Put back on the schedule</SubmitButton></form>
          )}
        </div>
      )}

      {isOpen && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Who is here</h2>
          <div className="row" style={{ marginBottom: 8 }}>
            {me ? (
              <>
                <span>You are present ({me.remote ? "remote" : "in the room"}).</span>
                <form action={attend}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="here" value="1" /><input type="hidden" name="remote" value={me.remote ? "0" : "1"} />
                  <SubmitButton className="linkish small">Switch to {me.remote ? "in the room" : "remote"}</SubmitButton></form>
                <form action={attend}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="here" value="0" />
                  <SubmitButton className="linkish small">Leave</SubmitButton></form>
              </>
            ) : (
              <>
                <form action={attend}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="remote" value="1" />
                  <SubmitButton>I&apos;m here (on the call)</SubmitButton></form>
                <form action={attend}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="remote" value="0" />
                  <SubmitButton className="button secondary">I&apos;m here (in the room)</SubmitButton></form>
              </>
            )}
          </div>
          <p className="small" style={{ margin: 0 }}>
            Present: {present.length ? present.map((a) => `${name(a.profiles)}${a.remote ? " (remote)" : ""}`).join(", ") : "nobody yet"}.
            {" "}Not here: {members.filter((x) => !present.some((p) => p.member_id === x.id)).map((x) => x.full_name || x.email).join(", ") || "nobody"}.
          </p>
          {!q.hasQuorum && <p className="notice warn small" style={{ margin: "8px 0 0" }}>No quorum yet: {quorum} members must be present before a vote can be closed.</p>}
          {q.overRemoteCap && <p className="notice warn small" style={{ margin: "8px 0 0" }}>{q.remote} members are remote. The 2023 handbook (Art. IV 5) allows at most {maxRemote}; this will be noted in the minutes.</p>}
        </div>
      )}

      {(isOpen || motions.length > 0) && (
        <div className="card" id="motions">
          <h2 style={{ marginTop: 0 }}>Motions</h2>
          {openMotionRow ? (
            <div className="notice ok">
              <p style={{ marginTop: 0 }}><strong>Voting now:</strong> {openMotionRow.body}</p>
              {openMotionRow.kind === "consent" && (
                <ul className="small">{pendingConsent.map((i) => <li key={i.id}>{itemMotionText(i.title, i.proposed_rating, i.proposed_provisional)}</li>)}</ul>
              )}
              {me ? (
                <div className="row">
                  {(["yes", "no", "abstain"] as MotionVote[]).map((v) => {
                    const mine = openMotionRow.motion_votes.find((x) => x.member_id === profile.id)?.vote === v;
                    return (
                      <form action={vote} key={v}>
                        <input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="motion_id" value={openMotionRow.id} /><input type="hidden" name="vote" value={v} />
                        <SubmitButton className={mine ? "button" : "button secondary"} pendingText="…">{mine ? `✓ ${VOTE_LABEL[v]}` : VOTE_LABEL[v]}</SubmitButton>
                      </form>
                    );
                  })}
                </div>
              ) : <p className="small">Mark yourself present above to vote.</p>}
              <p className="small" style={{ marginBottom: 0 }}>
                {(["yes", "no", "abstain"] as MotionVote[]).map((v) => {
                  const who = openMotionRow.motion_votes.filter((x) => x.vote === v);
                  return `${VOTE_LABEL[v]} ${who.length}${who.length ? ` (${who.map((x) => name(x.profiles)).join(", ")})` : ""}`;
                }).join(" · ")}. Needs {quorum} yes.
              </p>
              {isChair && (
                <div className="row" style={{ marginTop: 8 }}>
                  <form action={closeMotion}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="motion_id" value={openMotionRow.id} />
                    <SubmitButton confirm="Close the vote and record the result?">Close the vote</SubmitButton></form>
                  <form action={withdrawMotion}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="motion_id" value={openMotionRow.id} />
                    <SubmitButton className="linkish small">Withdraw motion</SubmitButton></form>
                </div>
              )}
            </div>
          ) : isOpen && <p className="muted">No motion on the floor.</p>}

          {isChair && isOpen && !openMotionRow && (
            <div className="row" style={{ marginBottom: 12 }}>
              {pendingConsent.length > 0 && (
                <form action={openMotion}>
                  <input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="kind" value="consent" />
                  <input type="hidden" name="body" value={`Approve the consent agenda (${pendingConsent.length} item${pendingConsent.length === 1 ? "" : "s"})`} />
                  <SubmitButton>Move the consent agenda ({pendingConsent.length})</SubmitButton>
                </form>
              )}
              <form action={openMotion} className="row" style={{ flex: "1 1 320px" }}>
                <input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="kind" value="other" />
                <label style={{ flex: "1 1 220px" }}>Other motion<input name="body" placeholder="e.g. Approve the minutes of the last meeting" /></label>
                <SubmitButton className="button secondary">Open vote</SubmitButton>
              </form>
            </div>
          )}

          {closedMotions.length > 0 && (
            <table className="small">
              <thead><tr><th>Motion</th><th>Result</th><th>Votes</th></tr></thead>
              <tbody>
                {closedMotions.map((x) => (
                  <tr key={x.id}>
                    <td>{x.body}</td>
                    <td><span className={`badge ${x.status === "passed" ? "badge-rated" : "badge-needs_info"}`}>{MOTION_LABEL[x.status]}</span></td>
                    <td>{x.status === "withdrawn" ? "" : `${x.yes_count} yes, ${x.no_count} no, ${x.abstain_count} abstain; ${x.present_count} present (${x.remote_count} remote)`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <h2 id="agenda">Agenda</h2>
      <h3>Consent agenda <span className="hint">items members agree on, passed together in one motion</span></h3>
      {consentItems.length ? consentItems.map((it) => <ItemRow key={it.id} it={it} />) : <p className="small muted">Nothing yet. {isChair && "Tick “Consent agenda” on items where members already agree."}</p>}
      <h3>For discussion</h3>
      {discussItems.length ? discussItems.map((it) => <ItemRow key={it.id} it={it} />) : <p className="small muted">Nothing yet.</p>}

      {isChair && editable && (
        <div className="card stack">
          <h3 style={{ marginTop: 0 }}>Add to the agenda</h3>
          <form action={addItem} className="row">
            <input type="hidden" name="meeting_id" value={id} />
            <label style={{ flex: "1 1 300px" }}>Application
              <select name="application_id" required defaultValue="">
                <option value="" disabled>Choose an open application</option>
                {candidates.map((a) => <option key={a.id} value={a.id}>{a.number}: {a.boats?.name ?? ""} ({a.boats?.sail_number || "sail # needed"})</option>)}
              </select>
            </label>
            <SubmitButton className="button secondary">Add</SubmitButton>
          </form>
          <p className="small muted" style={{ margin: 0 }}>The proposed rating starts as the members&apos; median recommendation, with a P for new boats. You can change it.</p>
          <form action={addItem} className="row">
            <input type="hidden" name="meeting_id" value={id} />
            <label style={{ flex: "1 1 300px" }}>Other business<input name="title" placeholder="e.g. Approve minutes, fee for 2027, handbook amendment" /></label>
            <SubmitButton className="button secondary">Add</SubmitButton>
          </form>
        </div>
      )}

      {isChair && editable && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Owner notice</h3>
          <p className="small">
            Owners whose boats are on the agenda need at least two weeks&apos; email notice (handbook Art. IV 7): send it by{" "}
            <strong>{formatDate(notice.latestNotice.toISOString())}</strong>.{" "}
            {notice.sent ? (notice.ok ? <>Sent {formatDateTime(meeting.notice_sent_at)}. ✓</> : <span className="badge badge-needs_info">Sent {formatDateTime(meeting.notice_sent_at)}, less than two weeks ahead</span>)
              : notice.late ? <span className="badge badge-needs_info">Not sent, and less than two weeks remain</span> : "Not sent yet."}
          </p>
          <div className="row">
            {noticeHref ? <a className="button secondary" href={noticeHref}>Email the {ownerEmails.length} owner{ownerEmails.length === 1 ? "" : "s"} (opens your email)</a>
              : <span className="small muted">No owner emails on file for the agenda yet.</span>}
            <form action={markNotice}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="sent" value="1" />
              <SubmitButton className="button secondary">I sent it today</SubmitButton></form>
            {meeting.notice_sent_at && <form action={markNotice}><input type="hidden" name="meeting_id" value={id} /><input type="hidden" name="sent" value="0" />
              <SubmitButton className="linkish small">Clear</SubmitButton></form>}
          </div>
        </div>
      )}

      {isChair && editable && (
        <details className="card">
          <summary><strong>Edit meeting details</strong></summary>
          <form action={updateMeeting} className="stack" style={{ marginTop: 12 }}>
            <input type="hidden" name="meeting_id" value={id} />
            <div className="grid">
              <label>Title<input name="title" defaultValue={meeting.title} /></label>
              <label>Date and time (Central)<input name="meets_at" type="datetime-local" required defaultValue={isoToCentralInput(meeting.meets_at)} /></label>
              <label>Video call link or place<input name="location" defaultValue={meeting.location ?? ""} /></label>
            </div>
            <label>Agenda and minutes notes<textarea name="notes" defaultValue={meeting.notes ?? ""} /></label>
            <div><SubmitButton className="button secondary">Save details</SubmitButton></div>
          </form>
        </details>
      )}
    </>
  );
}
