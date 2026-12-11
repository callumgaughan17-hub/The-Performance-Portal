export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { fmtDay } from "@/lib/booking";
import { loadGroupSession } from "@/lib/group-sessions";
import {
  defaultTestSource,
  effectiveMonitor,
  launchMonitorLabel,
  showsTrackmanImport,
} from "@/lib/launch-monitor";
import { parseMakes } from "@/lib/putting-test";
import CoachManualCombineForm, {
  type ExistingCombine,
} from "@/app/coach-manual-combine-form";
import CombineImportForm from "@/app/combine-import-form";
import CombineCsvForm from "@/app/combine-csv-form";
import PuttingTestForm from "@/app/putting-test-form";
import SettingsSection from "@/app/settings-section";

/** Enter (or edit) one pupil's result in one session test. Every
    Test Centre entry route is here: Combine by hand, Trackman
    link import, CSV import, and the putting test. */
export default async function GroupSessionEnterPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { pupil?: string; test?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/test-area");

  const sessionId = Number(params.id);
  const testId = Number(searchParams.test);
  const pupilId = searchParams.pupil ?? "";
  if (!Number.isFinite(sessionId) || !Number.isFinite(testId) || !pupilId) {
    notFound();
  }
  const loaded = await loadGroupSession(createAdminClient(), sessionId);
  if (!loaded || loaded.session.coach_id !== session.userId) notFound();
  const test = loaded.tests.find((t) => t.id === testId);
  const pupil = loaded.pupils.find((p) => p.id === pupilId);
  if (!test || !pupil) notFound();
  if (loaded.session.status !== "open") {
    redirect(`/coach/group-sessions/${sessionId}`);
  }

  const pupilLabel = pupil.full_name ?? pupil.email;
  const entry = (loaded.entriesByTest.get(test.id) ?? []).find(
    (e) => e.pupilId === pupil.id,
  );
  const existingCombine =
    entry?.combineId != null
      ? ((loaded.combinesById.get(entry.combineId) ?? null) as ExistingCombine | null)
      : null;
  const existingPutting =
    entry?.puttingTestId != null
      ? loaded.puttingById.get(entry.puttingTestId)
      : undefined;
  const existingMakes = existingPutting
    ? parseMakes(existingPutting.makes_json)
    : null;
  const pupilSystem = effectiveMonitor(
    pupil.launch_monitor,
    session.profile.launch_monitor,
  );
  const sessionHref = `/coach/group-sessions/${sessionId}`;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            {test.label} — {pupilLabel}
          </h1>
          <p className="text-sm text-slate-500">
            {loaded.session.name} · {fmtDay(loaded.session.session_date)}
            {entry?.raw != null
              ? ` · current result ${entry.rawLabel} — saving replaces it`
              : ""}
          </p>
        </div>
        <Link
          href={sessionHref}
          className="shrink-0 text-sm font-semibold text-masters-700 underline"
        >
          ← Session
        </Link>
      </section>

      {test.kind === "putting" ? (
        <SettingsSection
          title="Putting test"
          id="putting-entry"
          defaultOpen
          contentClassName="space-y-3 pt-3"
        >
          <PuttingTestForm
            pupilId={pupil.id}
            pupilLabel={pupilLabel}
            asCoach
            bare
            sessionTestId={test.id}
            defaultDate={
              (existingPutting?.test_date as string | undefined) ??
              loaded.session.session_date
            }
            existingMakes={existingMakes}
          />
        </SettingsSection>
      ) : (
        <>
          {showsTrackmanImport(pupilSystem) ? (
            <SettingsSection
              title="Import a test"
              id="import-entry"
              contentClassName="space-y-3 pt-3"
            >
              <CombineImportForm
                pupilId={pupil.id}
                pupilLabel={pupilLabel}
                bare
                sessionTestId={test.id}
                sessionHref={sessionHref}
              />
              <CombineCsvForm
                pupilId={pupil.id}
                pupilLabel={pupilLabel}
                bare
                sessionTestId={test.id}
                sessionHref={sessionHref}
              />
            </SettingsSection>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
              {pupilLabel} tests on{" "}
              <span className="font-semibold">
                {launchMonitorLabel(pupilSystem)}
              </span>{" "}
              — add their test by hand below. The Trackman link import
              only applies to Trackman.
            </p>
          )}

          <SettingsSection
            title="Add a test by hand"
            id="manual-entry"
            defaultOpen
            contentClassName="space-y-3 pt-3"
          >
            <CoachManualCombineForm
              pupilId={pupil.id}
              defaultSource={defaultTestSource(pupilSystem)}
              intro={
                showsTrackmanImport(pupilSystem)
                  ? "Or import the Trackman link or CSV above and the numbers fill themselves in. This form is the fallback when there is no link or file."
                  : "Enter the numbers from their tracking system. The yardage grid is the same 10-target protocol for every system."
              }
              sessionTestId={test.id}
              defaultDate={loaded.session.session_date}
              existing={existingCombine}
            />
          </SettingsSection>
        </>
      )}
    </div>
  );
}
