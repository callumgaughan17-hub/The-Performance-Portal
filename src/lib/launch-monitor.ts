/**
 * Launch-monitor / tracking-system support.
 *
 * A coach picks their system at sign-up; it scopes which test a
 * pupil takes and which leaderboard slice they appear on, so scores
 * from different monitors never share a board. All data entered so
 * far is Trackman, so 'trackman' is the default everywhere (new
 * profiles, old rows, test inserts).
 */

export type LaunchMonitorId =
  | "trackman"
  | "flightscope"
  | "skytrak"
  | "foresight"
  | "mixed"
  | "none";

/** Test sources — one per leaderboard slice. 'tpp' is the TPP
 * Skills Test: the standardised 10-target protocol (same yardages
 * as the Combine) that runs on any monitor, used where a system
 * has no single overall score (Foresight) or systems mix. */
export type TestSourceId =
  | "trackman"
  | "flightscope"
  | "skytrak"
  | "foresight"
  | "tpp";

/** Systems a coach can pick at sign-up (and change in Settings). */
export const LAUNCH_MONITORS: {
  id: LaunchMonitorId;
  label: string;
  blurb: string;
}[] = [
  { id: "trackman", label: "Trackman", blurb: "Trackman Combine" },
  { id: "flightscope", label: "FlightScope", blurb: "FS Skills" },
  { id: "skytrak", label: "SkyTrak", blurb: "Skills Assessment" },
  { id: "foresight", label: "Foresight", blurb: "FSX Skills Challenge" },
  { id: "mixed", label: "More than one", blurb: "Pupils test on different systems" },
  { id: "none", label: "None yet", blurb: "No launch monitor yet" },
];

export type TestSource = {
  id: TestSourceId;
  /** Full test name, e.g. "Trackman Combine". */
  label: string;
  /** Short name for pills/tabs, e.g. "Trackman". */
  shortLabel: string;
  /** Label for the total-score field on the manual form. */
  scoreLabel: string;
  /** Noun for "No … test yet" / "First … test this month" notes. */
  testNoun: string;
  /** 'higher' = a bigger number is better; 'lower' = a falling
   * number is an improvement (SkyTrak Dynamic Handicap). */
  direction: "higher" | "lower";
};

export const TEST_SOURCES: TestSource[] = [
  {
    id: "trackman",
    label: "Trackman Combine",
    shortLabel: "Trackman",
    scoreLabel: "Total Combine score",
    testNoun: "Combine test",
    direction: "higher",
  },
  {
    id: "flightscope",
    label: "FlightScope Skills",
    shortLabel: "FlightScope",
    scoreLabel: "Total FS Skills score",
    testNoun: "Skills test",
    direction: "higher",
  },
  {
    id: "skytrak",
    label: "SkyTrak Skills",
    shortLabel: "SkyTrak",
    scoreLabel: "Dynamic Handicap",
    testNoun: "Skills Assessment",
    direction: "lower",
  },
  {
    id: "foresight",
    label: "Foresight Skills",
    shortLabel: "Foresight",
    scoreLabel: "TPP Skills Test score",
    testNoun: "Skills test",
    direction: "higher",
  },
  {
    id: "tpp",
    label: "TPP Skills Test",
    shortLabel: "TPP",
    scoreLabel: "TPP Skills Test score",
    testNoun: "Skills Test",
    direction: "higher",
  },
];

export function isLaunchMonitor(v: unknown): v is LaunchMonitorId {
  return (
    typeof v === "string" &&
    (LAUNCH_MONITORS as { id: string }[]).some((m) => m.id === v)
  );
}

export function isTestSource(v: unknown): v is TestSourceId {
  return (
    typeof v === "string" &&
    (TEST_SOURCES as { id: string }[]).some((s) => s.id === v)
  );
}

export function launchMonitorLabel(id: unknown): string {
  const found = LAUNCH_MONITORS.find((m) => m.id === id);
  return found ? found.label : "Trackman";
}

/** The TestSource for an id, defaulting to Trackman for anything
 * unknown or missing (e.g. rows written before the column existed). */
export function testSource(id: unknown): TestSource {
  const found = TEST_SOURCES.find((s) => s.id === id);
  return found ?? TEST_SOURCES[0]!;
}

export function testSourceLabel(id: unknown): string {
  return testSource(id).label;
}

/** The test source a manual form defaults to for a system.
 * Foresight has no single overall score, so its comparable test is
 * the TPP Skills Test protocol — stored under 'foresight' so its
 * board stays separate. Mixed systems default to the TPP test. */
export function defaultTestSource(monitor: unknown): TestSourceId {
  if (monitor === "flightscope") return "flightscope";
  if (monitor === "skytrak") return "skytrak";
  if (monitor === "foresight") return "foresight";
  if (monitor === "mixed") return "tpp";
  return "trackman";
}

/** Whether the Trackman link import and TPS CSV upload apply to a
 * system — only Trackman (and unset/mixed, where Trackman may be
 * one of the systems in use). */
export function showsTrackmanImport(monitor: unknown): boolean {
  return (
    monitor === "trackman" ||
    monitor === "mixed" ||
    monitor === "none" ||
    monitor == null
  );
}

/** Effective system for a pupil: their own when set, else their
 * coach's, else Trackman. A pupil on 'none' falls through to the
 * coach's system. */
export function effectiveMonitor(
  pupilMonitor: unknown,
  coachMonitor: unknown,
): LaunchMonitorId {
  if (isLaunchMonitor(pupilMonitor) && pupilMonitor !== "none")
    return pupilMonitor;
  if (isLaunchMonitor(coachMonitor)) return coachMonitor;
  return "trackman";
}
