"use server";
import { back, requireRole } from "@/lib/auth";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const eventPath = (id: string) => `/races/${id}`;

export async function enterEvent(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = s(f, "return") || `${eventPath(eventId)}/enter`;
  const { supabase } = await requireRole("owner", ret);
  const boat = s(f, "boat_id");
  const { error } = await supabase.rpc("enter_event", {
    p: {
      event_id: eventId, class_id: s(f, "class_id"), boat_id: boat === "other" ? "" : boat,
      sail_number: s(f, "sail_number"), boat_name: s(f, "boat_name"), design: s(f, "design"),
      skipper_name: s(f, "skipper_name"), club: s(f, "club"), email: s(f, "email"), phone: s(f, "phone"),
      crew: s(f, "crew"), emergency_contact: s(f, "emergency_contact"), emergency_phone: s(f, "emergency_phone"),
      waiver: f.get("waiver") === "on", notes: s(f, "notes"),
    },
  });
  if (error) back(ret, "error", error.message);
  back(s(f, "done") || eventPath(eventId), "ok", "You're entered. Your entry is on the entry list below.");
}

export async function withdrawMyEntry(f: FormData) {
  const eventId = s(f, "event_id");
  const { supabase } = await requireRole("owner", eventPath(eventId));
  const { error } = await supabase.rpc("set_entry_status", { p_entry: s(f, "entry_id"), p_status: "withdrawn" });
  if (error) back(eventPath(eventId), "error", error.message);
  back(eventPath(eventId), "ok", "Your entry is withdrawn. Ask the race committee if you want it back.");
}

export async function saveMyEntryDetails(f: FormData) {
  const eventId = s(f, "event_id");
  const { supabase } = await requireRole("owner", eventPath(eventId));
  const patch = {
    email: s(f, "email") || null, phone: s(f, "phone") || null, crew: s(f, "crew") || null,
    emergency_contact: s(f, "emergency_contact") || null, emergency_phone: s(f, "emergency_phone") || null, notes: s(f, "notes") || null,
  };
  const { error } = await supabase.from("entry_details").update(patch).eq("entry_id", s(f, "entry_id"));
  if (error) back(eventPath(eventId), "error", error.message);
  back(eventPath(eventId), "ok", "Your crew and contact details are saved.");
}

export async function fileProtest(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = `${eventPath(eventId)}/protest`;
  const { supabase } = await requireRole("owner", ret);
  const { error } = await supabase.rpc("file_protest", {
    p: {
      event_id: eventId, race_id: s(f, "race_id"), kind: s(f, "kind"), protestor_entry: s(f, "protestor_entry"),
      protestor_name: s(f, "protestor_name"), protestees: s(f, "protestees"), incident: s(f, "incident"),
      rules: s(f, "rules"), witnesses: s(f, "witnesses"),
    },
  });
  if (error) back(ret, "error", error.message);
  back(eventPath(eventId), "ok", "Your protest is filed. The race committee will post the hearing time on this page.");
}

export async function volunteer(f: FormData) {
  const eventId = s(f, "event_id");
  const { supabase } = await requireRole("owner", eventPath(eventId));
  const join = s(f, "join") === "1";
  const { error } = await supabase.rpc("volunteer_signup", { p_slot: s(f, "slot_id"), p_join: join });
  if (error) back(`${eventPath(eventId)}#volunteers`, "error", error.message);
  back(`${eventPath(eventId)}#volunteers`, "ok", join ? "Thank you! You're signed up." : "You're off that job.");
}
