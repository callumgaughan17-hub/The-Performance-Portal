"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  CHECKOUT_CHALLENGE_TARGETS,
  DARTS_TESTS,
  DOUBLES_TARGETS,
  dartsTestBest,
  dartsTestLowerIsBetter,
  type DartsTestKind,
  type DartsTestRow,
} from "@/lib/darts";
import { checkoutRoute, isBust, type ThrownDart } from "@/lib/darts-scorer";
import DartGrid, { VisitChips } from "../dart-grid";
import { saveDartsTest } from "./actions";

/**
 * Darts Test Centre — Stage 4. Five tests, four playable here
 * (501 legs live in the scorer): checkout challenge, doubles
 * around the board, scoring test, bull test. Tap entry reuses
 * the scorer grid; results save to darts_tests with score
 * recomputed server-side. Latest, best and history per test.
 */

type Phase = "intro" | "playing" | "result" | "saved";

type CheckoutAttempt = {
  target: number;
  taken: boolean;
  dartsUsed: number;
  route: string[];
};

const HOW: Record<DartsTestKind, string> = {
  checkout:
    "10 finishes from 32 up to 161, one visit (3 darts) at each. Tap every dart as thrown — bust and the finish is gone. Score: finishes taken out of 10.",
  doubles:
    "Hit D1 through D20 then the bull, in order. Tap Hit or Miss for every dart. Score: total darts — lower is better.",
  scoring:
    "10 visits at treble 20, tap every dart. Score: total points, with ton-plus visits and 180s counted.",
  bull: "10 darts at the bull. Score: points — 50 for the bull, 25 for the outer.",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

export default function TestCentreClient({
  initialTests,
}: {
  initialTests: DartsTestRow[];
}) {
  const [tests, setTests] = useState<DartsTestRow[]>(initialTests);
  const [kind, setKind] = useState<DartsTestKind>("checkout");
  const [phase, setPhase] = useState<Phase>("intro");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);

  // Checkout state
  const [attempts, setAttempts] = useState<CheckoutAttempt[]>([]);
  const [visit, setVisit] = useState<ThrownDart[]>([]);
  const [visitBust, setVisitBust] = useState(false);
  const [visitTaken, setVisitTaken] = useState(false);

  // Doubles state
  const [doubleResults, setDoubleResults] = useState<number[]>([]);
  const [dartsAtDouble, setDartsAtDouble] = useState(0);

  // Scoring state
  const [scoringVisits, setScoringVisits] = useState<number[]>([]);
  const [scoringDarts, setScoringDarts] = useState<string[]>([]);

  // Bull state
  const [bullDarts, setBullDarts] = useState<number[]>([]);

  // Focus First links land on #scoring / #doubles etc.
  useEffect(() => {
    const hash = window.location.hash.replace("#", "");
    if (DARTS_TESTS.some((t) => t.kind === hash)) {
      setKind(hash as DartsTestKind);
    }
  }, []);

  const test = DARTS_TESTS.find((t) => t.kind === kind) ?? DARTS_TESTS[0];
  const history = useMemo(
    () => tests.filter((t) => t.kind === kind),
    [tests, kind],
  );
  const best = dartsTestBest(tests, kind);

  const start = (next: DartsTestKind) => {
    setKind(next);
    setAttempts([]);
    setVisit([]);
    setVisitBust(false);
    setVisitTaken(false);
    setDoubleResults([]);
    setDartsAtDouble(0);
    setScoringVisits([]);
    setScoringDarts([]);
    setBullDarts([]);
    setSaveError(null);
    setConfirmQuit(false);
    setPhase("playing");
  };

  /* ---------------- checkout ---------------- */
  const checkoutTarget =
    CHECKOUT_CHALLENGE_TARGETS[attempts.length] ?? null;
  const checkoutRemaining =
    checkoutTarget == null
      ? 0
      : checkoutTarget - (visitBust ? 0 : visit.reduce((s, d) => s + d.value, 0));
  const checkoutVisitDone = visitBust || visitTaken || visit.length >= 3;

  const throwCheckoutDart = (dart: ThrownDart) => {
    if (checkoutVisitDone || checkoutTarget == null) return;
    const remainingBefore =
      checkoutTarget - visit.reduce((s, d) => s + d.value, 0);
    if (isBust(remainingBefore, dart)) setVisitBust(true);
    else if (remainingBefore - dart.value === 0) setVisitTaken(true);
    setVisit((prev) => [...prev, dart]);
  };

  const nextCheckout = () => {
    if (checkoutTarget == null || !checkoutVisitDone) return;
    const attempt: CheckoutAttempt = {
      target: checkoutTarget,
      taken: visitTaken,
      dartsUsed: visit.length,
      route: visit.map((d) => d.label),
    };
    const next = [...attempts, attempt];
    setAttempts(next);
    setVisit([]);
    setVisitBust(false);
    setVisitTaken(false);
    if (next.length >= CHECKOUT_CHALLENGE_TARGETS.length) setPhase("result");
  };

  /* ---------------- doubles ---------------- */
  const doubleTarget = DOUBLES_TARGETS[doubleResults.length] ?? null;
  const doublesTotal =
    doubleResults.reduce((s, d) => s + d, 0) + dartsAtDouble;

  const doublesMiss = () => setDartsAtDouble((n) => n + 1);
  const doublesHit = () => {
    const next = [...doubleResults, dartsAtDouble + 1];
    setDoubleResults(next);
    setDartsAtDouble(0);
    if (next.length >= DOUBLES_TARGETS.length) setPhase("result");
  };
  const doublesUndo = () => {
    if (dartsAtDouble > 0) {
      setDartsAtDouble((n) => n - 1);
    } else if (doubleResults.length > 0) {
      const prev = doubleResults[doubleResults.length - 1];
      setDoubleResults(doubleResults.slice(0, -1));
      setDartsAtDouble(Math.max(0, prev - 1));
    }
  };

  /* ---------------- scoring ---------------- */
  const scoringTotal =
    scoringVisits.reduce((s, v) => s + v, 0) +
    visit.reduce((s, d) => s + d.value, 0);

  const throwScoringDart = (dart: ThrownDart) => {
    if (visit.length >= 3) return;
    setVisit((prev) => [...prev, dart]);
    setScoringDarts((prev) => [...prev, dart.label]);
  };
  const nextScoringVisit = () => {
    if (visit.length !== 3) return;
    const next = [
      ...scoringVisits,
      visit.reduce((s, d) => s + d.value, 0),
    ];
    setScoringVisits(next);
    setVisit([]);
    if (next.length >= 10) setPhase("result");
  };

  /* ---------------- bull ---------------- */
  const bullTotal = bullDarts.reduce((s, v) => s + v, 0);
  const throwBull = (value: number) => {
    const next = [...bullDarts, value];
    setBullDarts(next);
    if (next.length >= 10) setPhase("result");
  };

  /* ---------------- result + save ---------------- */
  const result = useMemo((): {
    score: number;
    headline: string;
    lines: string[];
    detail: Record<string, unknown>;
  } => {
    if (kind === "checkout") {
      const taken = attempts.filter((a) => a.taken).length;
      return {
        score: taken,
        headline: `${taken} of ${CHECKOUT_CHALLENGE_TARGETS.length} finishes`,
        lines: attempts.map(
          (a) =>
            `${a.target} — ${a.taken ? `taken in ${a.dartsUsed} (${a.route.join(" ")})` : `missed (${a.route.join(" ") || "—"})`}`,
        ),
        detail: { attempts },
      };
    }
    if (kind === "doubles") {
      const total = doubleResults.reduce((s, d) => s + d, 0);
      return {
        score: total,
        headline: `${total} darts around the board`,
        lines: [
          `First-dart hits: ${doubleResults.filter((d) => d === 1).length} of ${DOUBLES_TARGETS.length}`,
          `Hardest: ${DOUBLES_TARGETS[doubleResults.indexOf(Math.max(...doubleResults, 0))] ?? "—"} (${Math.max(...doubleResults, 0)} darts)`,
        ],
        detail: {
          results: doubleResults.map((darts, i) => ({
            target: DOUBLES_TARGETS[i],
            darts,
          })),
        },
      };
    }
    if (kind === "scoring") {
      const total = scoringVisits.reduce((s, v) => s + v, 0);
      return {
        score: total,
        headline: `${total} points`,
        lines: [
          `Average visit ${(total / 10).toFixed(1)} · ton-plus ${scoringVisits.filter((v) => v >= 100).length} · 180s ${scoringVisits.filter((v) => v === 180).length}`,
          `Visits: ${scoringVisits.join(", ")}`,
        ],
        detail: { visits: scoringVisits, darts: scoringDarts },
      };
    }
    return {
      score: bullTotal,
      headline: `${bullTotal} points`,
      lines: [
        `Bulls ${bullDarts.filter((v) => v === 50).length} · outer 25s ${bullDarts.filter((v) => v === 25).length} · misses ${bullDarts.filter((v) => v === 0).length}`,
      ],
      detail: { darts: bullDarts },
    };
  }, [kind, attempts, doubleResults, scoringVisits, scoringDarts, bullDarts, bullTotal]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await saveDartsTest({ kind, detail: result.detail });
      if (saved.ok) {
        setTests((prev) => [
          {
            id: saved.testId,
            player_id: 0,
            kind,
            score: saved.score,
            detail: result.detail,
            taken_at: new Date().toISOString(),
          },
          ...prev,
        ]);
        setPhase("saved");
      } else {
        setSaveError(saved.error);
      }
    } catch {
      setSaveError("The test couldn't be saved — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const quitButton = (
    <button
      type="button"
      onClick={() =>
        confirmQuit ? setPhase("intro") : setConfirmQuit(true)
      }
      className="w-full rounded-xl bg-white py-3 text-sm font-bold text-red-700 ring-1 ring-red-200"
    >
      {confirmQuit ? "Tap again to quit the test" : "Quit test"}
    </button>
  );

  /* ---------------- intro ---------------- */
  if (phase === "intro") {
    return (
      <div className="space-y-5">
        <section className="card box-dark border-gold/60">
          <h2 className="font-display text-2xl font-bold text-white">
            Test Centre
          </h2>
          <p className="mt-1 text-sm leading-6 text-white/85">
            The darts Combine: five tests, one headline score each, history
            and personal bests your coach can see.
          </p>
        </section>

        <section className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
          <div className="card box-dark border-gold/60">
            <h3 className="font-display text-xl font-bold text-white">501 legs</h3>
            <p className="mt-1 text-sm leading-6 text-white/85">
              Practice legs against the board or the bot. Records darts
              used, 3-dart average, first-9 and checkouts.
            </p>
            <Link
              href="/darts/scorer"
              className="mt-3 inline-block rounded-xl bg-gold px-4 py-2 text-sm font-bold text-masters-900"
            >
              Play in the scorer
            </Link>
          </div>
          {DARTS_TESTS.map((t) => {
            const tLatest = tests.find((row) => row.kind === t.kind)?.score;
            const tBest = dartsTestBest(tests, t.kind);
            const selected = kind === t.kind;
            return (
              <div
                key={t.kind}
                id={t.kind}
                className={`card box-dark ${selected ? "border-gold ring-2 ring-gold/70" : "border-gold/60"}`}
              >
                <h3 className="font-display text-xl font-bold text-white">
                  {t.title}
                </h3>
                <p className="mt-1 text-sm leading-6 text-white/85">{t.blurb}</p>
                <p className="mt-3 text-sm font-semibold text-gold-bright">
                  {tLatest == null
                    ? "No score yet"
                    : `Latest: ${tLatest} ${t.scoreLabel} · Best: ${tBest} ${t.scoreLabel}`}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => start(t.kind)}
                    className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-masters-900"
                  >
                    Play test
                  </button>
                  <button
                    type="button"
                    onClick={() => setKind(t.kind)}
                    className="rounded-xl bg-white/10 px-4 py-2 text-sm font-bold text-white"
                  >
                    History
                  </button>
                </div>
              </div>
            );
          })}
        </section>

        <section className="card box-dark border-gold/60">
          <h3 className="font-display text-xl font-bold text-white">
            {test.title} history
          </h3>
          <p className="mt-1 text-sm leading-6 text-white/85">{HOW[kind]}</p>
          {history.length === 0 ? (
            <p className="mt-3 text-sm font-semibold text-gold-bright">
              No scores yet — your first {test.title.toLowerCase()} lands here.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-white/10">
              {history.slice(0, 10).map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between py-2 text-sm text-white/85"
                >
                  <span>{formatDate(row.taken_at)}</span>
                  <span className="font-display text-lg font-bold text-gold-bright">
                    {row.score} {test.scoreLabel}
                    {best != null && row.score === best ? " · PB" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  /* ---------------- result / saved ---------------- */
  if (phase === "result" || phase === "saved") {
    const isBest =
      best == null ||
      (dartsTestLowerIsBetter(kind)
        ? result.score < best
        : result.score > best);
    return (
      <div className="space-y-4">
        <section className="card box-dark border-gold/60 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
            {test.title} {phase === "saved" ? "· saved" : "· result"}
          </p>
          <h2 className="mt-1 font-display text-4xl font-bold text-white">
            {result.headline}
          </h2>
          {isBest && history.length > 0 && (
            <p className="mt-1 text-sm font-bold text-gold-bright">
              New personal best
            </p>
          )}
          <div className="mt-4 space-y-1 text-left text-sm leading-6 text-white/85">
            {result.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </section>
        {phase === "result" ? (
          <>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="w-full rounded-xl bg-gold py-4 text-base font-bold uppercase tracking-widest text-masters-900 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save to Test Centre"}
            </button>
            <button
              type="button"
              onClick={() => setPhase("intro")}
              className="w-full rounded-xl bg-white py-3 text-sm font-bold text-masters-800 ring-1 ring-slate-200"
            >
              Discard result
            </button>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <Link
              href="/darts"
              className="rounded-xl bg-masters-800 py-3 text-center text-sm font-bold text-white"
            >
              Dashboard
            </Link>
            <button
              type="button"
              onClick={() => setPhase("intro")}
              className="rounded-xl bg-masters-800 py-3 text-sm font-bold text-white"
            >
              All tests
            </button>
            <button
              type="button"
              onClick={() => start(kind)}
              className="rounded-xl bg-gold py-3 text-sm font-bold text-masters-900"
            >
              Play again
            </button>
          </div>
        )}
        {saveError && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 ring-1 ring-red-200">
            {saveError}
          </p>
        )}
      </div>
    );
  }

  /* ---------------- playing ---------------- */
  return (
    <div className="space-y-3">
      <section className="overflow-hidden rounded-2xl border border-gold/60">
        <div className="bg-masters-700 px-4 py-4 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-white/75">
            {test.title}
            {kind === "checkout" &&
              ` · finish ${attempts.length + 1} of ${CHECKOUT_CHALLENGE_TARGETS.length} · taken ${attempts.filter((a) => a.taken).length}`}
            {kind === "doubles" &&
              ` · ${doubleResults.length} of ${DOUBLES_TARGETS.length} hit · ${doublesTotal} darts`}
            {kind === "scoring" &&
              ` · visit ${scoringVisits.length + 1} of 10 · ${scoringTotal} points`}
            {kind === "bull" &&
              ` · dart ${bullDarts.length + 1} of 10 · ${bullTotal} points`}
          </p>
          <p className="font-display text-6xl font-bold leading-tight text-white">
            {kind === "checkout" && (checkoutTarget ?? "—")}
            {kind === "doubles" && (doubleTarget ?? "—")}
            {kind === "scoring" && scoringTotal}
            {kind === "bull" && bullTotal}
          </p>
        </div>
        <p className="bg-masters-800 px-4 py-2 text-center text-sm font-semibold text-white">
          {kind === "checkout" &&
            (visitBust
              ? `BUST — ${checkoutTarget} is gone`
              : visitTaken
                ? `Taken out — ${checkoutTarget} in ${visit.length}!`
                : visit.length >= 3
                  ? `${checkoutTarget} missed`
                  : (() => {
                      const route = checkoutRoute(checkoutRemaining);
                      return route && route.length <= 3 - visit.length
                        ? `On ${checkoutRemaining} — finish: ${route.join(" ")}`
                        : `${checkoutRemaining} remaining`;
                    })())}
          {kind === "doubles" &&
            (dartsAtDouble === 0
              ? `Throw at ${doubleTarget}`
              : `${dartsAtDouble} dart${dartsAtDouble === 1 ? "" : "s"} at ${doubleTarget} so far`)}
          {kind === "scoring" &&
            (visit.length >= 3
              ? `Visit scores ${visit.reduce((s, d) => s + d.value, 0)}`
              : "Treble 20 — tap every dart")}
          {kind === "bull" && "At the bull — 50, 25 or miss"}
        </p>
      </section>

      {kind === "checkout" && (
        <>
          <VisitChips darts={visit} bust={visitBust} />
          <DartGrid
            onDart={throwCheckoutDart}
            onUndo={() => {
              setVisit((prev) => prev.slice(0, -1));
              setVisitBust(false);
              setVisitTaken(false);
            }}
            canUndo={visit.length > 0}
            disabled={checkoutVisitDone}
          />
          <button
            type="button"
            onClick={nextCheckout}
            disabled={!checkoutVisitDone}
            className="w-full rounded-xl bg-masters-700 py-4 text-base font-bold uppercase tracking-widest text-white disabled:opacity-50"
          >
            {attempts.length + 1 >= CHECKOUT_CHALLENGE_TARGETS.length
              ? "Finish test"
              : "Next finish"}
          </button>
        </>
      )}

      {kind === "doubles" && (
        <>
          <div className="flex flex-wrap justify-center gap-1">
            {DOUBLES_TARGETS.map((target, i) => (
              <span
                key={target}
                className={`rounded-md px-2 py-1 text-xs font-bold ${
                  i < doubleResults.length
                    ? "bg-gold text-masters-900"
                    : i === doubleResults.length
                      ? "bg-masters-700 text-white ring-2 ring-gold"
                      : "bg-masters-900/10 text-slate-500"
                }`}
              >
                {target}
                {i < doubleResults.length ? ` · ${doubleResults[i]}` : ""}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={doublesMiss}
              className="rounded-2xl bg-white py-8 font-display text-2xl font-bold text-masters-900 ring-1 ring-slate-200"
            >
              Miss
            </button>
            <button
              type="button"
              onClick={doublesHit}
              className="rounded-2xl bg-gold py-8 font-display text-2xl font-bold text-masters-900"
            >
              Hit {doubleTarget}
            </button>
          </div>
          <button
            type="button"
            onClick={doublesUndo}
            disabled={dartsAtDouble === 0 && doubleResults.length === 0}
            className="w-full rounded-xl bg-[#f5f0e6] py-3 text-base font-bold text-masters-900 disabled:opacity-50"
          >
            ↩ Undo dart
          </button>
        </>
      )}

      {kind === "scoring" && (
        <>
          <VisitChips darts={visit} />
          {scoringVisits.length > 0 && (
            <p className="text-center text-sm font-semibold text-masters-800">
              Visits: {scoringVisits.join(", ")}
            </p>
          )}
          <DartGrid
            onDart={throwScoringDart}
            onUndo={() => {
              setVisit((prev) => prev.slice(0, -1));
              setScoringDarts((prev) => prev.slice(0, -1));
            }}
            canUndo={visit.length > 0}
            disabled={visit.length >= 3}
          />
          <button
            type="button"
            onClick={nextScoringVisit}
            disabled={visit.length !== 3}
            className="w-full rounded-xl bg-masters-700 py-4 text-base font-bold uppercase tracking-widest text-white disabled:opacity-50"
          >
            {scoringVisits.length + 1 >= 10 ? "Finish test" : "Next visit"}
          </button>
        </>
      )}

      {kind === "bull" && (
        <>
          <div className="flex items-center justify-center gap-2">
            {Array.from({ length: 10 }, (_, i) => (
              <span
                key={i}
                className={`min-w-10 rounded-lg px-2 py-2 text-center font-display text-base font-bold ${
                  bullDarts[i] != null
                    ? bullDarts[i] === 50
                      ? "bg-gold text-masters-900"
                      : bullDarts[i] === 25
                        ? "bg-gold-soft text-masters-900"
                        : "bg-white text-slate-400"
                    : "bg-masters-900/10 text-slate-400"
                }`}
              >
                {bullDarts[i] != null
                  ? bullDarts[i] === 0
                    ? "—"
                    : bullDarts[i]
                  : "·"}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => throwBull(0)}
              className="rounded-2xl bg-white py-8 font-display text-2xl font-bold text-masters-900 ring-1 ring-slate-200"
            >
              Miss
            </button>
            <button
              type="button"
              onClick={() => throwBull(25)}
              className="rounded-2xl bg-gold-soft py-8 font-display text-2xl font-bold text-masters-900"
            >
              25
            </button>
            <button
              type="button"
              onClick={() => throwBull(50)}
              className="rounded-2xl bg-gold py-8 font-display text-2xl font-bold text-masters-900"
            >
              Bull 50
            </button>
          </div>
          <button
            type="button"
            onClick={() => setBullDarts((prev) => prev.slice(0, -1))}
            disabled={bullDarts.length === 0}
            className="w-full rounded-xl bg-[#f5f0e6] py-3 text-base font-bold text-masters-900 disabled:opacity-50"
          >
            ↩ Undo dart
          </button>
        </>
      )}

      {quitButton}
    </div>
  );
}
