"use client";

import { Check, Scissors, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CategoryIcon } from "@/components/checkin/category-icon";
import { duration } from "@/components/checkin/checkin-modal";
import { QuestionField } from "@/components/checkin/question-field";
import { answersToFields } from "@/lib/checkin/answers";
import { clockOf } from "@/lib/checkin/status";
import { formatClock } from "@/lib/checkin/store";
import type { Answers, Category, Question } from "@/lib/checkin/types";
import { createClient } from "@/lib/supabase/client";
import { clockToDayMs } from "@/lib/time/blocks";
import { splitSlot, type TrackedDay } from "@/lib/time";

export type EditTarget =
  /** Unknown time to fill: saves a new entry with source = backfill. */
  | { kind: "gap"; startMs: number; endMs: number }
  | { kind: "entry"; id: string; categoryId: string; startMs: number; endMs: number; crossesDay: boolean; answers: Answers };

type Props = {
  target: EditTarget;
  day: TrackedDay;
  timeZone: string;
  dayStartHour: number;
  categories: Category[];
  questions: Question[];
  /** Called after a successful save or delete. */
  onDone: () => void;
  onCancel: () => void;
};

const NULL_ANSWER_COLUMNS = { planned: null, trigger: null, focus: null, phone_checks: null, mood_after: null };

/** One part of a split. The last part's `minutes` is ignored: it takes whatever is left of the range. */
type Part = { key: number; categoryId: string | null; minutes: number; answers: Answers };

