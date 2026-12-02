import type { CategoryKind } from "@/lib/checkin/types";
import { type TrackedDay } from "@/lib/time";
import { clockToDayMs } from "@/lib/time/blocks";

const MIN = 60_000;
export const POMODORO_MIN = 25; // goal remaining ÷ 25, rounded up (PLAN §11)
export const POMODORO_SLOT_MIN = 30; // free time left ÷ 30, rounded down

export type InsightEntry = {
  categoryId: string;
  startMs: number;
  endMs: number;
  kind: CategoryKind;
  value: "productive" | "neutral" | "waste";
  planned: boolean | null;
};

export type TodayStats = {
  passedMin: number;
  loggedMin: number;
  unknownMin: number;
  /** logged ÷ minutes passed today, 0–100 */
  trackedPct: number;
  studyMin: number;
  entertainmentMin: number;
  restMin: number;
  /** study + entertainment + rest. Unknown is never counted as free. */
  freeMin: number;
  /** waste-value time that wasn't planned */
  wastedMin: number;
  wastedSessions: number;
  goalRemainingMin: number;
  pomodorosNeeded: number;
  freeLeftMin: number;
  pomodorosPossible: number;
  byCategory: { categoryId: string; kind: CategoryKind; min: number }[];
};

/** Entry minutes inside [day start, min(day end, now)], so nothing in the future or in other days counts. */
const clippedMin = (e: { startMs: number; endMs: number }, from: number, to: number) =>
  Math.max(0, Math.min(e.endMs, to) - Math.max(e.startMs, from)) / MIN;

export function computeToday(input: {
  entries: InsightEntry[];
  day: TrackedDay;
  nowMs: number;
  goalMin: number;
  usualSleepMs: number;
}): TodayStats {
  const { entries, day, nowMs, goalMin, usualSleepMs } = input;
  const to = Math.min(day.endMs, Math.floor(nowMs / MIN) * MIN);
  const passedMin = Math.max(0, (to - day.startMs) / MIN);

  const byCat = new Map<string, { categoryId: string; kind: CategoryKind; min: number }>();
  let wastedMin = 0;
  let wastedSessions = 0;
  // A session is a run of back-to-back unplanned entries of the same category (three 30-min Instagram slots = 1).
  let lastWaste = null as { categoryId: string; endMs: number } | null;
  for (const e of [...entries].sort((a, b) => a.startMs - b.startMs)) {
    const min = clippedMin(e, day.startMs, to);
    if (min <= 0) continue;
    const row = byCat.get(e.categoryId) ?? { categoryId: e.categoryId, kind: e.kind, min: 0 };
    row.min += min;
    byCat.set(e.categoryId, row);
    const wasted = e.value === "waste" && e.planned !== true;
    if (wasted) {
      wastedMin += min;
      if (lastWaste?.categoryId !== e.categoryId || e.startMs > lastWaste.endMs) wastedSessions += 1;
    }
    lastWaste = wasted ? { categoryId: e.categoryId, endMs: e.endMs } : null;
  }
  const byCategory = [...byCat.values()].sort((a, b) => b.min - a.min);
  const ofKind = (k: CategoryKind) => byCategory.filter((c) => c.kind === k).reduce((s, c) => s + c.min, 0);

  const loggedMin = byCategory.reduce((s, c) => s + c.min, 0);
  const studyMin = ofKind("study");
  const entertainmentMin = ofKind("entertainment");
  const restMin = ofKind("rest");
  const goalRemainingMin = Math.max(0, goalMin - studyMin);
  const freeLeftMin = Math.max(0, (usualSleepMs - nowMs) / MIN);

  return {
    passedMin,
    loggedMin,
    unknownMin: Math.max(0, passedMin - loggedMin),
    trackedPct: passedMin > 0 ? Math.min(100, (loggedMin / passedMin) * 100) : 0,
    studyMin,
    entertainmentMin,
    restMin,
    freeMin: studyMin + entertainmentMin + restMin,
    wastedMin,
    wastedSessions,
    goalRemainingMin,
    pomodorosNeeded: Math.ceil(goalRemainingMin / POMODORO_MIN),
    freeLeftMin,
    pomodorosPossible: Math.floor(freeLeftMin / POMODORO_SLOT_MIN),
    byCategory,
  };
}

export const DEFAULT_USUAL_SLEEP = "22:00";

/** The "usual sleep" time from profiles.settings ("HH:MM"), or the 10 PM default. */
export function readUsualSleep(settings: unknown): string {
  const v = (settings as { usual_sleep?: unknown } | null)?.usual_sleep;
  return typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v) ? v : DEFAULT_USUAL_SLEEP;
}

/** Usual sleep time on `day`. Clock times before the day start (e.g. 01:00) fall on the next calendar date. */
export function usualSleepMs(usualSleep: string, day: TrackedDay, timeZone: string, dayStartHour: number) {
  return (
    clockToDayMs(usualSleep, day, timeZone, dayStartHour) ??
    clockToDayMs(DEFAULT_USUAL_SLEEP, day, timeZone, dayStartHour) ??
    day.endMs
  );
}
