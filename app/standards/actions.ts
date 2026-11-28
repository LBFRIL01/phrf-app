"use server";
import { back, requireRole } from "@/lib/auth";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveStandard(f: FormData) {
  const { supabase } = await requireRole("admin", "/standards");
  const id = s(f, "id");
  const design = s(f, "design");
  const ratingText = s(f, "rating");
  const ret = s(f, "return") || "/standards";
  if (!design) back(ret, "error", "The design can't be blank.");
  if (ratingText && !/^-?\d{1,3}$/.test(ratingText)) back(ret, "error", "The rating must be a whole number of seconds per mile.");
  const patch = { design, rating: ratingText ? Number.parseInt(ratingText, 10) : null, notes: s(f, "notes") || null };
  const { error } = id
    ? await supabase.from("standard_ratings").update(patch).eq("id", id)
    : await supabase.from("standard_ratings").insert(patch);
  if (error) back(ret, "error", error.message);
  back(ret, "ok", id ? `Saved ${design}.` : `Added ${design}.`);
}

export async function toggleStandard(f: FormData) {
  const { supabase } = await requireRole("admin", "/standards");
  const hide = s(f, "hide") === "1";
  const ret = s(f, "return") || "/standards";
  const { error } = await supabase.from("standard_ratings")
    .update({ hidden_at: hide ? new Date().toISOString() : null }).eq("id", s(f, "id"));
  if (error) back(ret, "error", error.message);
  back(ret, "ok", hide ? "Hidden from the list. Show hidden lines to bring it back." : "Back on the list.");
}
