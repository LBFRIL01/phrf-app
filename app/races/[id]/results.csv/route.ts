import { createClient } from "@/lib/supabase/server";
import { eventResults, loadEvent, pts } from "@/lib/races";

// An event's results as a CSV file, for the club website or a spreadsheet.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const d = await loadEvent(supabase, id);
  if (!d || (d.event.results_status === "hidden" && d.finishes.length === 0)) return new Response("Not found", { status: 404 });
  const results = eventResults(d);
  const maxRaces = Math.max(0, ...results.map((r) => r.races.length));
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["class", "place", "sail_number", "boat_name", "skipper", "rating",
    ...Array.from({ length: maxRaces }, (_, i) => `race_${i + 1}`), "net", "total"];
  const lines = [head.join(",")];
  for (const cr of results) {
    for (const row of cr.series) {
      const en = cr.entries.find((e) => e.id === row.key)!;
      const cells = row.cells.map((c) => {
        const t = `${pts(c.points)}${c.code ? ` ${c.code}` : ""}`;
        return c.discarded ? `(${t})` : t;
      });
      lines.push([cr.cls?.name ?? "", row.rank, en.sail_number, en.boat_name, en.skipper_name, en.rating,
        ...cells, ...Array(maxRaces - cells.length).fill(""), pts(row.net), pts(row.total)].map(esc).join(","));
    }
  }
  const status = d.event.results_status === "final" ? "final" : "provisional";
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="results-${d.event.starts_on}-${status}.csv"`,
    },
  });
}
