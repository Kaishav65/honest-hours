"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { formatClock } from "@/lib/checkin/store";

// The "Now" marker on the Today ribbon. Reads the browser clock each minute, so it moves without
// re-running the page's server queries.
export function NowMark({ initialMs, dayStartMs, dayEndMs, timeZone }: { initialMs: number; dayStartMs: number; dayEndMs: number; timeZone: string }) {
  const [now, setNow] = useState(initialMs);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      t = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 100);
    };
    const onVisible = () => document.visibilityState === "visible" && setNow(Date.now());
    t = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 100);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const offset = Math.round((Math.min(now, dayEndMs) - dayStartMs) / 60_000);
  return (
    <div className="mark" style={{ "--s": offset } as CSSProperties}>
      <span>Now {formatClock(now, timeZone)}</span>
    </div>
  );
}
