import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { IMPORT_KIND_LABEL as KIND_LABEL, formatDateTime, type ImportKind } from "@/lib/labels";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { undoImport } from "../actions";
import { ImportForm } from "./ImportForm";

export const metadata = { title: "Import" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireRole("admin", "/admin/import");
  const { data: batches } = await supabase.from("import_batches").select("*").order("created_at", { ascending: false });
  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <p className="small"><Link href="/admin">← Admin</Link></p>
      <h1>Import from a spreadsheet</h1>
      <p>
        Bring in past applications, ratings that were assigned before the app, or the standard ratings list. In Google
        Sheets choose <em>File → Download → Comma-separated values (.csv)</em>, then pick that file below. You will see a
        preview first, and nothing is saved until you press Import. Every import can be undone.
      </p>
      <p className="small">
        Column names are matched loosely (for example &quot;Sail #&quot; or &quot;Sail Number&quot;). Each boat row needs a sail number or a boat name; boats without a sail number show “Sail # needed” until it is filled in.{" "}
        <a href="/import-template.csv" download>Download the applications template</a> to see every column that import understands.
      </p>
      <ImportForm />
      <h2>Past imports</h2>
      {(batches ?? []).length === 0 ? <p className="muted">None yet.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>What</th><th>File</th><th className="num">Rows</th><th>Result</th><th></th></tr></thead>
            <tbody>
              {(batches ?? []).map((b: { id: string; created_at: string; file_name: string | null; row_count: number; undone_at: string | null; kind?: ImportKind; summary?: Record<string, number> }) => (
                <tr key={b.id}>
                  <td>{formatDateTime(b.created_at)}</td><td>{KIND_LABEL[b.kind ?? "applications"] ?? b.kind}</td><td>{b.file_name}</td><td className="num">{b.row_count}</td>
                  <td className="small">{describeSummary(b.summary)}</td>
                  <td>{b.undone_at ? <span className="muted small">Undone {formatDateTime(b.undone_at)}</span> : (
                    <form action={undoImport}>
                      <input type="hidden" name="batch_id" value={b.id} />
                      <SubmitButton className="button secondary" confirm="Undo this import? Everything it added will be removed. Applications that have since been worked on are removed too.">Undo import</SubmitButton>
                    </form>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function describeSummary(s?: Record<string, number>) {
  if (!s || Object.keys(s).length === 0) return "";
  const parts: string[] = [];
  if (s.added !== undefined) parts.push(`${s.added} added`);
  if (s.replaced) parts.push(`${s.replaced} replaced an older rating`);
  if (s.unchanged) parts.push(`${s.unchanged} already up to date`);
  if (s.skipped) parts.push(`${s.skipped} already on the list`);
  if (s.hidden) parts.push(`${s.hidden} old lines hidden`);
  if (s.new_boats) parts.push(`${s.new_boats} new boats`);
  return parts.join(", ");
}
