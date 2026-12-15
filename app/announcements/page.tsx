import Link from "next/link";
import { getViewer } from "@/lib/auth";
import { formatDate, formatDateTime, hasRole } from "@/lib/labels";
import { DOC_CATEGORIES, type Announcement, type CommitteeDocument } from "@/lib/meetings";
import { CommitteeNav } from "@/components/CommitteeNav";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { DocumentUploader } from "@/components/DocumentUploader";
import { postAnnouncement, toggleAnnouncement, toggleDocument } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Announcements & documents" };

type Person = { full_name: string; email: string } | null;

/** The one place for PHRF announcements and documents. Everyone sees the public ones; the committee sees all and can post. */
export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await getViewer();
  const committee = hasRole(profile?.role, "committee");
  const isChair = hasRole(profile?.role, "chair");
  const showHidden = committee && sp.hidden === "1";

  const [postsRes, docsRes, minutesRes] = await Promise.all([
    supabase.from("announcements").select(committee ? "*, profiles(full_name, email)" : "*")
      .order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(200),
    supabase.from("committee_documents").select("*").order("created_at", { ascending: false }).limit(1000),
    committee
      ? supabase.from("meetings").select("id, title, meets_at").eq("status", "closed").order("meets_at", { ascending: false }).limit(100)
      : Promise.resolve({ data: [] }),
  ]);
  const posts = ((postsRes.data ?? []) as unknown as (Announcement & { profiles?: Person })[]).filter((p) => showHidden || !p.hidden_at);
  const docs = ((docsRes.data ?? []) as CommitteeDocument[]).filter((d) => showHidden || !d.hidden_at);
  const minutes = (minutesRes.data ?? []) as { id: string; title: string; meets_at: string }[];
  const { data: signed } = docs.length
    ? await supabase.storage.from("committee-docs").createSignedUrls(docs.map((d) => d.storage_path), 3600)
    : { data: [] };
  const urls = new Map((signed ?? []).map((x) => [x.path, x.signedUrl ?? undefined]));
  const categories = [...new Set([...DOC_CATEGORIES, ...docs.map((d) => d.category)])].filter((c) => docs.some((d) => d.category === c));
  const canEdit = (authorId: string | null) => committee && (isChair || authorId === profile?.id);

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      {committee && <CommitteeNav role={profile?.role} current="/announcements" />}
      <h1>Announcements &amp; documents</h1>
      {committee && (
        <p className="small muted">
          Posts and files marked <strong>Everyone</strong> are public (public announcements also show on the Boats &amp;
          ratings page). <strong>Committee only</strong> items are seen by committee members alone. Nothing is deleted:
          hide an item to take it down. {showHidden ? <Link href="/announcements">Hide hidden items</Link> : <Link href="/announcements?hidden=1">Show hidden items</Link>}
        </p>
      )}

      <h2>Announcements</h2>
      {posts.length === 0 && <p className="muted">No announcements yet.</p>}
      {posts.map((p) => (
        <div className="card" key={p.id} style={p.hidden_at ? { opacity: 0.5 } : undefined}>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
            <h3 style={{ margin: 0 }}>{p.pinned && "📌 "}{p.title}</h3>
            {committee && <span className="badge">{p.audience === "public" ? "Everyone" : "Committee only"}</span>}
          </div>
          <p className="small muted" style={{ margin: "4px 0" }}>{formatDateTime(p.created_at)}{p.profiles ? ` · ${p.profiles.full_name || p.profiles.email}` : ""}</p>
          {p.body && <p style={{ whiteSpace: "pre-wrap", marginBottom: 0 }}>{p.body}</p>}
          {committee && p.meeting_id && <p className="small" style={{ marginBottom: 0 }}><Link href={`/committee/meetings/${p.meeting_id}`}>Meeting page</Link></p>}
          {canEdit(p.author_id) && (
            <div className="row" style={{ marginTop: 8 }}>
              <form action={toggleAnnouncement}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="field" value="pinned" /><input type="hidden" name="on" value={p.pinned ? "0" : "1"} />
                <SubmitButton className="linkish small">{p.pinned ? "Unpin" : "Pin to top"}</SubmitButton></form>
              <form action={toggleAnnouncement}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="field" value="hidden" /><input type="hidden" name="on" value={p.hidden_at ? "0" : "1"} />
                <SubmitButton className="linkish small">{p.hidden_at ? "Show again" : "Hide"}</SubmitButton></form>
            </div>
          )}
        </div>
      ))}

      {committee && (
        <form action={postAnnouncement} className="card stack">
          <h3 style={{ marginTop: 0 }}>Post an announcement</h3>
          <label>Title<input name="title" required /></label>
          <label>Message<textarea name="body" rows={4} /></label>
          <div className="row">
            <label>Who can see it<select name="audience" defaultValue="committee"><option value="committee">Committee only</option><option value="public">Everyone</option></select></label>
            <label className="checkbox"><input type="checkbox" name="pinned" /> Pin to top</label>
          </div>
          <div><SubmitButton pendingText="Posting…">Post</SubmitButton></div>
        </form>
      )}

      <h2 id="documents">Documents</h2>
      {docs.length === 0 && minutes.length === 0 && <p className="muted">No documents yet.</p>}
      {categories.map((c) => (
        <div key={c}>
          <h3>{c}</h3>
          <div className="table-wrap"><table className="small">
            <tbody>
              {docs.filter((d) => d.category === c).map((d) => (
                <tr key={d.id} style={d.hidden_at ? { opacity: 0.5 } : undefined}>
                  <td><a href={urls.get(d.storage_path)} target="_blank" rel="noreferrer">{d.title}</a></td>
                  <td className="hide-sm">{formatDate(d.created_at)}{d.size_bytes ? ` · ${Math.ceil(d.size_bytes / 1024)} KB` : ""}</td>
                  {committee && <td>{d.audience === "public" ? "Everyone" : "Committee only"}</td>}
                  {committee && (
                    <td>{canEdit(d.uploaded_by) && (
                      <div className="row">
                        <form action={toggleDocument}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="field" value="audience" /><input type="hidden" name="value" value={d.audience === "public" ? "committee" : "public"} />
                          <SubmitButton className="linkish small">{d.audience === "public" ? "Make committee only" : "Make public"}</SubmitButton></form>
                        <form action={toggleDocument}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="field" value="hidden" /><input type="hidden" name="value" value={d.hidden_at ? "0" : "1"} />
                          <SubmitButton className="linkish small">{d.hidden_at ? "Show again" : "Hide"}</SubmitButton></form>
                      </div>
                    )}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      ))}
      {minutes.length > 0 && (
        <>
          <h3>Meeting minutes <span className="hint">written automatically from each meeting&apos;s record</span></h3>
          <ul className="small">
            {minutes.map((m) => <li key={m.id}><Link href={`/committee/meetings/${m.id}/minutes`}>{m.title}, {formatDate(m.meets_at)}</Link></li>)}
          </ul>
        </>
      )}
      {committee && <DocumentUploader categories={DOC_CATEGORIES} />}
    </>
  );
}
