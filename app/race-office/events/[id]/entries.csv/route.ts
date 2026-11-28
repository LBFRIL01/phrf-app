import { getViewer } from "@/lib/auth";
import { canRunRaces } from "@/lib/labels";
import type { Entry, EventClass } from "@/lib/races";

// Entries in a layout Sailwave (and most scoring programs) can import:
// one row per boat with sail number, boat, class, skipper and rating.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile } = await getViewer();
  if (!canRunRaces(profile?.role)) return new Response("Not allowed", { status: 403 });
  const [{ data: en }, { data: cl }] = await Promise.all([
    supabase.from("event_entries").select("*").eq("event_id", id).eq("status", "entered").order("sail_number"),
    supabase.from("event_classes").select("*").eq("event_id", id),
  ]);
  const classes = (cl ?? []) as EventClass[];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = ["SailNo,Boat,Class,HelmName,Club,Rating,Type"];
  for (const x of (en ?? []) as Entry[]) {
    lines.push([x.sail_number, x.boat_name, classes.find((c) => c.id === x.class_id)?.name, x.skipper_name, x.club, x.rating, x.design].map(esc).join(","));
  }
  return new Response(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="entries.csv"` },
  });
}
