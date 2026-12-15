// Race management: record types, labels, and loading an event's results.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  discardCount, parseTime, scoreRace, scoreSeries, type Code, type RaceRow, type ScoringMethod, type SeriesCell, type SeriesRow, type StartType,
} from "./scoring.ts";

export type EventStatus = "draft" | "open" | "closed" | "completed" | "cancelled";
export type ResultsStatus = "hidden" | "provisional" | "final";

export interface Course {
  id: string; name: string; description: string | null; marks: string | null; distance_nm: number | null;
  chart_url: string | null; pursuit_ref_rating: number; pursuit_ref_time: string; sort_order: number; hidden_at: string | null;
  mark_codes: string[] | null; distance_from_marks: boolean; start_finish_nm?: number | null;
}
export interface RaceMark { id: string; code: string; description: string | null; lat: number; lon: number; sort_order: number; hidden_at: string | null }
export interface Series { id: string; name: string; season: number | null; description: string | null; discard_rule: string; hidden_at: string | null }
export interface RaceEvent {
  id: string; name: string; series_id: string | null; starts_on: string; ends_on: string | null; venue: string | null;
  host_club: string | null; organizing_authority: string | null; race_officers: string | null; contacts: string | null;
  description: string | null; entry_fee: string | null; entry_closes_on: string | null; status: EventStatus;
  scoring_method: ScoringMethod; tot_a: number; tot_b: number; discard_rule: string; require_rating: boolean;
  protest_minutes: number; results_status: ResultsStatus; results_posted_at: string | null;
}
export interface EventClass {
  id: string; event_id: string; name: string; configuration: string; min_rating: number | null; max_rating: number | null;
  start_order: number; notes: string | null; hidden_at: string | null;
}
export interface Entry {
  id: string; event_id: string; class_id: string | null; boat_id: string | null; sail_number: string | null; boat_name: string | null;
  design: string | null; skipper_name: string; club: string | null; rating: number | null; rating_note: string | null;
  status: "entered" | "withdrawn"; paid: boolean; checked_in_at: string | null; entered_by: string | null; created_at: string;
}
export interface EntryDetails {
  entry_id: string; email: string | null; phone: string | null; crew: string | null; emergency_contact: string | null;
  emergency_phone: string | null; waiver_accepted_at: string | null; notes: string | null;
}
export interface Notice { id: string; event_id: string; kind: string; title: string; body: string | null; url: string | null; posted_at: string; hidden_at: string | null }
export interface Race {
  id: string; event_id: string; number: number; sailed_on: string | null; course_id: string | null; course_name: string | null;
  distance_nm: number | null; start_type: StartType; pursuit_ref_rating: number | null; pursuit_ref_time: string | null;
  status: "scheduled" | "sailed" | "abandoned"; notes: string | null;
}
export interface RaceStart { race_id: string; class_id: string; start_time: string }
export interface Finish {
  id: string; race_id: string; entry_id: string; finish_time: string | null; code: Code | null; points_override: number | null;
  penalty_pct: number | null; protest_id: string | null; note: string | null; updated_at: string;
}
export interface Volunteer { id: string; event_id: string; job: string; profile_id: string | null; volunteer_name: string | null; hours: number | null; notes: string | null; hidden_at: string | null }
export interface Protest {
  id: string; event_id: string; race_id: string | null; kind: string; protestor_entry: string | null; protestor_name: string | null;
  protestees: string | null; incident: string; rules: string | null; witnesses: string | null; filed_at: string; filed_late: boolean;
  status: string; hearing_at: string | null; hearing_place: string | null; decision: string | null; decided_at: string | null; private: boolean;
}

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  draft: "Draft (only race officers see it)",
  open: "Entries open",
  closed: "Entries closed",
  completed: "Completed",
  cancelled: "Cancelled",
};
export const EVENT_STATUS_SHORT: Record<EventStatus, string> = {
  draft: "Draft", open: "Entries open", closed: "Entries closed", completed: "Completed", cancelled: "Cancelled",
};
export const RESULTS_LABEL: Record<ResultsStatus, string> = { hidden: "Not posted", provisional: "Provisional", final: "Final" };
export const NOTICE_KIND_LABEL: Record<string, string> = {
  nor: "Notice of Race", si: "Sailing Instructions", amendment: "Amendment", notice: "Notice", weather: "Weather or postponement",
  briefing: "Skipper briefing", results: "Results", other: "Other",
};
export const PROTEST_KIND_LABEL: Record<string, string> = {
  protest: "Protest", redress: "Request for redress", reopening: "Request to reopen a hearing", rule69: "Misconduct report (rule 69)",
};
export const PROTEST_STATUS_LABEL: Record<string, string> = { filed: "Filed", scheduled: "Hearing scheduled", heard: "Decided", withdrawn: "Withdrawn" };
export const VOLUNTEER_JOBS = ["Principal race officer", "Signal boat", "Mark boat", "Scorer", "Safety boat", "Finish line", "Registration desk"];

