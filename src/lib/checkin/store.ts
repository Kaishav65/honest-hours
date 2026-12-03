// Tiny shared store so the status bar can show the live state (tracking / busy / sleeping) and the
// next check-in, and can send commands, while the check-in controller owns the timer and popups.

export type Mode = {
  status: "normal" | "busy" | "sleeping" | "pomodoro";
  /** While a pomodoro runs: the subject name. */
  label: string | null;
  sinceMs: number | null;
  untilMs: number | null;
};

export type CheckinStatus = {
  nextDueMs: number | null;
  timeZone: string;
  mode: Mode;
  /** Name of the one-tap routine ("Office day"), or null when the user has none. */
  routineName: string | null;
  /** Study streak (days) and saved freezes, or null before the controller has loaded. */
  streak: { days: number; freezes: number } | null;
};

const NORMAL: Mode = { status: "normal", label: null, sinceMs: null, untilMs: null };
let state: CheckinStatus = { nextDueMs: null, timeZone: "Asia/Kolkata", mode: NORMAL, routineName: null, streak: null };
const listeners = new Set<() => void>();

export const subscribeCheckin = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const getCheckinStatus = () => state;
export const getServerCheckinStatus = () => state;

export function setCheckinStatus(next: CheckinStatus) {
  const same =
    next.nextDueMs === state.nextDueMs &&
    next.timeZone === state.timeZone &&
    next.routineName === state.routineName &&
    next.streak?.days === state.streak?.days &&
    next.streak?.freezes === state.streak?.freezes &&
    next.mode.status === state.mode.status &&
    next.mode.label === state.mode.label &&
    next.mode.sinceMs === state.mode.sinceMs &&
    next.mode.untilMs === state.mode.untilMs;
  if (same) return;
  state = next;
  listeners.forEach((fn) => fn());
}

export type Command = "log-now" | "busy" | "sleep" | "awake" | "end-busy" | "routine";
const EVENT = "hh:command";
type CommandDetail = { command: Command; fromMs?: number };
/** `fromMs` (log-now only): start the popup there instead of at the current slot start (Timeline "Now" block). */
export const sendCommand = (command: Command, fromMs?: number) =>
  window.dispatchEvent(new CustomEvent<CommandDetail>(EVENT, { detail: { command, fromMs } }));
export function onCommand(fn: (command: Command, fromMs?: number) => void) {
  const handler = (e: Event) => {
    const d = (e as CustomEvent<CommandDetail>).detail;
    fn(d.command, d.fromMs);
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

// The Focus page asks the controller (which owns the timer and the popups) to start or stop a pomodoro.
export type PomodoroRequest = { subjectId: string; subjectName: string; minutes: number };
type PomodoroCommand = { type: "start"; request: PomodoroRequest } | { type: "stop" };
const POMO_EVENT = "hh:pomodoro";
export const sendPomodoro = (command: PomodoroCommand) =>
  window.dispatchEvent(new CustomEvent<PomodoroCommand>(POMO_EVENT, { detail: command }));
export function onPomodoro(fn: (command: PomodoroCommand) => void) {
  const handler = (e: Event) => fn((e as CustomEvent<PomodoroCommand>).detail);
  window.addEventListener(POMO_EVENT, handler);
  return () => window.removeEventListener(POMO_EVENT, handler);
}

export function formatClock(ms: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone, hour: "numeric", minute: "2-digit" })
    .format(ms)
    .toUpperCase();
}
