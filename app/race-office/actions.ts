"use server";
import { back, requireRaceOfficer } from "@/lib/auth";
import { centralToIso } from "@/lib/labels";
import { CODE_LIST, formatTime, parseTime, type Code } from "@/lib/scoring";
import { courseTotal, parseMarkList, type Mark } from "@/lib/marks";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const orNull = (v: string) => (v === "" ? null : v);
const numOrNull = (v: string) => (v === "" ? null : Number(v));
const ev = (id: string, sub = "") => `/race-office/events/${id}${sub}`;
const check = (ret: string, error: { message: string } | null) => { if (error) back(ret, "error", error.message); };

// ---------------------------------------------------------------------------
// Events and series
// ---------------------------------------------------------------------------
export async function saveEvent(f: FormData) {
  const id = s(f, "id");
  const ret = id ? ev(id) : "/race-office";
  const { supabase } = await requireRaceOfficer(ret);
  const patch: Record<string, unknown> = {
    name: s(f, "name"), starts_on: s(f, "starts_on"), ends_on: orNull(s(f, "ends_on")), series_id: orNull(s(f, "series_id")),
    venue: orNull(s(f, "venue")), host_club: orNull(s(f, "host_club")), organizing_authority: orNull(s(f, "organizing_authority")),
    race_officers: orNull(s(f, "race_officers")), contacts: orNull(s(f, "contacts")), description: orNull(s(f, "description")),
    entry_fee: orNull(s(f, "entry_fee")), entry_closes_on: orNull(s(f, "entry_closes_on")),
  };
  if (id) {
    Object.assign(patch, {
      status: s(f, "status") || "draft", scoring_method: s(f, "scoring_method") || "tod",
      tot_a: Number(s(f, "tot_a") || 650), tot_b: Number(s(f, "tot_b") || 550), discard_rule: s(f, "discard_rule"),
      require_rating: f.get("require_rating") === "on", protest_minutes: Number(s(f, "protest_minutes") || 60),
    });
  }
  if (!patch.name || !patch.starts_on) back(ret, "error", "An event needs a name and a start date.");
  if (id) {
    const { error } = await supabase.from("events").update(patch).eq("id", id);
    check(ret, error);
    back(ret, "ok", "Event saved.");
  }
  const { data, error } = await supabase.from("events").insert(patch).select("id").single();
  check(ret, error);
  // a new event starts with one class, so entries have somewhere to go
  await supabase.from("event_classes").insert({ event_id: data!.id, name: "PHRF" });
  back(ev(data!.id), "ok", "Event created as a draft. Add classes, races and notices, then open entries.");
}

export async function saveSeries(f: FormData) {
  const { supabase } = await requireRaceOfficer("/race-office");
  const id = s(f, "id");
  const patch = { name: s(f, "name"), season: numOrNull(s(f, "season")), description: orNull(s(f, "description")), discard_rule: s(f, "discard_rule") };
  if (!patch.name) back("/race-office", "error", "A series needs a name.");
  const { error } = id ? await supabase.from("series").update(patch).eq("id", id) : await supabase.from("series").insert(patch);
  check("/race-office", error);
  back("/race-office", "ok", id ? "Series saved." : "Series added.");
}

