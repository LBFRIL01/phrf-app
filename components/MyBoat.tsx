"use client";

import { useEffect, useState } from "react";

// "My boat": a racer stars their boat on their own phone or computer (kept in
// the browser, no sign-in). The starred row is highlighted and summed up at
// the top of the list.

const KEY = "phrf-my-boat";
const EVENT = "phrf-my-boat-change";

function useMyBoat(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setId(localStorage.getItem(KEY));
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener(EVENT, read); window.removeEventListener("storage", read); };
  }, []);
  const set = (v: string | null) => {
    if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(EVENT));
  };
  return [id, set];
}

export function StarButton({ boatId, label }: { boatId: string; label: string }) {
  const [mine, setMine] = useMyBoat();
  const on = mine === boatId;
  return (
    <button
      type="button" className="star" aria-pressed={on}
      title={on ? "Your boat. Click to unstar." : "Star as my boat"}
      aria-label={on ? `Unstar ${label}` : `Star ${label} as my boat`}
      onClick={() => setMine(on ? null : boatId)}
    >{on ? "★" : "☆"}</button>
  );
}

export interface MyBoatSummary { name: string; rating: string; starts: { course: string; time: string }[] }

export function MyBoatBanner({ boats }: { boats: Record<string, MyBoatSummary> }) {
  const [mine, setMine] = useMyBoat();
  const b = mine ? boats[mine] : undefined;
  return (
    <>
      {mine && <style>{`tr[data-boat="${mine.replace(/[^a-zA-Z0-9-]/g, "")}"] td { background: var(--ok-bg); }`}</style>}
      {b ? (
        <div className="notice ok my-boat">
          <strong>★ {b.name}</strong> · rating {b.rating}
          {b.starts.length > 0 && <> · starts {b.starts.map((s) => `${s.course} ${s.time}`).join(", ")}</>}
          {" "}<button type="button" className="linkish small" onClick={() => setMine(null)}>Unstar</button>
        </div>
      ) : (
        <p className="small muted">Tip: tap ☆ next to your boat to keep it highlighted at the top on this device.</p>
      )}
    </>
  );
}
