// Committee meetings: record types, labels and the handbook checks shown on
// the meeting page. Pure, so the checks can be unit tested.

export type MeetingStatus = "planned" | "open" | "closed" | "cancelled";
export type ItemOutcome = "pending" | "approved" | "rejected" | "tabled";
export type MotionStatus = "open" | "passed" | "failed" | "withdrawn";
export type MotionKind = "consent" | "item" | "other";
export type MotionVote = "yes" | "no" | "abstain";
export type Audience = "committee" | "public";

export interface Meeting {
  id: string; title: string; meets_at: string; location: string | null; notes: string | null; status: MeetingStatus;
  notice_sent_at: string | null; created_at: string; opened_at: string | null; closed_at: string | null;
}
export interface MeetingItem {
  id: string; meeting_id: string; application_id: string | null; title: string; position: number; consent: boolean;
  proposed_rating: number | null; proposed_provisional: boolean; change_reason: string | null; outcome: ItemOutcome;
  created_at: string; removed_at: string | null;
}
export interface Attendance { meeting_id: string; member_id: string; remote: boolean; joined_at: string; left_at: string | null }
export interface Motion {
  id: string; meeting_id: string; item_id: string | null; kind: MotionKind; body: string; status: MotionStatus;
  opened_at: string; closed_at: string | null; yes_count: number | null; no_count: number | null;
  abstain_count: number | null; present_count: number | null; remote_count: number | null;
}
export interface Announcement {
  id: string; title: string; body: string; audience: Audience; pinned: boolean; meeting_id: string | null;
  author_id: string | null; created_at: string; hidden_at: string | null;
}
export interface CommitteeDocument {
  id: string; title: string; category: string; audience: Audience; storage_path: string; file_name: string;
  content_type: string | null; size_bytes: number | null; uploaded_by: string | null; created_at: string; hidden_at: string | null;
}

export const MEETING_STATUS_LABEL: Record<MeetingStatus, string> = {
  planned: "Scheduled", open: "In progress", closed: "Closed", cancelled: "Cancelled",
};
export const OUTCOME_LABEL: Record<ItemOutcome, string> = {
  pending: "To decide", approved: "Approved", rejected: "Not approved", tabled: "Tabled",
};
export const MOTION_LABEL: Record<MotionStatus, string> = {
  open: "Voting now", passed: "Passed", failed: "Failed", withdrawn: "Withdrawn",
};
export const DOC_CATEGORIES = ["Handbook and rules", "Minutes", "Forms", "Rating lists", "Correspondence", "Other"];

const DAY = 24 * 3600 * 1000;

/** Handbook Art. IV 7: owners under review need two weeks' email notice of the meeting. */
export function noticeCheck(meetsAt: string, noticeSentAt: string | null, now = new Date()) {
  const meets = new Date(meetsAt).getTime();
  const latestNotice = new Date(meets - 14 * DAY);
  if (noticeSentAt) {
    const ok = meets - new Date(noticeSentAt).getTime() >= 14 * DAY - 60_000;
    return { ok, latestNotice, sent: true, late: !ok };
  }
  return { ok: false, latestNotice, sent: false, late: now.getTime() > latestNotice.getTime() };
}

/** Handbook Art. IV 5: 3 present, at most 2 remote, 3 yes votes. */
export function quorumCheck(present: { remote: boolean }[], quorum: number, maxRemote: number) {
  const remote = present.filter((p) => p.remote).length;
  return {
    present: present.length,
    remote,
    hasQuorum: present.length >= quorum,
    overRemoteCap: remote > maxRemote,
    yesNeeded: quorum,
  };
}

/** The usual wording of a motion for an agenda item with a proposed rating. */
export function itemMotionText(title: string, rating: number | null, provisional: boolean): string {
  return rating == null ? `Approve: ${title}` : `Rate ${title} at ${rating}${provisional ? "P" : ""}`;
}
