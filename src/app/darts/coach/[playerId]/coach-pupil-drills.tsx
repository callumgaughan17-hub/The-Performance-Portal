"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DARTS_DRILL_CATEGORIES,
  DARTS_DRILL_LIBRARY,
  type DartsDrillAssignmentRow,
  type DartsDrillRow,
} from "@/lib/darts";
import { assignDartsDrill, toggleSquadDrill } from "../actions";

/**
 * Coach pupil-detail drills (Stage 5): assigned list with
 * mark/unmark done, plus the assign-a-drill form — library pick
 * or custom title/category/instructions.
 */
export default function CoachPupilDrills({
  playerId,
  drills,
  assignments,
}: {
  playerId: number;
  drills: DartsDrillRow[];
  assignments: DartsDrillAssignmentRow[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<"library" | "custom">("library");
  const [librarySlug, setLibrarySlug] = useState(DARTS_DRILL_LIBRARY[0].slug);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("scoring");
  const [instructions, setInstructions] = useState("");

  const drillById = new Map(drills.map((drill) => [drill.id, drill]));
  const assigned = assignments
    .map((assignment) => ({
      assignment,
      drill: drillById.get(assignment.drill_id),
    }))
    .filter((row) => row.drill);

  function run(action: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error ?? "That couldn't be saved — please try again.");
        return;
      }
      setNotice(done);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {assigned.length === 0 ? (
        <p className="text-sm leading-6 text-white/85">
          No drills assigned yet — set one below and it lands on
          their drills page.
        </p>
      ) : (
        <ul className="space-y-2">
          {assigned.map(({ assignment, drill }) => (
            <li
              key={assignment.id}
              className="flex items-center justify-between gap-3 rounded-xl bg-white/10 px-3 py-2.5"
            >
              <div>
                <p className="text-sm font-semibold text-white">
                  {drill?.title}
                </p>
                <p className="text-xs capitalize text-white/70">
                  {drill?.category}
                  {assignment.done_at
                    ? ` · done ${new Date(assignment.done_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" })}`
                    : " · to do"}
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(
                    () =>
                      toggleSquadDrill({
                        playerId,
                        assignmentId: assignment.id,
                      }),
                    assignment.done_at ? "Marked as to do." : "Marked done.",
                  )
                }
                className={
                  assignment.done_at
                    ? "badge shrink-0 bg-emerald-400 text-[#052e16]"
                    : "badge shrink-0 bg-white/15 text-white"
                }
              >
                {assignment.done_at ? "Done ✓" : "Mark done"}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-xl bg-white/10 p-3">
        <p className="text-sm font-bold text-white">Assign a drill</p>
        <div className="mt-2 flex gap-2">
          {(["library", "custom"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setMode(option)}
              className={
                mode === option
                  ? "badge bg-gold-bright text-[#052e16]"
                  : "badge bg-white/15 text-white"
              }
            >
              {option === "library" ? "From the library" : "Custom drill"}
            </button>
          ))}
        </div>

        {mode === "library" ? (
          <label className="mt-3 block">
            <span className="label text-white/85">Drill</span>
            <select
              className="input"
              value={librarySlug}
              onChange={(event) => setLibrarySlug(event.target.value)}
            >
              {DARTS_DRILL_CATEGORIES.map(({ category: cat, title: catTitle }) => (
                <optgroup key={cat} label={catTitle}>
                  {DARTS_DRILL_LIBRARY.filter((d) => d.category === cat).map(
                    (drill) => (
                      <option key={drill.slug} value={drill.slug}>
                        {drill.title} — {drill.target}
                      </option>
                    ),
                  )}
                </optgroup>
              ))}
            </select>
          </label>
        ) : (
          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="label text-white/85">Title</span>
              <input
                className="input"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. D16 under pressure"
                maxLength={120}
              />
            </label>
            <label className="block">
              <span className="label text-white/85">Category</span>
              <select
                className="input"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                {DARTS_DRILL_CATEGORIES.map(({ category: cat, title: catTitle }) => (
                  <option key={cat} value={cat}>
                    {catTitle}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label text-white/85">Instructions</span>
              <textarea
                className="input"
                rows={3}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                placeholder="What to throw, how many, what counts as done…"
                maxLength={1000}
              />
            </label>
          </div>
        )}

        {error ? (
          <p className="mt-3 text-sm font-semibold text-red-300">{error}</p>
        ) : null}
        {notice ? (
          <p className="mt-3 text-sm font-semibold text-emerald-300">{notice}</p>
        ) : null}

        <button
          type="button"
          disabled={pending}
          onClick={() =>
            run(
              () =>
                assignDartsDrill({
                  playerId,
                  librarySlug: mode === "library" ? librarySlug : null,
                  title,
                  category,
                  instructions,
                }),
              "Drill assigned.",
            )
          }
          className="btn-gold mt-3 disabled:opacity-50"
        >
          {pending ? "Saving…" : "Assign drill"}
        </button>
      </div>
    </div>
  );
}
