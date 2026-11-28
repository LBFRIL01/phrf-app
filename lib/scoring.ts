// Race scoring: elapsed and corrected times, places, Low Point points with
// discards (Racing Rules of Sailing, Appendix A), and pursuit start times.
// Pure functions with no database access, so they can be unit tested.
//
// Times of day are seconds after midnight ("18:02:30" -> 64950).

export type ScoringMethod = "tod" | "tot" | "none";
export type StartType = "class" | "pursuit";

export const CODES = {
  DNC: "Did not come to the starting area",
  DNS: "Came to the starting area but did not start",
  OCS: "On course side at the start and did not return",
  DNF: "Started but did not finish",
  RET: "Retired",
  DSQ: "Disqualified",
  DNE: "Disqualification that may not be discarded",
  UFD: "U flag disqualification",
  BFD: "Black flag disqualification",
  NSC: "Did not sail the course",
  RDG: "Redress given (points set by the protest committee)",
  SCP: "Scoring penalty (percent of the DNF score added)",
  ZFP: "Z flag penalty (percent of the DNF score added)",
  DPI: "Discretionary penalty (points added)",
} as const;
export type Code = keyof typeof CODES;
export const CODE_LIST = Object.keys(CODES) as Code[];

/** Codes that keep the boat's finishing place and add points to it. */
const PENALTY_CODES: Code[] = ["SCP", "ZFP", "DPI"];
/** Scores that may not be discarded (RRS A5.3 / 90.3). */
const NOT_DISCARDABLE: Code[] = ["DNE"];

export const METHOD_LABEL: Record<ScoringMethod, string> = {
  tod: "Time on distance",
  tot: "Time on time",
  none: "Finish order (no handicap)",
};

// ---------------------------------------------------------------------------
// Times
// ---------------------------------------------------------------------------

/** "18:02:30", "18:02", "6:02:30 pm", "180230" -> seconds after midnight. */
export function parseTime(text: string | null | undefined): number | null {
  if (!text) return null;
  let t = String(text).trim().toLowerCase();
  if (!t) return null;
  let pm = false;
  let am = false;
  if (/\s*(pm|p)$/.test(t)) { pm = true; t = t.replace(/\s*(pm|p)$/, ""); }
  else if (/\s*(am|a)$/.test(t)) { am = true; t = t.replace(/\s*(am|a)$/, ""); }
  let h: number, m: number, s = 0;
  const colon = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  const digits = t.match(/^(\d{2})(\d{2})(\d{2})?$/);
  if (colon) { h = +colon[1]; m = +colon[2]; s = colon[3] ? +colon[3] : 0; }
  else if (digits) { h = +digits[1]; m = +digits[2]; s = digits[3] ? +digits[3] : 0; }
  else return null;
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Seconds after midnight -> "18:02:30". */
export function formatTime(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "";
  const v = ((Math.round(sec) % 86400) + 86400) % 86400;
  return `${pad(Math.floor(v / 3600))}:${pad(Math.floor((v % 3600) / 60))}:${pad(v % 60)}`;
}

/** A length of time in seconds -> "1:02:30" (or "-0:00:12"). */
export function formatDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "";
  const neg = sec < 0;
  const v = Math.round(Math.abs(sec));
  return `${neg ? "-" : ""}${Math.floor(v / 3600)}:${pad(Math.floor((v % 3600) / 60))}:${pad(v % 60)}`;
}

/** Time from start to finish; a finish "before" the start is taken as after midnight. */
export function elapsedSeconds(start: number, finish: number): number {
  const e = finish - start;
  return e < 0 ? e + 86400 : e;
}

// ---------------------------------------------------------------------------
// Pursuit starts
// ---------------------------------------------------------------------------

export interface PursuitSetup {
  distanceNm: number;
  refRating: number;   // a boat with this rating starts at refTime
  refTime: number;     // seconds after midnight
}

/**
 * A boat's pursuit start: each second per mile slower than the reference
 * rating starts `distanceNm` seconds earlier, each second faster that much
 * later. If everyone sails to their rating they all finish together.
 */
