"use client";

import { useMemo, useState } from "react";
import {
  DARTS_DRILL_CATEGORIES,
  DARTS_DRILL_LIBRARY,
  type DartsDrillAssignmentRow,
  type DartsDrillRow,
} from "@/lib/darts";
import { toggleAssignedDrill, toggleLibraryDrill } from "./actions";

/**
 * Darts drills — Stage 4. This week's coach-assigned drills with
 * Done/To do toggles, the starter library by category with
 * "done today" tick-off, and completed history. Ticks write real
 * darts_drill_assignments rows via the server actions.
 */

function londonDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", {
    timeZone: "Europe/London",
  });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  });
}

export default function DrillsClient({
  drills,
  assignments: initialAssignments,
  ownProfileId,
}: {
  drills: DartsDrillRow[];
  assignments: DartsDrillAssignmentRow[];
  ownProfileId: string;
}) {
  const [assignments, setAssignments] = useState(initialAssignments);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Library completions made this session, before a page refresh
  // brings the real assignment rows back.
  const [sessionDone, setSessionDone] = useState<Record<string, boolean>>({});

  const drillById = useMemo(
    () => new Map(drills.map((drill) => [drill.id, drill])),
    [drills],
  );
  const libraryTitles = useMemo(
    () => new Set(DARTS_DRILL_LIBRARY.map((d) => `${d.category}:${d.title}`)),
    [],
  );
  const isLibraryRow = (drill: DartsDrillRow) =>
    drill.coach_id === ownProfileId &&
    libraryTitles.has(`${drill.category}:${drill.title}`);

  const today = londonDate(new Date().toISOString());

  const assigned = assignments.filter((a) => {
    const drill = drillById.get(a.drill_id);
    return drill != null && !isLibraryRow(drill);
  });

  const libraryDoneToday = (slug: string, title: string, category: string) => {
    if (slug in sessionDone) return sessionDone[slug];
    return assignments.some((a) => {
      const drill = drillById.get(a.drill_id);
      return (
        drill != null &&
        isLibraryRow(drill) &&
        drill.title === title &&
        drill.category === category &&
        a.done_at != null &&
        londonDate(a.done_at) === today
      );
    });
  };

  const completed = assignments
    .filter((a) => a.done_at != null && drillById.has(a.drill_id))
    .sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));

  const tickLibrary = async (slug: string) => {
    if (busy) return;
    setBusy(slug);
    setError(null);
    try {
      const result = await toggleLibraryDrill(slug);
      if (result.ok) {
        setSessionDone((prev) => ({ ...prev, [slug]: result.done }));
      } else {
        setError(result.error);
      }
    } catch {
      setError("The drill couldn't be saved — check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const tickAssigned = async (assignment: DartsDrillAssignmentRow) => {
    if (busy) return;
    setBusy(`assignment-${assignment.id}`);
    setError(null);
    try {
      const result = await toggleAssignedDrill(assignment.id);
      if (result.ok) {
        setAssignments((prev) =>
          prev.map((a) =>
            a.id === assignment.id
              ? { ...a, done_at: result.done ? new Date().toISOString() : null }
              : a,
          ),
        );
      } else {
        setError(result.error);
      }
    } catch {
      setError("The drill couldn't be saved — check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-2xl font-bold text-white">
          Drills &amp; practice
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Coach-set drills plus the starter library — scoring, doubles,
          checkouts, bull and pressure routines. Tick them off as you go,
          same as golf.
        </p>
      </section>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 ring-1 ring-red-200">
          {error}
        </p>
      )}

      <section className="space-y-3">
        <h3 className="font-display text-xl font-bold text-masters-900">
          This week&apos;s drills
        </h3>
        {assigned.length === 0 ? (
          <div className="card box-dark border-gold/60">
            <p className="text-sm leading-6 text-white/85">
              No coach-set drills this week. Pick from the library below —
              ticking one off logs it for your coach to see.
            </p>
          </div>
        ) : (
          assigned.map((assignment) => {
            const drill = drillById.get(assignment.drill_id);
            if (!drill) return null;
            const done = assignment.done_at != null;
            return (
              <div
                key={assignment.id}
                className="card box-dark flex items-start justify-between gap-3 border-gold/60"
              >
                <div>
                  <p className="font-semibold text-white">{drill.title}</p>
                  <p className="text-xs font-bold uppercase tracking-wide text-gold-bright">
                    {drill.category}
                  </p>
                  {drill.instructions && (
                    <p className="mt-1 text-sm leading-6 text-white/85">
                      {drill.instructions}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => tickAssigned(assignment)}
                  disabled={busy != null}
                  aria-pressed={done}
                  className={
                    done
                      ? "badge shrink-0 bg-emerald-400 text-[#052e16] disabled:opacity-50"
                      : "badge shrink-0 bg-gold text-masters-900 disabled:opacity-50"
                  }
                >
                  {busy === `assignment-${assignment.id}`
                    ? "Saving…"
                    : done
                      ? "Done ✓"
                      : "Mark done"}
                </button>
              </div>
            );
          })
        )}
      </section>

      {DARTS_DRILL_CATEGORIES.map(({ category, title }) => (
        <section key={category} id={category} className="space-y-3">
          <h3 className="font-display text-xl font-bold text-masters-900">
            {title}
          </h3>
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
            {DARTS_DRILL_LIBRARY.filter((d) => d.category === category).map(
              (drill) => {
                const done = libraryDoneToday(
                  drill.slug,
                  drill.title,
                  drill.category,
                );
                return (
                  <div
                    key={drill.slug}
                    className={`card box-dark ${done ? "border-gold ring-2 ring-gold/70" : "border-gold/60"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-semibold text-white">{drill.title}</p>
                      <span className="badge shrink-0 bg-white/15 text-white">
                        {drill.category}
                      </span>
                    </div>
                    <p className="mt-1 text-sm leading-6 text-white/85">
                      {drill.instructions}
                    </p>
                    <p className="mt-2 text-sm font-semibold text-gold-bright">
                      Target: {drill.target}
                    </p>
                    <button
                      type="button"
                      onClick={() => tickLibrary(drill.slug)}
                      disabled={busy != null}
                      aria-pressed={done}
                      className={`mt-3 rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50 ${
                        done
                          ? "bg-emerald-400 text-[#052e16]"
                          : "bg-gold text-masters-900"
                      }`}
                    >
                      {busy === drill.slug
                        ? "Saving…"
                        : done
                          ? "Done today ✓"
                          : "Done today"}
                    </button>
                  </div>
                );
              },
            )}
          </div>
        </section>
      ))}

      <section className="card box-dark border-gold/60">
        <h3 className="font-display text-xl font-bold text-white">
          Completed
        </h3>
        {completed.length === 0 ? (
          <p className="mt-1 text-sm leading-6 text-white/85">
            Nothing ticked off yet — your completed drills land here.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-white/10">
            {completed.slice(0, 15).map((assignment) => {
              const drill = drillById.get(assignment.drill_id);
              if (!drill || !assignment.done_at) return null;
              return (
                <li
                  key={assignment.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm text-white/85"
                >
                  <span>
                    {drill.title}{" "}
                    <span className="text-xs font-bold uppercase tracking-wide text-gold-bright">
                      {drill.category}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold text-gold-bright">
                    {formatDate(assignment.done_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
