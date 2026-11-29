"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { createClient } from "@/lib/supabase/client";
import { mapRows, type ImportProblem, type ImportRow } from "@/lib/import";
import { mapRatingRows, mapStandardRows, type RatingImportRow, type StandardImportRow } from "@/lib/ratingsImport";
import { IMPORT_KIND_LABEL as KIND_LABEL, STATUS_LABEL, TYPE_LABEL, type ImportKind } from "@/lib/labels";


const KIND_HELP: Record<ImportKind, string> = {
  applications: "One row per application, such as the 2025+ inventory. Boats are matched by sail number (or boat name when there is none) and owners by email, so nothing is duplicated. Rated rows also publish the rating.",
  ratings: "One row per boat with its current rating, such as the pursuit start sheet (Boat Name, Skipper, Boat Make, Sail No., PHRF Rating, Times Verified). Each boat is matched to the one already in the app by sail number, or by name when it has none, and the sail number is filled in. A rating the boat already has is left alone; a new one replaces the old (kept in history), since the handbook allows one rating per boat. A trailing p marks it provisional (P). Class lines such as “Any ODR J22” are skipped.",
  standard_ratings: "The base handicaps for common designs (columns Design, PHRF, Notes). Lines already in the list are skipped, so loading the same file twice does no harm.",
};

type Parsed =
  | { kind: "applications"; rows: ImportRow[]; problems: ImportProblem[]; unmatched: string[] }
  | { kind: "ratings"; rows: RatingImportRow[]; problems: ImportProblem[]; skipped: number }
  | { kind: "standard_ratings"; rows: StandardImportRow[]; problems: ImportProblem[] };

export function ImportForm() {
  const router = useRouter();
  const [kind, setKind] = useState<ImportKind>("applications");
  const [fileName, setFileName] = useState("");
  const [records, setRecords] = useState<Record<string, string>[] | null>(null);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed: Parsed | null = !records ? null
    : kind === "applications" ? { kind, ...mapRows(records) }
    : kind === "ratings" ? { kind, ...mapRatingRows(records) }
    : { kind, ...mapStandardRows(records) };

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setRecords(null); setError(null);
    if (!file) return;
    setFileName(file.name);
    Papa.parse<Record<string, string>>(file, {
      header: true, skipEmptyLines: "greedy",
      complete: (res) => setRecords(res.data),
      error: (err) => setError(err.message),
    });
  }

  const problems = parsed?.problems ?? [];
  const errors = problems.filter((p) => p.level === "error");
  const count = parsed?.rows.length ?? 0;
  const noun = kind === "applications" ? "applications" : kind === "ratings" ? "boat ratings" : "standard ratings";

  async function doImport() {
    if (!parsed) return;
    setBusy(true); setError(null);
    const supabase = createClient();
    const { error } = parsed.kind === "applications"
      ? await supabase.rpc("import_applications", { p_rows: parsed.rows, p_file_name: fileName })
      : parsed.kind === "ratings"
        ? await supabase.rpc("import_ratings", { p_rows: parsed.rows, p_file_name: fileName })
        : await supabase.rpc("import_standard_ratings", { p_rows: parsed.rows, p_file_name: fileName, p_replace: replace });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setRecords(null);
    router.push(`/admin/import?ok=${encodeURIComponent(`Imported ${fileName}. See the summary under Past imports.`)}`);
    router.refresh();
  }

  return (
    <div className="card stack">
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend><strong>What is in this spreadsheet?</strong></legend>
        {(Object.keys(KIND_LABEL) as ImportKind[]).map((k) => (
          <label key={k} className="checkbox">
            <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} /> {KIND_LABEL[k]}
          </label>
        ))}
        <p className="small muted" style={{ margin: 0 }}>{KIND_HELP[kind]}</p>
      </fieldset>
      <label>Spreadsheet (.csv)<input type="file" accept=".csv,text/csv" onChange={onFile} /></label>
      {error && <p className="notice error">{error}</p>}
      {parsed && (
        <>
          <p><strong>{count}</strong> {noun} found in {fileName}.
            {parsed.kind === "applications" && parsed.unmatched.length > 0 && <span className="muted"> These columns will be kept as extra details: {parsed.unmatched.join(", ")}.</span>}
            {parsed.kind === "ratings" && parsed.skipped > 0 && <span className="muted"> {parsed.skipped} class line(s) skipped.</span>}</p>
          {problems.length > 0 && (
            <details className={errors.length ? "notice error" : "notice warn"} open={errors.length > 0}>
              <summary>{errors.length > 0 ? <strong>Fix these {errors.length} problem(s) in the spreadsheet and pick the file again</strong> : `${problems.length} note(s) to check`}</summary>
              <ul style={{ margin: 0 }}>{problems.map((p, i) => <li key={i}>Row {p.row}: {p.message}</li>)}</ul>
            </details>
          )}
          <div className="table-wrap" style={{ maxHeight: 420, overflow: "auto" }}>
            <table className="small">
              {parsed.kind === "applications" && <>
                <thead><tr><th>#</th><th>Sail</th><th>Boat</th><th>Design</th><th>Owner</th><th>Received</th><th>Type</th><th>Status</th><th className="num">Rating</th></tr></thead>
                <tbody>
                  {parsed.rows.map((r, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td><td>{r.sail_number || <span className="badge badge-needs_info">needed</span>}</td><td>{r.boat_name}</td><td>{[r.make, r.model].filter(Boolean).join(" ")}</td>
                      <td>{r.owner_name}{r.owner_email && <div className="muted">{r.owner_email}</div>}</td>
                      <td>{r.received_on}</td><td>{TYPE_LABEL[r.type]}</td><td>{STATUS_LABEL[r.status]}</td><td className="num">{r.rating}</td>
                    </tr>
                  ))}
                </tbody>
              </>}
              {parsed.kind === "ratings" && <>
                <thead><tr><th>#</th><th>Sail</th><th>Boat</th><th>Design</th><th>Skipper</th><th className="num">Rating</th><th>Verified</th><th>Notes</th></tr></thead>
                <tbody>
                  {parsed.rows.map((r, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td><td>{r.sail_number || <span className="muted">none</span>}</td><td>{r.boat_name}</td><td>{[r.make, r.model].filter(Boolean).join(" ")}</td>
                      <td>{r.owner_name}</td><td className="num"><strong>{r.rating}{r.provisional ? "P" : ""}</strong></td><td>{r.effective_on}</td><td>{r.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </>}
              {parsed.kind === "standard_ratings" && <>
                <thead><tr><th>#</th><th>Design</th><th className="num">Base rating</th><th>Notes</th></tr></thead>
                <tbody>
                  {parsed.rows.map((r, i) => (
                    <tr key={i}><td>{i + 1}</td><td>{r.design}</td><td className="num"><strong>{r.rating || "—"}</strong></td><td>{r.notes}</td></tr>
                  ))}
                </tbody>
              </>}
            </table>
          </div>
          {parsed.kind === "standard_ratings" && (
            <label className="checkbox">
              <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />{" "}
              This is a complete new list: hide the current list and use this one instead (undo brings the old list back)
            </label>
          )}
          <div className="row">
            <button className="button" onClick={doImport} disabled={busy || errors.length > 0 || count === 0}>
              {busy ? "Importing…" : `Import ${count} ${noun}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