export function pursuitStart(rating: number, p: PursuitSetup): number {
  return Math.round(p.refTime + (p.refRating - rating) * p.distanceNm);
}

// ---------------------------------------------------------------------------
// One race, one class
// ---------------------------------------------------------------------------

export interface RaceSetup {
  startType: StartType;
  method: ScoringMethod;
  distanceNm: number | null;
  totA?: number;
  totB?: number;
  /** class start (seconds); ignored for pursuit races */
  classStart: number | null;
  pursuit?: PursuitSetup | null;
}

export interface EntryLike { id: string; rating: number | null }
export interface FinishLike {
  entryId: string;
  finishTime: number | null;
  code: Code | null;
  pointsOverride?: number | null;
  penaltyPct?: number | null;
}

export interface RaceRow {
  entryId: string;
  start: number | null;
  finish: number | null;
  elapsed: number | null;
  corrected: number | null;
  place: number | null;          // finishing place on corrected time
  points: number | null;         // null only for RDG without points (worked out over the series)
  code: Code | null;
  discardable: boolean;
  problem?: string;              // why a finish could not be scored, if so
}

/** Corrected time for one boat. */
export function correctedTime(elapsed: number, rating: number | null, setup: Pick<RaceSetup, "method" | "distanceNm" | "totA" | "totB" | "startType">): number | null {
  if (setup.method === "none") return elapsed;
  if (rating == null) return null;
  if (setup.method === "tot") {
    const a = setup.totA ?? 650;
    const b = setup.totB ?? 550;
    return (elapsed * a) / (b + rating);
  }
  if (setup.distanceNm == null) return null;
  return elapsed - rating * setup.distanceNm;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Scores one class in one race. `dnfScore` is the points for DNC, DNF and the
 * other codes: the number of boats entered in the class (or series) plus one.
 */
export function scoreRace(setup: RaceSetup, entries: EntryLike[], finishes: FinishLike[], dnfScore = entries.length + 1): RaceRow[] {
  const byEntry = new Map(finishes.map((f) => [f.entryId, f]));
  const rows: RaceRow[] = entries.map((en) => {
    const f = byEntry.get(en.id);
    let start: number | null = null;
    if (setup.startType === "pursuit" && setup.pursuit && en.rating != null) start = pursuitStart(en.rating, setup.pursuit);
    else if (setup.startType === "class") start = setup.classStart;
    const code = f?.code ?? (f?.finishTime == null ? "DNC" : null);
    const row: RaceRow = {
      entryId: en.id, start, finish: f?.finishTime ?? null, elapsed: null, corrected: null,
      place: null, points: null, code, discardable: !NOT_DISCARDABLE.includes(code as Code),
    };
    if (f?.finishTime != null && (code == null || PENALTY_CODES.includes(code))) {
      if (start == null) row.problem = setup.startType === "pursuit" ? "No rating for a pursuit start" : "No start time for this class";
      else {
        row.elapsed = elapsedSeconds(start, f.finishTime);
        // In a pursuit race everyone's handicap is in their start, so the
        // finish order decides; corrected time is shown as time on distance.
        const c = setup.startType === "pursuit" && setup.pursuit
          ? elapsedSeconds(setup.pursuit.refTime, f.finishTime) - setup.pursuit.refRating * setup.pursuit.distanceNm
          : correctedTime(row.elapsed, en.rating, setup);
        row.corrected = c;
        if (c == null) row.problem = setup.method === "tod" && setup.distanceNm == null ? "No course distance" : "No rating";
      }
    }
    return row;
  });

  // Places on corrected time; boats with equal corrected times share the
  // average of the points for the places they tie for (RRS A7).
  const finishers = rows.filter((r) => r.corrected != null).sort((a, b) => (a.corrected as number) - (b.corrected as number));
  let i = 0;
  while (i < finishers.length) {
    let j = i;
    while (j + 1 < finishers.length && Math.abs((finishers[j + 1].corrected as number) - (finishers[i].corrected as number)) < 0.5) j++;
    const pts = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) { finishers[k].place = i + 1; finishers[k].points = pts; }
    i = j + 1;
  }

  for (const r of rows) {
    const f = byEntry.get(r.entryId);
    if (r.code === "RDG") r.points = f?.pointsOverride ?? null;
    else if (r.code && PENALTY_CODES.includes(r.code) && r.points != null) {
      const add = r.code === "DPI" ? (f?.pointsOverride ?? 0) : Math.round(((f?.penaltyPct ?? 20) / 100) * dnfScore);
      r.points = Math.min(round1(r.points + add), dnfScore);
    } else if (r.points == null) r.points = dnfScore;   // DNC, DNF, DSQ... or a finish that could not be scored
  }
  return rows.sort((a, b) => (a.points ?? 999) - (b.points ?? 999) || (a.corrected ?? Infinity) - (b.corrected ?? Infinity));
}

