"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { recordFinishes } from "@/app/race-office/actions";

interface Pending { key: string; entryId: string; time: string }
interface Option { id: string; label: string }

const nowCentral = () =>
  new Date().toLocaleTimeString("en-GB", { timeZone: "America/Chicago", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Race-day finish recording on a phone: tap Finish as each boat crosses the
 * line, then pick which boat it was. Taps are kept on the phone until they are
 * sent, so a lost signal loses nothing; press Send when back in range.
 */
export function FinishRecorder({ raceId, options }: { raceId: string; options: Option[] }) {
  const store = `finishes-${raceId}`;
  const router = useRouter();
  const [rows, setRows] = useState<Pending[]>([]);
  const [msg, setMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try { setRows(JSON.parse(localStorage.getItem(store) ?? "[]")); } catch { /* nothing saved */ }
  }, [store]);
  const save = (next: Pending[]) => {
    setRows(next);
    try { localStorage.setItem(store, JSON.stringify(next)); } catch { /* private mode: kept on screen only */ }
  };

  const tap = () => save([...rows, { key: `${Date.now()}-${Math.random()}`, entryId: "", time: nowCentral() }]);
  const update = (key: string, patch: Partial<Pending>) => save(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: string) => save(rows.filter((r) => r.key !== key));

  async function send() {
    const ready = rows.filter((r) => r.entryId && r.time);
    if (!ready.length) { setMsg("Pick the boat for each finish first."); return; }
    setBusy(true);
    try {
      const res = await recordFinishes(raceId, ready.map(({ entryId, time }) => ({ entryId, time })));
      if (res.ok) {
        save(rows.filter((r) => !ready.includes(r)));
        setMsg(`Sent ${res.saved} finish${res.saved === 1 ? "" : "es"}.`);
        router.refresh();
      } else setMsg(`Not sent: ${res.error}. They are kept on this phone.`);
    } catch {
      setMsg("No connection. The finishes are kept on this phone; press Send again when you have signal.");
    } finally { setBusy(false); }
  }

  const used = new Set(rows.map((r) => r.entryId).filter(Boolean));
  return (
    <div className="card">
      <button type="button" className="button" onClick={tap} style={{ width: "100%", fontSize: "1.4rem", padding: "18px" }}>
        Finish
      </button>
      <p className="small muted">Tap as each boat crosses. The time is taken from this phone (Texas time); you can correct it.</p>
      {rows.length > 0 && (
        <div className="stack">
          {rows.map((r, i) => (
            <div key={r.key} className="row">
              <span className="small muted" style={{ width: 24 }}>{i + 1}</span>
              <input aria-label="Finish time" value={r.time} onChange={(e) => update(r.key, { time: e.target.value })} style={{ width: 110 }} />
              <select aria-label="Boat" value={r.entryId} onChange={(e) => update(r.key, { entryId: e.target.value })} style={{ flex: "1 1 160px", width: "auto" }}>
                <option value="">Which boat?</option>
                {options.map((o) => <option key={o.id} value={o.id} disabled={used.has(o.id) && r.entryId !== o.id}>{o.label}</option>)}
              </select>
              <button type="button" className="button secondary" onClick={() => remove(r.key)} aria-label="Remove">✕</button>
            </div>
          ))}
          <button type="button" className="button" onClick={send} disabled={busy}>{busy ? "Sending…" : `Send ${rows.filter((r) => r.entryId).length} finish(es)`}</button>
        </div>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
