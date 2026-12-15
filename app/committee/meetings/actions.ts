"use server";
import { back, requireRole } from "@/lib/auth";
import { centralToIso } from "@/lib/labels";
import { summarizeVotes } from "@/lib/voting";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const intOrNull = (v: string) => (v === "" ? null : Number.parseInt(v, 10));
const LIST = "/committee/meetings";
const page = (id: string) => `${LIST}/${id}`;

export async function createMeeting(f: FormData) {
  const { supabase, profile } = await requireRole("chair", LIST);
  const title = s(f, "title") || "PHRF Committee meeting";
  const meetsAt = centralToIso(s(f, "meets_at"));
  if (!meetsAt) back(LIST, "error", "Choose the meeting date and time.");
  const { data, error } = await supabase.from("meetings")
    .insert({ title, meets_at: meetsAt, location: s(f, "location") || null, notes: s(f, "notes") || null, created_by: profile.id })
    .select("id").single();
  if (error || !data) back(LIST, "error", error?.message ?? "Could not schedule the meeting.");
  if (f.get("announce") === "on") {
    const when = new Date(meetsAt).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short", timeZone: "America/Chicago" });
    await supabase.from("announcements").insert({
      title: `${title}: ${when}`, audience: "public", meeting_id: data.id, author_id: profile.id,
      body: `The South Texas PHRF Committee will meet on ${when} (Central time). Members are welcome to attend.` +
        (s(f, "location") ? `\n\nWhere: ${s(f, "location")}` : ""),
    });
  }
  back(page(data.id), "ok", "Meeting scheduled. Add applications to the agenda below.");
}

export async function updateMeeting(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const meetsAt = centralToIso(s(f, "meets_at"));
  if (!meetsAt) back(page(id), "error", "Choose the meeting date and time.");
  const { error } = await supabase.from("meetings")
    .update({ title: s(f, "title") || "PHRF Committee meeting", meets_at: meetsAt, location: s(f, "location") || null, notes: s(f, "notes") || null })
    .eq("id", id);
  if (error) back(page(id), "error", error.message);
  back(page(id), "ok", "Meeting details saved.");
}

export async function setMeetingStatus(f: FormData) {
  const id = s(f, "meeting_id");
  const status = s(f, "status");
  const { supabase } = await requireRole("chair", page(id));
  const { error } = await supabase.rpc("set_meeting_status", { p_meeting: id, p_status: status });
  if (error) back(page(id), "error", error.message);
  const msg: Record<string, string> = {
    open: "The meeting has started. Members can now mark themselves present and vote.",
    closed: "The meeting is closed and its minutes are ready.",
    cancelled: "Meeting cancelled.",
    planned: "Meeting put back on the schedule.",
  };
  back(page(id), "ok", msg[status] ?? "Saved.");
}

export async function markNotice(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const { error } = await supabase.rpc("mark_meeting_notice", { p_meeting: id, p_sent: s(f, "sent") !== "0" });
  if (error) back(page(id), "error", error.message);
  back(page(id), "ok", s(f, "sent") === "0" ? "Notice date cleared." : "Recorded that owners were notified today.");
}

