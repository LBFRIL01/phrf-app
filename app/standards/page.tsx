import Link from "next/link";
import { CommitteeNav } from "@/components/CommitteeNav";
import { requireRole } from "@/lib/auth";
import { hasRole } from "@/lib/labels";
import { designTokens, type StandardRating } from "@/lib/standard";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { saveStandard, toggleStandard } from "./actions";

export const metadata = { title: "Standard ratings" };

export default async function StandardsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireRole("owner", "/standards");
  const admin = hasRole(profile.role, "admin");
  const showHidden = admin && sp.hidden === "1";
  const { data } = await supabase.from("standard_ratings").select("id, design, rating, notes, hidden_at, updated_at")
    .order("design").limit(5000);
  const all = ((data ?? []) as (StandardRating & { updated_at: string })[]).filter((r) => showHidden || !r.hidden_at);
  const q = (sp.q ?? "").trim();
  const qt = designTokens(q).join(" ");
  const rows = q
    ? all.filter((r) => r.design.toLowerCase().includes(q.toLowerCase()) || designTokens(r.design).join(" ").includes(qt)
      || (r.notes ?? "").toLowerCase().includes(q.toLowerCase()))
    : all;
  const here = `/standards?${new URLSearchParams({ ...(q ? { q } : {}), ...(showHidden ? { hidden: "1" } : {}) })}`;

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      {hasRole(profile.role, "committee") && <CommitteeNav role={profile.role} current="/standards" />}
      <h1>Standard ratings</h1>
      <p>
        The South Texas PHRF base handicaps for common designs. A boat&apos;s own rating can differ from its design&apos;s
        base number once its sails, keel and other details are reviewed. The committee sees the matching base rating on
        each application.
      </p>
      <form className="row" role="search" style={{ marginBottom: 12 }}>
        <label style={{ flex: "1 1 260px" }}>Search<input name="q" defaultValue={q} placeholder="For example J 105 or Catalina 30" /></label>
        {showHidden && <input type="hidden" name="hidden" value="1" />}
        <button className="button secondary">Search</button>
      </form>
      <p className="small muted">
        {rows.length} design{rows.length === 1 ? "" : "s"}.{" "}
        {admin && (showHidden
          ? <Link href={`/standards${q ? `?q=${encodeURIComponent(q)}` : ""}`}>Hide hidden lines</Link>
          : <Link href={`/standards?${new URLSearchParams({ ...(q ? { q } : {}), hidden: "1" })}`}>Show hidden lines</Link>)}
        {admin && <> · <Link href="/admin/import">Load a new list</Link></>}
      </p>
      {all.length === 0 && (
        <p className="notice warn">The list is empty. {admin ? <>An admin can load it on the <Link href="/admin/import">Import</Link> page.</> : "An admin needs to load it."}</p>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Design</th><th className="num">Base rating</th><th>Notes</th>{admin && <th></th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.hidden_at ? "muted" : undefined}>
                <td>{r.design}{r.hidden_at && <> <span className="badge">hidden</span></>}</td>
                <td className="num"><strong>{r.rating ?? "—"}</strong></td>
                <td className="small">{r.notes}</td>
                {admin && (
                  <td>
                    <details>
                      <summary className="small">Edit</summary>
                      <form action={saveStandard} className="stack" style={{ minWidth: 240, marginTop: 8 }}>
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="return" value={here} />
                        <label>Design<input name="design" defaultValue={r.design} required /></label>
                        <label>Base rating<input name="rating" inputMode="numeric" pattern="-?\d{1,3}" defaultValue={r.rating ?? ""} /></label>
                        <label>Notes<input name="notes" defaultValue={r.notes ?? ""} /></label>
                        <SubmitButton>Save</SubmitButton>
                      </form>
                      <form action={toggleStandard} style={{ marginTop: 8 }}>
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="hide" value={r.hidden_at ? "0" : "1"} />
                        <input type="hidden" name="return" value={here} />
                        <SubmitButton className="button secondary">{r.hidden_at ? "Put back on the list" : "Hide this line"}</SubmitButton>
                      </form>
                    </details>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {admin && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Add a design</h2>
          <form action={saveStandard} className="row">
            <input type="hidden" name="return" value={here} />
            <label style={{ flex: "2 1 200px" }}>Design *<input name="design" required placeholder="Catalina 30 TR" /></label>
            <label style={{ flex: "1 1 100px" }}>Base rating<input name="rating" inputMode="numeric" pattern="-?\d{1,3}" /></label>
            <label style={{ flex: "3 1 240px" }}>Notes<input name="notes" placeholder="Reviewed 12/2026" /></label>
            <SubmitButton>Add</SubmitButton>
          </form>
        </div>
      )}
    </>
  );
}
