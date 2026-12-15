"use server";
import { back, requireRole } from "@/lib/auth";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const PAGE = "/announcements";
const audience = (f: FormData) => (s(f, "audience") === "public" ? "public" : "committee");

export async function postAnnouncement(f: FormData) {
  const { supabase, profile } = await requireRole("committee", PAGE);
  const title = s(f, "title");
  if (!title) back(PAGE, "error", "Give the announcement a title.");
  const { error } = await supabase.from("announcements").insert({
    title, body: s(f, "body"), audience: audience(f), pinned: f.get("pinned") === "on", author_id: profile.id,
  });
  if (error) back(PAGE, "error", error.message);
  back(PAGE, "ok", audience(f) === "public" ? "Posted. It also shows on the Boats & ratings page." : "Posted for the committee.");
}

export async function toggleAnnouncement(f: FormData) {
  const { supabase } = await requireRole("committee", PAGE);
  const field = s(f, "field");
  const on = s(f, "on") === "1";
  const change = field === "pinned" ? { pinned: on } : { hidden_at: on ? new Date().toISOString() : null };
  const { error, count } = await supabase.from("announcements").update(change, { count: "exact" }).eq("id", s(f, "id"));
  if (error) back(PAGE, "error", error.message);
  if (!count) back(PAGE, "error", "Only the author or the chair can change that post.");
  back(PAGE, "ok", "Saved.");
}

export async function toggleDocument(f: FormData) {
  const { supabase } = await requireRole("committee", PAGE);
  const field = s(f, "field");
  const change = field === "audience"
    ? { audience: s(f, "value") === "public" ? "public" : "committee" }
    : { hidden_at: s(f, "value") === "1" ? new Date().toISOString() : null };
  const { error, count } = await supabase.from("committee_documents").update(change, { count: "exact" }).eq("id", s(f, "id"));
  if (error) back(PAGE + "#documents", "error", error.message);
  if (!count) back(PAGE + "#documents", "error", "Only the person who uploaded it or the chair can change that document.");
  back(PAGE + "#documents", "ok", "Saved.");
}