export async function setResults(f: FormData) {
  const id = s(f, "event_id");
  const { supabase } = await requireRaceOfficer(ev(id));
  const status = s(f, "status");
  const { error } = await supabase.rpc("set_results_status", { p_event: id, p_status: status });
  check(ev(id, "/races"), error);
  back(ev(id, "/races"), "ok", status === "hidden" ? "Results taken down." : `Results posted as ${status}.`);
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------
export async function saveCourse(f: FormData) {
  const ret = "/race-office/courses";
  const { supabase } = await requireRaceOfficer(ret);
  const id = s(f, "id");
  const refTime = parseTime(s(f, "pursuit_ref_time"));
  const { data: md } = await supabase.from("race_marks").select("code, lat, lon").is("hidden_at", null);
  const marks = ((md ?? []) as Mark[]).map((m) => ({ ...m, lat: Number(m.lat), lon: Number(m.lon) }));
  const { codes, unknown } = parseMarkList(s(f, "mark_list"), marks);
  if (unknown.length) back(ret, "error", `Not on the mark list: ${unknown.join(", ")}. Add the mark first, or check the spelling.`);
  const fromMarks = f.get("distance_from_marks") === "on";
  const startFinish = numOrNull(s(f, "start_finish_nm")) ?? 0;
  if (startFinish < 0) back(ret, "error", "The start and finish distance can't be negative.");
  const total = courseTotal(codes, marks, startFinish);
  if (fromMarks && total == null) back(ret, "error", "List at least two marks to work out the distance from them.");
  const patch = {
    name: s(f, "name"), description: orNull(s(f, "description")),
    mark_codes: codes.length ? codes : null, marks: codes.length ? codes.join(" – ") : null,
    distance_from_marks: fromMarks, start_finish_nm: startFinish,
    distance_nm: fromMarks ? total : numOrNull(s(f, "distance_nm")), chart_url: orNull(s(f, "chart_url")),
    pursuit_ref_rating: Number(s(f, "pursuit_ref_rating") || 225), pursuit_ref_time: formatTime(refTime ?? 64800),
    sort_order: Number(s(f, "sort_order") || 0),
  };
  if (!patch.name) back(ret, "error", "A course needs a name.");
  if (patch.distance_nm != null && !(patch.distance_nm > 0)) back(ret, "error", "The distance must be more than 0.");
  const { error } = id ? await supabase.from("courses").update(patch).eq("id", id) : await supabase.from("courses").insert(patch);
  check(ret, error);
  back(ret, "ok", `Course ${patch.name} ${id ? "saved" : "added"}${fromMarks ? `: ${total} nm from the marks` : ""}.`);
}

export async function saveMark(f: FormData) {
  const ret = "/race-office/courses#marks";
  const { supabase } = await requireRaceOfficer(ret);
  const id = s(f, "id");
  const lat = Number(s(f, "lat"));
  const lon = Number(s(f, "lon"));
  if (!s(f, "code")) back(ret, "error", "A mark needs a name or number.");
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !s(f, "lat") || !s(f, "lon")) {
    back(ret, "error", "Give the position in decimal degrees, e.g. 27.7926 and -97.3883 (west is negative).");
  }
  const patch = { code: s(f, "code"), description: orNull(s(f, "description")), lat, lon, sort_order: Number(s(f, "sort_order") || 0) };
  const { error } = id ? await supabase.from("race_marks").update(patch).eq("id", id) : await supabase.from("race_marks").insert(patch);
  check(ret, error);
  back(ret, "ok", `Mark ${patch.code} saved. Courses that use it get their distance worked out again when you next save them.`);
}

export async function hideMark(f: FormData) {
  const ret = "/race-office/courses#marks";
  const { supabase } = await requireRaceOfficer(ret);
  const { error } = await supabase.from("race_marks").update({ hidden_at: new Date().toISOString() }).eq("id", s(f, "id"));
  check(ret, error);
  back(ret, "ok", "Mark taken off the list.");
}

export async function toggleCourse(f: FormData) {
  const ret = "/race-office/courses";
  const { supabase } = await requireRaceOfficer(ret);
  const hide = s(f, "hide") === "1";
  const { error } = await supabase.from("courses").update({ hidden_at: hide ? new Date().toISOString() : null }).eq("id", s(f, "id"));
  check(ret, error);
  back(ret, "ok", hide ? "Course hidden." : "Course back in the library.");
}

// ---------------------------------------------------------------------------
// Classes, notices, volunteers
// ---------------------------------------------------------------------------
export async function saveClass(f: FormData) {
  const eventId = s(f, "event_id");
  const { supabase } = await requireRaceOfficer(ev(eventId));
  const id = s(f, "id");
  const patch = {
    event_id: eventId, name: s(f, "name"), configuration: s(f, "configuration") || "Spinnaker",
    min_rating: numOrNull(s(f, "min_rating")), max_rating: numOrNull(s(f, "max_rating")),
    start_order: Number(s(f, "start_order") || 0), notes: orNull(s(f, "notes")),
  };
  if (!patch.name) back(ev(eventId), "error", "A class needs a name.");
  const { error } = id ? await supabase.from("event_classes").update(patch).eq("id", id) : await supabase.from("event_classes").insert(patch);
  check(ev(eventId), error);
  back(ev(eventId) + "#classes", "ok", "Class saved.");
}

export async function hideClass(f: FormData) {
  const eventId = s(f, "event_id");
  const { supabase } = await requireRaceOfficer(ev(eventId));
  const { error } = await supabase.from("event_classes").update({ hidden_at: new Date().toISOString() }).eq("id", s(f, "id"));
  check(ev(eventId), error);
  back(ev(eventId) + "#classes", "ok", "Class removed from the event. Its boats show as not yet in a class.");
}

export async function postNotice(f: FormData) {
  const eventId = s(f, "event_id");
  const { supabase } = await requireRaceOfficer(ev(eventId));
  const patch = { event_id: eventId, kind: s(f, "kind") || "notice", title: s(f, "title"), body: orNull(s(f, "body")), url: orNull(s(f, "url")) };
  if (!patch.title) back(ev(eventId), "error", "A notice needs a title.");
  const { error } = await supabase.from("event_notices").insert(patch);
  check(ev(eventId), error);
  back(ev(eventId) + "#notices", "ok", "Posted on the notice board with today's time.");
}

