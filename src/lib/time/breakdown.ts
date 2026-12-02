import type { Block } from "./blocks";

export type BreakdownSlice = {
  /** Category id, or null for Unknown time. */
  categoryId: string | null;
  minutes: number;
};

/**
 * Total minutes per category for one day's blocks, largest first. Gaps are summed into one Unknown slice
 * (always last). The open "Now" gap is not counted: it hasn't been tracked yet.
 */
export function breakdownByCategory(blocks: Block[]): BreakdownSlice[] {
  const MIN = 60_000;
  const byCat = new Map<string, number>();
  let unknown = 0;
  for (const b of blocks) {
    const mins = Math.round((b.endMs - b.startMs) / MIN);
    if (b.type === "entry") byCat.set(b.entry.categoryId, (byCat.get(b.entry.categoryId) ?? 0) + mins);
    else if (!b.open) unknown += mins;
  }
  const slices: BreakdownSlice[] = [...byCat].map(([categoryId, minutes]) => ({ categoryId, minutes })).sort((a, b) => b.minutes - a.minutes);
  if (unknown > 0) slices.push({ categoryId: null, minutes: unknown });
  return slices;
}