export const entryTitle = (e: Pick<Entry, "sail_number" | "boat_name">) =>
  [e.sail_number, e.boat_name].filter(Boolean).join(" ") || "(no name)";

/** Seconds after midnight from a Postgres "18:02:30" time. */
export const pgTime = (t: string | null | undefined) => parseTime(t ?? null);

// ---------------------------------------------------------------------------
// Results for one event
// ---------------------------------------------------------------------------

export interface ClassResults {
  cls: EventClass | null;              // null = boats not yet put in a class
  entries: Entry[];
  races: { race: Race; rows: Map<string, RaceRow> }[];
  series: SeriesRow[];
  discards: number;
}

export interface EventData {
  event: RaceEvent;
  classes: EventClass[];
  entries: Entry[];
  races: Race[];
  starts: RaceStart[];
  finishes: Finish[];
  courses: Course[];
}

export async function loadEvent(supabase: SupabaseClient, id: string): Promise<EventData | null> {
  const { data: event } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
  if (!event) return null;
  const [classes, entries, races, finishes, courses] = await Promise.all([
    supabase.from("event_classes").select("*").eq("event_id", id).is("hidden_at", null).order("start_order").order("name"),
    supabase.from("event_entries").select("*").eq("event_id", id).order("sail_number"),
    supabase.from("races").select("*").eq("event_id", id).order("number"),
    supabase.from("race_finishes").select("*, races!inner(event_id)").eq("races.event_id", id),
    supabase.from("courses").select("*").order("sort_order").order("name"),
  ]);
  const raceIds = (races.data ?? []).map((r) => r.id as string);
  const starts = raceIds.length ? await supabase.from("race_starts").select("*").in("race_id", raceIds) : { data: [] };
  return {
    event: event as RaceEvent,
    classes: (classes.data ?? []) as EventClass[],
    entries: (entries.data ?? []) as Entry[],
    races: (races.data ?? []) as Race[],
    starts: (starts.data ?? []) as RaceStart[],
    finishes: ((finishes.data ?? []) as (Finish & { races: unknown })[]).map(({ races: _r, ...f }) => f as Finish),
    courses: (courses.data ?? []) as Course[],
  };
}

/** Distance and pursuit settings for a race, falling back to its course. */
export function raceSetupFor(d: Pick<EventData, "event" | "courses" | "starts">, race: Race, classId: string | null) {
  const course = d.courses.find((c) => c.id === race.course_id);
  const distanceNm = race.distance_nm ?? course?.distance_nm ?? null;
  const refRating = race.pursuit_ref_rating ?? course?.pursuit_ref_rating ?? 225;
  const refTime = pgTime(race.pursuit_ref_time ?? course?.pursuit_ref_time ?? "18:00:00") ?? 64800;
  const start = d.starts.find((s) => s.race_id === race.id && s.class_id === classId);
  return {
    startType: race.start_type,
    method: d.event.scoring_method,
    distanceNm,
    totA: Number(d.event.tot_a),
    totB: Number(d.event.tot_b),
    classStart: pgTime(start?.start_time),
    pursuit: distanceNm != null ? { distanceNm, refRating, refTime } : null,
  };
}

export const toFinishLike = (f: Finish) => ({
  entryId: f.entry_id, finishTime: pgTime(f.finish_time), code: f.code,
  pointsOverride: f.points_override == null ? null : Number(f.points_override),
  penaltyPct: f.penalty_pct == null ? null : Number(f.penalty_pct),
});

/** Scores every class of an event over its sailed races. */
export function eventResults(d: EventData): ClassResults[] {
  const active = d.entries.filter((e) => e.status === "entered");
  const sailed = d.races.filter((r) => r.status === "sailed");
  const groups: (EventClass | null)[] = [...d.classes];
  if (active.some((e) => !e.class_id || !d.classes.some((c) => c.id === e.class_id))) groups.push(null);
  return groups.map((cls) => {
    const entries = active.filter((e) => (cls ? e.class_id === cls.id : !e.class_id || !d.classes.some((c) => c.id === e.class_id)));
    const dnf = entries.length + 1;
    const races = sailed.map((race) => {
      const setup = raceSetupFor(d, race, cls?.id ?? null);
      const rows = scoreRace(setup, entries.map((e) => ({ id: e.id, rating: e.rating })),
        d.finishes.filter((f) => f.race_id === race.id).map(toFinishLike), dnf);
      return { race, rows: new Map(rows.map((r) => [r.entryId, r])) };
    });
    const seriesInput = races.map((r) => ({
      id: r.race.id,
      cells: new Map<string, SeriesCell>([...r.rows].map(([k, v]) => [k, { points: v.points, code: v.code, discardable: v.discardable }])),
    }));
    const series = scoreSeries(entries.map((e) => e.id), seriesInput, dnf, d.event.discard_rule);
    return { cls, entries, races, series, discards: discardCount(d.event.discard_rule, races.length) };
  });
}

/** Formats points: 2, 2.5 */
export const pts = (n: number | null | undefined) => (n == null ? "" : Number.isInteger(n) ? String(n) : n.toFixed(1));