// ---------------------------------------------------------------------------
// A series of races (one event, or a season of events)
// ---------------------------------------------------------------------------

/** "4,8" -> 1 discard once 4 races are sailed, 2 once 8 are. */
export function discardCount(rule: string | null | undefined, racesSailed: number): number {
  if (!rule) return 0;
  return rule.split(",").map((s) => Number.parseInt(s.trim(), 10)).filter((n) => n > 0 && racesSailed >= n).length;
}

export interface SeriesCell { points: number | null; code: Code | null; discardable: boolean }
export interface SeriesRaceInput { id: string; cells: Map<string, SeriesCell> }
export interface SeriesRow {
  key: string;
  cells: (SeriesCell & { points: number; discarded: boolean })[];
  total: number;
  net: number;
  rank: number;
  tieNote?: string;
}

/**
 * Totals each competitor over the races, in order. A competitor with no cell
 * in a race scores `dnfScore` (DNC). Redress without points (RDG) gets the
 * average of the competitor's other races (RRS A9(b)). Ties are broken by
 * RRS A8.1 (best scores) and then A8.2 (last race).
 */
export function scoreSeries(keys: string[], races: SeriesRaceInput[], dnfScore: number, discardRule: string): SeriesRow[] {
  const nDiscards = discardCount(discardRule, races.length);
  const rows: SeriesRow[] = keys.map((key) => {
    const raw = races.map((r) => r.cells.get(key) ?? { points: dnfScore, code: "DNC" as Code, discardable: true });
    const known = raw.filter((c) => c.points != null).map((c) => c.points as number);
    const avg = known.length ? round1(known.reduce((a, b) => a + b, 0) / known.length) : dnfScore;
    const cells = raw.map((c) => ({ ...c, points: c.points ?? avg, discarded: false }));
    // discard the worst scores that may be discarded
    const order = cells.map((c, i) => i).filter((i) => cells[i].discardable).sort((a, b) => cells[b].points - cells[a].points || b - a);
    for (const i of order.slice(0, nDiscards)) cells[i].discarded = true;
    const total = round1(cells.reduce((s, c) => s + c.points, 0));
    const net = round1(cells.reduce((s, c) => s + (c.discarded ? 0 : c.points), 0));
    return { key, cells, total, net, rank: 0 };
  });

  const best = (r: SeriesRow) => r.cells.filter((c) => !c.discarded).map((c) => c.points).sort((a, b) => a - b);
  const compare = (a: SeriesRow, b: SeriesRow): number => {
    if (a.net !== b.net) return a.net - b.net;
    const ba = best(a), bb = best(b);
    for (let i = 0; i < Math.min(ba.length, bb.length); i++) if (ba[i] !== bb[i]) return ba[i] - bb[i];
    for (let i = a.cells.length - 1; i >= 0; i--) if (a.cells[i].points !== b.cells[i].points) return a.cells[i].points - b.cells[i].points;
    return 0;
  };
  rows.sort(compare);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (prev && compare(prev, r) === 0) r.rank = prev.rank;
    else r.rank = i + 1;
    if (prev && prev.net === r.net) {
      const how = compare(prev, r) === 0 ? "Tie stands" : "Tie broken by RRS A8";
      r.tieNote = how;
      prev.tieNote = prev.tieNote ?? how;
    }
  });
  return rows;
}