/** Add an application (from the meeting page or the application's own page) or another item. */
export async function addItem(f: FormData) {
  const id = s(f, "meeting_id");
  const from = s(f, "from") || page(id);
  const { supabase } = await requireRole("chair", from);
  if (!id) back(from, "error", "Choose a meeting.");
  const appId = s(f, "application_id");
  let title = s(f, "title");
  let proposed: number | null = intOrNull(s(f, "proposed_rating"));
  // "yes" / "no", or left out to work it out: new boats and boats still on a P rating get a P (Art. V 10)
  let provisional = s(f, "provisional") === "yes";
  if (appId) {
    const { data: app } = await supabase.from("applications")
      .select("number, boat_id, boats(name, sail_number), votes(proposed_rating, recused)").eq("id", appId).single();
    const a = app as unknown as { number: string; boat_id: string; boats: { name: string | null; sail_number: string | null }; votes: { proposed_rating: number | null; recused: boolean }[] } | null;
    if (!a) back(from, "error", "Application not found.");
    title ||= `${a.boats?.name || "Boat"} (${a.boats?.sail_number || "sail # needed"}), ${a.number}`;
    if (proposed === null) {
      proposed = summarizeVotes(a.votes, 0).median;
    }
    if (!s(f, "provisional")) {
      const { data: current } = await supabase.from("ratings").select("provisional").eq("boat_id", a.boat_id).is("withdrawn_at", null);
      provisional = !current?.length || current.some((r) => r.provisional);
    }
  }
  if (!title) back(from, "error", "Give the item a title.");
  const { count } = await supabase.from("meeting_items").select("id", { count: "exact", head: true }).eq("meeting_id", id);
  const { error } = await supabase.from("meeting_items").insert({
    meeting_id: id, application_id: appId || null, title, position: (count ?? 0) + 1,
    proposed_rating: proposed, proposed_provisional: provisional, consent: false,
  });
  if (error) back(from, "error", error.message.includes("meeting_items_one_app") ? "That application is already on this agenda." : error.message);
  back(from, "ok", "Added to the agenda.");
}

export async function updateItem(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const rating = intOrNull(s(f, "proposed_rating"));
  if (rating !== null && Number.isNaN(rating)) back(page(id), "error", "The proposed rating must be a number.");
  const { error } = await supabase.from("meeting_items").update({
    title: s(f, "title"), proposed_rating: rating, proposed_provisional: f.get("proposed_provisional") === "on",
    consent: f.get("consent") === "on", change_reason: s(f, "change_reason") || null,
  }).eq("id", s(f, "item_id"));
  if (error) back(page(id), "error", error.message);
  back(page(id) + "#agenda", "ok", "Agenda item saved.");
}

export async function removeItem(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const { error } = await supabase.from("meeting_items").update({ removed_at: new Date().toISOString() }).eq("id", s(f, "item_id"));
  if (error) back(page(id), "error", error.message);
  back(page(id) + "#agenda", "ok", "Removed from the agenda.");
}

export async function setItemOutcome(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const { error } = await supabase.rpc("set_item_outcome", { p_item: s(f, "item_id"), p_outcome: s(f, "outcome") });
  if (error) back(page(id), "error", error.message);
  back(page(id) + "#agenda", "ok", "Outcome recorded.");
}

export async function attend(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("committee", page(id));
  const here = s(f, "here") !== "0";
  const { error } = await supabase.rpc("attend_meeting", { p_meeting: id, p_here: here, p_remote: s(f, "remote") !== "0" });
  if (error) back(page(id), "error", error.message);
  back(page(id), "ok", here ? "You are marked present." : "You have left the meeting.");
}

export async function openMotion(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const kind = s(f, "kind");
  const body = s(f, "body");
  if (!body) back(page(id), "error", "Write the motion.");
  const { error } = await supabase.rpc("open_motion", { p_meeting: id, p_kind: kind, p_body: body, p_item: s(f, "item_id") || null });
  if (error) back(page(id), "error", error.message);
  back(page(id) + "#motions", "ok", "Motion is open. Members present can vote now.");
}

export async function vote(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("committee", page(id));
  const { error } = await supabase.rpc("vote_on_motion", { p_motion: s(f, "motion_id"), p_vote: s(f, "vote") });
  if (error) back(page(id), "error", error.message);
  back(page(id) + "#motions", "ok", "Your vote is recorded. You can change it until the chair closes the vote.");
}

export async function closeMotion(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const { data, error } = await supabase.rpc("close_motion", { p_motion: s(f, "motion_id") });
  if (error) back(page(id), "error", error.message);
  back(page(id) + "#motions", "ok", data === "passed" ? "Motion passed. Approved ratings are now published." : "Motion failed.");
}

export async function withdrawMotion(f: FormData) {
  const id = s(f, "meeting_id");
  const { supabase } = await requireRole("chair", page(id));
  const { error } = await supabase.rpc("withdraw_motion", { p_motion: s(f, "motion_id") });
  if (error) back(page(id), "error", error.message);
  back(page(id) + "#motions", "ok", "Motion withdrawn.");
}