export async function toggleNotice(f: FormData) {
  const eventId = s(f, "event_id");
  const { supabase } = await requireRaceOfficer(ev(eventId));
  const hide = s(f, "hide") === "1";
  const { error } = await supabase.from("event_notices").update({ hidden_at: hide ? new Date().toISOString() : null }).eq("id", s(f, "id"));
  check(ev(eventId), error);
  back(ev(eventId) + "#notices", "ok", hide ? "Notice taken down (it is kept and can be put back)." : "Notice back up.");
}

export async function saveVolunteer(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = ev(eventId, "/people");
  const { supabase } = await requireRaceOfficer(ret);
  const id = s(f, "id");
  const patch: Record<string, unknown> = {
    event_id: eventId, job: s(f, "job"), volunteer_name: orNull(s(f, "volunteer_name")),
    hours: numOrNull(s(f, "hours")), notes: orNull(s(f, "notes")),
  };
  if (!patch.volunteer_name) patch.profile_id = null;
  if (!patch.job) back(ret, "error", "Say what the job is.");
  const { error } = id ? await supabase.from("event_volunteers").update(patch).eq("id", id) : await supabase.from("event_volunteers").insert(patch);
  check(ret, error);
  back(ret, "ok", "Volunteer list saved.");
}

export async function hideVolunteer(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = ev(eventId, "/people");
  const { supabase } = await requireRaceOfficer(ret);
  const { error } = await supabase.from("event_volunteers").update({ hidden_at: new Date().toISOString() }).eq("id", s(f, "id"));
  check(ret, error);
  back(ret, "ok", "Job removed from the list.");
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------
export async function addEntry(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = ev(eventId, "/entries");
  const { supabase } = await requireRaceOfficer(ret);
  const { error } = await supabase.rpc("enter_event", {
    p: {
      event_id: eventId, class_id: s(f, "class_id"), boat_id: s(f, "boat_id"), sail_number: s(f, "sail_number"),
      boat_name: s(f, "boat_name"), design: s(f, "design"), skipper_name: s(f, "skipper_name"), club: s(f, "club"),
      email: s(f, "email"), phone: s(f, "phone"), waiver: f.get("waiver") === "on",
    },
  });
  check(ret, error);
  back(ret, "ok", "Entry added.");
}

export async function updateEntry(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = ev(eventId, "/entries");
  const { supabase } = await requireRaceOfficer(ret);
  const id = s(f, "id");
  const { data: cur } = await supabase.from("event_entries").select("rating").eq("id", id).single();
  const rating = numOrNull(s(f, "rating"));
  const patch: Record<string, unknown> = {
    class_id: orNull(s(f, "class_id")), skipper_name: s(f, "skipper_name"), sail_number: orNull(s(f, "sail_number")),
    boat_name: orNull(s(f, "boat_name")), paid: f.get("paid") === "on",
    checked_in_at: f.get("checked_in") === "on" ? (s(f, "checked_in_at") || new Date().toISOString()) : null,
  };
  if (rating !== (cur?.rating ?? null)) { patch.rating = rating; patch.rating_note = "Rating set by race officer"; }
  if (!patch.skipper_name) back(ret, "error", "The skipper's name can't be blank.");
  const { error } = await supabase.from("event_entries").update(patch).eq("id", id);
  check(ret, error);
  back(ret, "ok", "Entry saved.");
}

export async function setEntryStatus(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = ev(eventId, "/entries");
  const { supabase } = await requireRaceOfficer(ret);
  const { error } = await supabase.rpc("set_entry_status", { p_entry: s(f, "id"), p_status: s(f, "status") });
  check(ret, error);
  back(ret, "ok", s(f, "status") === "withdrawn" ? "Entry withdrawn (kept on record)." : "Entry reinstated.");
}

export async function refreshRatings(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = ev(eventId, "/entries");
  const { supabase } = await requireRaceOfficer(ret);
  const { data, error } = await supabase.rpc("refresh_entry_ratings", { p_event: eventId });
  check(ret, error);
  back(ret, "ok", `Took the current PHRF rating again for ${data} entries (ratings you set by hand were left alone).`);
}

// ---------------------------------------------------------------------------
// Races, finishes, protests
// ---------------------------------------------------------------------------
export async function saveRace(f: FormData) {
  const eventId = s(f, "event_id");
  const id = s(f, "id");
  const ret = id ? ev(eventId, `/races/${id}`) : ev(eventId, "/races");
  const { supabase } = await requireRaceOfficer(ret);
  const courseId = orNull(s(f, "course_id"));
  const { data: course } = courseId ? await supabase.from("courses").select("*").eq("id", courseId).single() : { data: null };
  const refTime = parseTime(s(f, "pursuit_ref_time"));
  const patch: Record<string, unknown> = {
    event_id: eventId, number: Number(s(f, "number")), sailed_on: orNull(s(f, "sailed_on")), course_id: courseId,
    course_name: orNull(s(f, "course_name")) ?? course?.name ?? null,
    distance_nm: numOrNull(s(f, "distance_nm")) ?? course?.distance_nm ?? null,
    start_type: s(f, "start_type") || "class", notes: orNull(s(f, "notes")),
    pursuit_ref_rating: numOrNull(s(f, "pursuit_ref_rating")), pursuit_ref_time: refTime == null ? null : formatTime(refTime),
  };
  if (id) patch.status = s(f, "status") || "scheduled";
  if (!(Number(patch.number) > 0)) back(ret, "error", "Give the race a number.");
  let raceId = id;
  if (id) {
    const { error } = await supabase.from("races").update(patch).eq("id", id);
    check(ret, error);
  } else {
    const { data, error } = await supabase.from("races").insert(patch).select("id").single();
    check(ret, error);
    raceId = data!.id;
  }
  // class start times: "start_<classId>" fields
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("start_")) continue;
    const classId = k.slice(6);
    const t = parseTime(String(v));
    if (t == null) await supabase.from("race_starts").delete().eq("race_id", raceId).eq("class_id", classId);
    else await supabase.from("race_starts").upsert({ race_id: raceId, class_id: classId, start_time: formatTime(t) });
  }
  back(ev(eventId, `/races/${raceId}`), "ok", id ? "Race saved." : "Race added. Set the start times, then record finishes.");
}

