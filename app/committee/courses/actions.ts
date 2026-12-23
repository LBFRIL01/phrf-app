"use server";
import { back, requireRaceOfficer } from "@/lib/auth";
import { courseTotal, parseMarkList, type Mark } from "@/lib/marks";
import { formatTime, parseTime } from "@/lib/scoring";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const orNull = (v: string) => (v === "" ? null : v);
const numOrNull = (v: string) => (v === "" ? null : Number(v));
const check = (ret: string, error: { message: string } | null) => { if (error) back(ret, "error", error.message); };

// The course library: courses and the race marks they are written with. The
// pursuit start times on Boats & ratings come from here. (Races themselves are
// run on the club's race site.)

export async function saveCourse(f: FormData) {
  const ret = "/committee/courses";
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
  const ret = "/committee/courses#marks";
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
  const ret = "/committee/courses#marks";
  const { supabase } = await requireRaceOfficer(ret);
  const { error } = await supabase.from("race_marks").update({ hidden_at: new Date().toISOString() }).eq("id", s(f, "id"));
  check(ret, error);
  back(ret, "ok", "Mark taken off the list.");
}

export async function toggleCourse(f: FormData) {
  const ret = "/committee/courses";
  const { supabase } = await requireRaceOfficer(ret);
  const hide = s(f, "hide") === "1";
  const { error } = await supabase.from("courses").update({ hidden_at: hide ? new Date().toISOString() : null }).eq("id", s(f, "id"));
  check(ret, error);
  back(ret, "ok", hide ? "Course hidden." : "Course back in the library.");
}
