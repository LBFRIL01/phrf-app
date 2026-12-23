// Courses (for pursuit start times) and the race marks they are written with.

export interface Course {
  id: string; name: string; description: string | null; marks: string | null; distance_nm: number | null;
  chart_url: string | null; pursuit_ref_rating: number; pursuit_ref_time: string; sort_order: number; hidden_at: string | null;
  mark_codes: string[] | null; distance_from_marks: boolean; start_finish_nm?: number | null;
}
export interface RaceMark { id: string; code: string; description: string | null; lat: number; lon: number; sort_order: number; hidden_at: string | null }
