"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { MAX_FILE_MB } from "@/lib/upload";

/** Committee members upload a document (handbook, minutes, forms...) to the shared documents area. */
export function DocumentUploader({ categories }: { categories: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const file = data.get("file") as File | null;
    if (!file || !file.size) return setError("Choose a file.");
    if (file.size > MAX_FILE_MB * 1024 * 1024) return setError(`Files must be under ${MAX_FILE_MB} MB.`);
    setBusy(true); setError(null);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const path = `${new Date().getFullYear()}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_").slice(-80)}`;
    const up = await supabase.storage.from("committee-docs").upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (up.error) { setBusy(false); return setError(up.error.message); }
    const { error: rowErr } = await supabase.from("committee_documents").insert({
      title: String(data.get("title") || "").trim() || file.name, category: String(data.get("category") || "Other"),
      audience: data.get("audience") === "public" ? "public" : "committee",
      storage_path: path, file_name: file.name, content_type: file.type || null, size_bytes: file.size, uploaded_by: user?.id,
    });
    setBusy(false);
    if (rowErr) return setError(rowErr.message);
    form.reset();
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="card stack">
      <h3 style={{ marginTop: 0 }}>Upload a document</h3>
      <div className="grid">
        <label>File<input type="file" name="file" required /></label>
        <label>Title <span className="hint">blank = file name</span><input name="title" /></label>
        <label>Category<select name="category" defaultValue="Other">{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>Who can see it<select name="audience" defaultValue="committee"><option value="committee">Committee only</option><option value="public">Everyone</option></select></label>
      </div>
      <div><button className="button" disabled={busy}>{busy ? "Uploading…" : "Upload"}</button></div>
      {error && <p className="notice error">{error}</p>}
    </form>
  );
}