/** From the finish recorder: [{ entryId, time: "19:02:03" }]. Returns what happened, for the phone screen. */
export async function recordFinishes(raceId: string, items: { entryId: string; time: string }[]) {
  const { supabase } = await requireRaceOfficer("/race-office");
  const rows = items.filter((x) => parseTime(x.time) != null)
    .map((x) => ({ race_id: raceId, entry_id: x.entryId, finish_time: formatTime(parseTime(x.time)), code: null }));
  if (!rows.length) return { ok: true, saved: 0 };
  const { error } = await supabase.from("race_finishes").upsert(rows, { onConflict: "race_id,entry_id" });
  if (error) return { ok: false, error: error.message };
  await supabase.from("races").update({ status: "sailed" }).eq("id", raceId).eq("status", "scheduled");
  return { ok: true, saved: rows.length };
}

export async function saveFinish(f: FormData) {
  const eventId = s(f, "event_id");
  const raceId = s(f, "race_id");
  const ret = ev(eventId, `/races/${raceId}#finishes`);
  const { supabase } = await requireRaceOfficer(ret);
  const timeText = s(f, "finish_time");
  const t = parseTime(timeText);
  if (timeText && t == null) back(ret, "error", `"${timeText}" isn't a time. Use hours:minutes:seconds, like 19:02:30.`);
  const code = s(f, "code") as Code | "";
  if (code && !CODE_LIST.includes(code)) back(ret, "error", "Unknown scoring code.");
  const row = {
    race_id: raceId, entry_id: s(f, "entry_id"), finish_time: t == null ? null : formatTime(t), code: code || null,
    points_override: numOrNull(s(f, "points_override")), penalty_pct: numOrNull(s(f, "penalty_pct")),
    protest_id: orNull(s(f, "protest_id")), note: orNull(s(f, "note")),
  };
  const { error } = await supabase.from("race_finishes").upsert(row, { onConflict: "race_id,entry_id" });
  check(ret, error);
  await supabase.from("races").update({ status: "sailed" }).eq("id", raceId).eq("status", "scheduled");
  back(ret, "ok", "Score saved (the change is in the record).");
}

export async function updateProtest(f: FormData) {
  const eventId = s(f, "event_id");
  const ret = ev(eventId, "/protests");
  const { supabase } = await requireRaceOfficer(ret);
  const status = s(f, "status");
  const hearing = s(f, "hearing_at");
  const patch = {
    status, hearing_at: hearing ? centralToIso(hearing) : null,
    hearing_place: orNull(s(f, "hearing_place")), decision: orNull(s(f, "decision")),
    decided_at: status === "heard" ? new Date().toISOString() : null, private: f.get("private") === "on",
  };
  const { error } = await supabase.from("protests").update(patch).eq("id", s(f, "id"));
  check(ret, error);
  back(ret, "ok", "Protest updated. If the decision changes a score, change it on the race page and pick this protest.");
}