export function EntryEditor(p: Props) {
  const { target } = p;
  const dialog = useRef<HTMLDialogElement>(null);
  const keyCounter = useRef(1);
  const isEntry = target.kind === "entry";
  const timesLocked = isEntry && target.crossesDay;
  const [parts, setParts] = useState<Part[]>([
    { key: 0, categoryId: isEntry ? target.categoryId : null, minutes: 0, answers: isEntry ? target.answers : {} },
  ]);
  const [active, setActive] = useState(0);
  const [start, setStart] = useState(clockOf(target.startMs, p.timeZone));
  const [end, setEnd] = useState(clockOf(target.endMs, p.timeZone));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const current = parts[active];
  const questions = p.questions.filter((q) => q.categoryId === current.categoryId);
  const cat = p.categories.find((c) => c.id === current.categoryId);
  const byId = new Map(p.categories.map((c) => [c.id, c]));
  const ready = parts.every((x) => x.categoryId);

  /** Parse the two time fields into instants, or return an error message. */
  function readTimes(): { startMs: number; endMs: number } | string {
    if (timesLocked) return { startMs: target.startMs, endMs: target.endMs };
    const startMs = clockToDayMs(start, p.day, p.timeZone, p.dayStartHour);
    // The very end of the day reads as the day-start clock (03:00), which would otherwise mean its start.
    const endMs = end === clockOf(p.day.endMs, p.timeZone) ? p.day.endMs : clockToDayMs(end, p.day, p.timeZone, p.dayStartHour);
    if (startMs === null || endMs === null) return "Enter a start and end time.";
    if (endMs - startMs < 60_000) return "The end must be at least a minute after the start.";
    if (target.kind === "gap" && (startMs < target.startMs || endMs > target.endMs)) {
      return `Stay inside the unknown time: ${formatClock(target.startMs, p.timeZone)} – ${formatClock(target.endMs, p.timeZone)}.`;
    }
    return { startMs, endMs };
  }

  // The range as typed (the original while a time field is invalid), and each part's minutes within it.
  const typed = readTimes();
  const range = typeof typed === "string" ? { startMs: target.startMs, endMs: target.endMs } : typed;
  const totalMin = Math.max(1, Math.round((range.endMs - range.startMs) / 60_000));
  const fixedMin = parts.slice(0, -1).reduce((sum, x) => sum + x.minutes, 0);
  /** The last part takes the rest (≤ 0 when the range was made too short for the other parts). */
  const shown = parts.map((x, i) => (i === parts.length - 1 ? totalMin - fixedMin : x.minutes));
  const partStartMs = range.startMs + shown.slice(0, active).reduce((sum, m) => sum + m, 0) * 60_000;
  const partEndMs = partStartMs + Math.max(0, shown[active]) * 60_000;

  const patch = (i: number, change: Partial<Part>) => setParts((all) => all.map((x, j) => (j === i ? { ...x, ...change } : x)));

  function pick(id: string) {
    if (id === current.categoryId) return;
    // Answers belong to a category's questions: keep them only if the first part goes back to the original category.
    patch(active, { categoryId: id, answers: isEntry && active === 0 && id === target.categoryId ? target.answers : {} });
  }

  function split() {
    const mins = shown[active];
    if (mins < 2) return;
    const added = Math.floor(mins / 2);
    const next: Part = { key: keyCounter.current++, categoryId: null, minutes: added, answers: {} };
    setParts((all) => [...all.slice(0, active), { ...current, minutes: mins - added }, next, ...all.slice(active + 1)]);
    setActive(active + 1);
  }

  function removePart() {
    if (parts.length < 2) return;
    const absorber = active === 0 ? 1 : active - 1;
    setParts((all) =>
      all.map((x, j) => (j === absorber ? { ...x, minutes: x.minutes + shown[active] } : x)).filter((_, j) => j !== active),
    );
    setActive(active === 0 ? 0 : active - 1);
  }

  // Moves the boundary between the active part and the next one (the last part needs no update: it takes the rest).
  function moveBoundary(minutes: number) {
    const delta = minutes - current.minutes;
    setParts((all) =>
      all.map((x, j) => (j === active ? { ...x, minutes } : j === active + 1 ? { ...x, minutes: x.minutes - delta } : x)),
    );
  }

  async function save() {
    if (!ready) return;
    const times = readTimes();
    if (typeof times === "string") return setError(times);
    let spans: { startMs: number; endMs: number }[];
    try {
      spans = splitSlot(times, parts.map((x, i) => (i === parts.length - 1 ? null : x.minutes)));
    } catch {
      return setError("The parts don't fit in this time. Remove a part or make the time longer.");
    }
    setBusy(true);
    setError(null);
    const rows = parts.map((x, i) => ({
      category_id: x.categoryId!,
      start_at: new Date(spans[i].startMs).toISOString(),
      end_at: new Date(spans[i].endMs).toISOString(),
      ...answersToFields(
        p.questions.filter((q) => q.categoryId === x.categoryId),
        x.answers,
      ),
    }));
    const supabase = createClient();
    // An edited entry keeps its row as the first part; it is shrunk first so the new parts don't overlap it.
    if (target.kind === "entry") {
      const { error: err } = await supabase
        .from("entries")
        .update({ ...NULL_ANSWER_COLUMNS, ...rows[0] })
        .eq("id", target.id);
      if (err) return fail(err.code);
    }
    const added = (target.kind === "entry" ? rows.slice(1) : rows).map((r) => ({ ...r, source: "backfill" }));
    if (added.length) {
      const { error: err } = await supabase.from("entries").insert(added);
      if (err) {
        // The edited entry is already shrunk: show the result, the rest stays Unknown to fill again.
        if (target.kind === "entry") {
          setBusy(false);
          setError("Only the first part was saved; the rest is now Unknown. Check your connection and fill it again.");
          return;
        }
        return fail(err.code);
      }
    }
    p.onDone();
  }

  function fail(code: string | undefined) {
    setError(
      code === "23P01"
        ? "That overlaps another entry. Shorten it, or edit the neighbouring entry first."
        : "Couldn't save. Check your connection and try again.",
    );
    setBusy(false);
  }

  async function remove() {
    if (target.kind !== "entry") return;
    setBusy(true);
    const { error: err } = await createClient().from("entries").delete().eq("id", target.id);
    if (err) {
      setError("Couldn't delete. Check your connection and try again.");
      setBusy(false);
      return;
    }
    p.onDone();
  }

  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="editor-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) p.onCancel();
      }}
    >
      <div className="modal-head">
        <div style={{ flex: 1 }}>
          <h2 id="editor-title" className="card-title">
            {isEntry ? "Edit entry" : "Fill unknown time"}
          </h2>
          <p className="sm muted">
            {formatClock(target.startMs, p.timeZone)} – {formatClock(target.endMs, p.timeZone)}
          </p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={p.onCancel} disabled={busy}>
          <X className="lucide" aria-hidden /> Cancel
        </button>
      </div>

      <div className="modal-body" style={{ overflowY: "auto" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: ".5rem" }}>
          {p.categories.map((c) => (
            <button
              key={c.id}
              type="button"
              className="chip"
              data-kind={c.kind}
              aria-pressed={current.categoryId === c.id}
              onClick={() => pick(c.id)}
            >
              <CategoryIcon name={c.icon} />
              {c.name}
            </button>
          ))}
        </div>

        <div className="row" style={{ gap: "1rem", flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field">
            <label htmlFor="ed-start">From</label>
            <input id="ed-start" type="time" className="input" style={{ width: "9rem" }} value={start} disabled={timesLocked} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ed-end">To</label>
            <input id="ed-end" type="time" className="input" style={{ width: "9rem" }} value={end} disabled={timesLocked} onChange={(e) => setEnd(e.target.value)} />
          </div>
          {parts.length === 1 && (
            <button className="btn btn-secondary btn-sm" onClick={split} disabled={shown[0] < 2} title="Log several things in this time">
              <Scissors className="lucide" aria-hidden /> Split
            </button>
          )}
          {timesLocked && <p className="xs muted">This entry runs past midnight of this day, so its times can&apos;t be changed here.</p>}
        </div>

        {parts.length > 1 && (
          <div>
            <div className="section-label xs muted">
              Part {active + 1} of {parts.length}: {formatClock(partStartMs, p.timeZone)} – {formatClock(partEndMs, p.timeZone)}
            </div>
            <div className="split" role="tablist" aria-label="Parts of this time">
              {parts.map((x, i) => {
                const c = x.categoryId ? byId.get(x.categoryId) : undefined;
                return (
                  <div
                    key={x.key}
                    role="tab"
                    aria-selected={i === active}
                    tabIndex={0}
                    data-kind={c?.kind ?? "unknown"}
                    style={{
                      flex: `${Math.max(1, shown[i])} 1 0`,
                      cursor: "pointer",
                      outline: i === active ? "2px solid var(--ink)" : undefined,
                      outlineOffset: -2,
                    }}
                    onClick={() => setActive(i)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setActive(i)}
                  >
                    {c?.name ?? "?"} {duration(Math.max(0, shown[i]))}
                  </div>
                );
              })}
            </div>
            {active < parts.length - 1 && (
              <input
                type="range"
                className="range"
                aria-label="Where this part ends"
                min={1}
                max={Math.max(1, shown[active] + shown[active + 1] - 1)}
                value={current.minutes}
                onChange={(e) => moveBoundary(Number(e.target.value))}
              />
            )}
            <div style={{ display: "flex", gap: ".5rem", marginTop: ".5rem" }}>
              <button className="btn btn-secondary btn-sm" onClick={split} disabled={shown[active] < 2}>
                <Scissors className="lucide" aria-hidden /> Split this part
              </button>
              <button className="btn btn-ghost btn-sm" onClick={removePart}>
                Remove part
              </button>
            </div>
          </div>
        )}

        {cat && questions.length > 0 && (
          <div className="detail">
            <div className="section-label xs muted">{cat.name} details</div>
            <div className="qgrid">
              {questions.map((q) => (
                <FieldRow key={q.id} q={q} answers={current.answers} onChange={(a) => patch(active, { answers: a })} />
              ))}
            </div>
          </div>
        )}

        {error && (
          <p className="sm" role="alert" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
      </div>

      <div className="modal-foot">
        {isEntry && (
          <button className={confirmDelete ? "btn btn-danger" : "btn btn-ghost"} onClick={() => (confirmDelete ? remove() : setConfirmDelete(true))} disabled={busy}>
            <Trash2 className="lucide" aria-hidden /> {confirmDelete ? "Really delete?" : "Delete"}
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button className="btn btn-primary" onClick={save} disabled={!ready || busy}>
          <Check className="lucide" aria-hidden /> {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </dialog>
  );
}

function FieldRow({ q, answers, onChange }: { q: Question; answers: Answers; onChange: (a: Answers) => void }) {
  return (
    <>
      <label>{q.label}</label>
      <QuestionField
        question={q}
        value={answers[q.id]}
        onChange={(v) => {
          const next = { ...answers };
          if (v === undefined) delete next[q.id];
          else next[q.id] = v;
          onChange(next);
        }}
      />
    </>
  );
}
