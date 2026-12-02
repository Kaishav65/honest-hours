import { describe, expect, it } from "vitest";
import { buildBlocks, type EntryRow } from "./blocks";
import { breakdownByCategory } from "./breakdown";
import { dayForDate } from "./day";
import { zonedTimeToMs } from "./zone";

const TZ = "Asia/Kolkata";
const day = dayForDate("2026-11-23", TZ, 3);
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return zonedTimeToMs(TZ, 2026, 11, 23, h, m);
};
const e = (id: string, cat: string, s: number, en: number): EntryRow => ({ id, categoryId: cat, startMs: s, endMs: en, source: "checkin" });

describe("breakdownByCategory", () => {
  it("sums per category, largest first, with Unknown last", () => {
    const blocks = buildBlocks(
      [e("a", "read", at("08:00"), at("09:00")), e("b", "sleep", at("09:00"), at("12:00")), e("c", "read", at("13:00"), at("13:30"))],
      day,
      at("23:00"),
    );
    expect(breakdownByCategory(blocks)).toEqual([
      { categoryId: "sleep", minutes: 180 },
      { categoryId: "read", minutes: 90 },
      { categoryId: null, minutes: 300 + 60 + 570 },
    ]);
  });

  it("does not count the open Now slot as Unknown", () => {
    const blocks = buildBlocks([e("a", "read", at("08:00"), at("09:00"))], day, at("09:05"));
    expect(breakdownByCategory(blocks)).toEqual([
      { categoryId: "read", minutes: 60 },
      { categoryId: null, minutes: 300 },
    ]);
  });
});
