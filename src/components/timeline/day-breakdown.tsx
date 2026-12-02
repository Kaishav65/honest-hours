"use client";

import { useState } from "react";
import { duration } from "@/components/checkin/checkin-modal";
import type { Category } from "@/lib/checkin/types";
import type { BreakdownSlice } from "@/lib/time/breakdown";

// 3D pie: flat pie paths drawn around (0,0), squashed vertically to look tilted, with a few darker copies
// stacked below for the thickness. All coordinates below are in the SVG's own 100-wide units.
const R = 44;
const SQUASH = 0.55;
const CX = 50;
const CY = 26;
const DEPTH = 8;
const POP = 4;
const MIN_LABEL = 0.06;

// Rounded so server and browser print identical numbers (their Math.cos/sin can differ in the last digits).
const n = (x: number) => Math.round(x * 100) / 100;

type Tip = { x: number; y: number; key: string };

/** Where the day went: a tilted 3D pie (slice pops out on hover) with the activity names listed underneath. */
export function DayBreakdown({ slices, categories }: { slices: BreakdownSlice[]; categories: Category[] }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [legendHover, setLegendHover] = useState<string | null>(null);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const total = slices.reduce((s, x) => s + x.minutes, 0);
  const logged = slices.reduce((s, x) => (x.categoryId ? s + x.minutes : s), 0);

  const rows = slices.map((s) => {
    const cat = s.categoryId ? byId.get(s.categoryId) : undefined;
    return {
      key: s.categoryId ?? "unknown",
      kind: cat?.kind ?? "unknown",
      name: s.categoryId ? (cat?.name ?? "Deleted category") : "Unknown",
      minutes: s.minutes,
      share: total ? s.minutes / total : 0,
    };
  });

  const pie = rows.map((r, i) => {
    const before = rows.slice(0, i).reduce((sum, x) => sum + x.share, 0);
    const a0 = -Math.PI / 2 + before * 2 * Math.PI;
    const a1 = a0 + r.share * 2 * Math.PI;
    const mid = (a0 + a1) / 2;
    const pt = (a: number) => `${n(R * Math.cos(a))} ${n(R * Math.sin(a))}`;
    const d =
      r.share >= 0.999
        ? `M ${R} 0 A ${R} ${R} 0 1 1 ${-R} 0 A ${R} ${R} 0 1 1 ${R} 0 Z`
        : `M 0 0 L ${pt(a0)} A ${R} ${R} 0 ${r.share > 0.5 ? 1 : 0} 1 ${pt(a1)} Z`;
    return { ...r, d, mid };
  });
  // Back slices first so front slices (and their thickness) overlap them correctly.
  const drawOrder = [...pie].sort((a, b) => Math.sin(a.mid) - Math.sin(b.mid));

  const active = tip?.key ?? legendHover;
  const tipRow = tip ? rows.find((r) => r.key === tip.key) : undefined;

  if (total === 0) return null;
  return (
    <div className="card pie-card">
      <div className="card-head">
        <h2 className="card-title">Where the time went</h2>
        <span className="spacer" />
        <span className="sm muted">{duration(logged)} logged</span>
      </div>
      <svg className="pie" viewBox="0 -4 100 68" role="img" aria-label={rows.map((r) => `${r.name} ${duration(r.minutes)}`).join(", ")}>
        {drawOrder.map((p) => {
          const on = active === p.key;
          const dx = on ? Math.cos(p.mid) * POP : 0;
          const dy = on ? Math.sin(p.mid) * POP * SQUASH : 0;
          const label = p.share >= MIN_LABEL;
          return (
            <g
              key={p.key}
              data-kind={p.kind}
              className="pie-slice"
              style={{ transform: `translate(${n(dx)}px, ${n(dy)}px)`, opacity: active && !on ? 0.55 : 1 }}
              onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, key: p.key })}
              onMouseLeave={() => setTip(null)}
            >
              <g className="pie-side">
                {Array.from({ length: DEPTH }, (_, i) => (
                  <g key={i} transform={`translate(${CX} ${CY + DEPTH - i}) scale(1 ${SQUASH})`}>
                    <path d={p.d} />
                  </g>
                ))}
              </g>
              <g transform={`translate(${CX} ${CY}) scale(1 ${SQUASH})`}>
                <path d={p.d} className="pie-top" />
              </g>
              {label && (
                <text
                  x={n(CX + Math.cos(p.mid) * R * 0.62)}
                  y={n(CY + Math.sin(p.mid) * R * 0.62 * SQUASH)}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pie-label"
                >
                  {Math.round(p.share * 100)}%
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <ul className="pie-legend">
        {rows.map((r) => (
          <li
            key={r.key}
            data-kind={r.kind}
            data-on={active === r.key || undefined}
            onMouseEnter={() => setLegendHover(r.key)}
            onMouseLeave={() => setLegendHover(null)}
          >
            <span className="dot" />
            <span className="pie-legend-name">{r.name}</span>
            <span className="sm muted">{duration(r.minutes)}</span>
          </li>
        ))}
      </ul>
      {tip && tipRow && (
        <div className="tip" data-kind={tipRow.kind} role="tooltip" style={{ left: tip.x, top: tip.y - 14, transform: "translate(-50%, -100%)" }}>
          <span className="tip-name">
            <span className="dot" data-kind={tipRow.kind} />
            {tipRow.name}
          </span>
          <span className="tip-time">{duration(tipRow.minutes)}</span>
          <span className="tip-dur">{Math.round(tipRow.share * 100)}% of the day so far</span>
        </div>
      )}
    </div>
  );
}
