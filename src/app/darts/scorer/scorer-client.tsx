"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BOT_LEVELS,
  BULL_25,
  BULL_50,
  MISS,
  botDart,
  checkoutRoute,
  doubleDart,
  isBust,
  singleDart,
  trebleDart,
  type BotLevel,
  type ScorerMode,
  type ThrownDart,
} from "@/lib/darts-scorer";
import { saveScorerMatch, type SaveScorerLeg } from "./actions";

/**
 * Built-in 501 scorer — Stage 2 (12 Dec 2026). Tap each dart on
 * the singles/doubles/trebles grid like Dartsmind; bust and
 * double-out enforced, checkout suggestions on a finish, legs
 * alternate who throws first, and the signed-in player's legs
 * save into darts_matches/darts_legs (source 'scorer').
 *
 * Modes: mate (pass-and-play), bot (DartBot at a set average,
 * throws automatically), solo (legs against the board).
 */

type PlayerLeg = {
  remaining: number;
  dartsThrown: number;
  scored: number;
  visits: number[];
  darts: ThrownDart[];
  checkoutScore: number | null;
  checkoutDart: string | null;
};

type CompletedLeg = {
  legNumber: number;
  winner: 0 | 1;
  players: [PlayerLeg, PlayerLeg];
};

type Config = {
  mode: ScorerMode;
  opponentName: string;
  botLevel: BotLevel;
  bestOf: 3 | 5 | 7;
  firstThrow: 0 | 1;
};

type Phase = "setup" | "playing" | "legOver" | "matchOver" | "summary";

const freshLeg = (): PlayerLeg => ({
  remaining: 501,
  dartsThrown: 0,
  scored: 0,
  visits: [],
  darts: [],
  checkoutScore: null,
  checkoutDart: null,
});

const cloneLeg = (leg: PlayerLeg): PlayerLeg => ({
  ...leg,
  visits: [...leg.visits],
  darts: [...leg.darts],
});

export default function ScorerClient({ yourName }: { yourName: string }) {
  const [phase, setPhase] = useState<Phase>("setup");
  const [config, setConfig] = useState<Config>({
    mode: "bot",
    opponentName: "",
    botLevel: 65,
    bestOf: 5,
    firstThrow: 0,
  });
  const [legsWon, setLegsWon] = useState<[number, number]>([0, 0]);
  const [legNumber, setLegNumber] = useState(1);
  const [throwFirst, setThrowFirst] = useState<0 | 1>(0);
  const [current, setCurrent] = useState<0 | 1>(0);
  const [leg, setLeg] = useState<[PlayerLeg, PlayerLeg]>([freshLeg(), freshLeg()]);
  const [visit, setVisit] = useState<ThrownDart[]>([]);
  const [visitBust, setVisitBust] = useState(false);
  const [visitCheckout, setVisitCheckout] = useState(false);
  const [completed, setCompleted] = useState<CompletedLeg[]>([]);
  const [history, setHistory] = useState<
    { leg: [PlayerLeg, PlayerLeg]; visit: ThrownDart[] }[]
  >([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedPartial, setSavedPartial] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const solo = config.mode === "solo";
  const names: [string, string] = [
    yourName || "You",
    config.mode === "mate"
      ? config.opponentName.trim() || "Mate"
      : config.mode === "bot"
        ? `DartBot ${config.botLevel}`
        : "The board",
  ];
  const legsTarget = (config.bestOf + 1) / 2;
  const visitDone = visitCheckout || visitBust || visit.length >= 3;
  const visitTotal = visitBust
    ? 0
    : visit.reduce((sum, dart) => sum + dart.value, 0);
  const botTurn = config.mode === "bot" && current === 1;

  const matchPpr = useCallback(
    (player: 0 | 1): number | null => {
      let scored = 0;
      let darts = 0;
      for (const done of completed) {
        scored += done.players[player].scored;
        darts += done.players[player].dartsThrown;
      }
      if (phase === "playing") {
        scored += leg[player].scored;
        darts += leg[player].dartsThrown;
      }
      return darts === 0 ? null : (scored / darts) * 3;
    },
    [completed, leg, phase],
  );

  const startMatch = () => {
    setLegsWon([0, 0]);
    setLegNumber(1);
    setThrowFirst(solo ? 0 : config.firstThrow);
    setCurrent(solo ? 0 : config.firstThrow);
    setLeg([freshLeg(), freshLeg()]);
    setVisit([]);
    setVisitBust(false);
    setVisitCheckout(false);
    setCompleted([]);
    setHistory([]);
    setSaveError(null);
    setSavedPartial(false);
    setConfirmAbandon(false);
    setPhase("playing");
  };

  const throwDart = useCallback(
    (dart: ThrownDart) => {
      if (phase !== "playing" || visitDone) return;
      setHistory((prev) => [
        ...prev.slice(-60),
        { leg: [cloneLeg(leg[0]), cloneLeg(leg[1])], visit: [...visit] },
      ]);
      const me = cloneLeg(leg[current]);
      const visitStartRemaining =
        me.remaining + visit.reduce((sum, d) => sum + d.value, 0);
      me.dartsThrown += 1;
      me.darts.push(dart);
      if (isBust(me.remaining, dart)) {
        // Bust: the whole visit scores nothing, remaining reverts.
        me.scored -= visit.reduce((sum, d) => sum + d.value, 0);
        me.remaining = visitStartRemaining;
        setVisitBust(true);
      } else {
        me.remaining -= dart.value;
        me.scored += dart.value;
        if (me.remaining === 0) {
          me.checkoutScore = visitStartRemaining;
          me.checkoutDart = dart.label;
          setVisitCheckout(true);
        }
      }
      const next: [PlayerLeg, PlayerLeg] =
        current === 0 ? [me, leg[1]] : [leg[0], me];
      setLeg(next);
      setVisit((prev) => [...prev, dart]);
    },
    [phase, visitDone, leg, current, visit],
  );

  const undo = () => {
    if (phase !== "playing" || botTurn || history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setLeg(last.leg);
    setVisit(last.visit);
    setVisitBust(false);
    setVisitCheckout(false);
  };

  /** Close the visit: record it, then hand over or end the leg. */
  const nextPlayer = useCallback(() => {
    if (phase !== "playing" || !visitDone) return;
    const me = cloneLeg(leg[current]);
    me.visits.push(visitTotal);
    const finalLeg: [PlayerLeg, PlayerLeg] =
      current === 0 ? [me, leg[1]] : [leg[0], me];
    setLeg(finalLeg);
    setVisit([]);
    setVisitBust(false);
    setHistory([]);

    if (visitCheckout) {
      setVisitCheckout(false);
      const winner = current;
      const done: CompletedLeg = {
        legNumber,
        winner,
        players: [cloneLeg(finalLeg[0]), cloneLeg(finalLeg[1])],
      };
      const newCompleted = [...completed, done];
      setCompleted(newCompleted);
      const newLegsWon: [number, number] =
        winner === 0
          ? [legsWon[0] + 1, legsWon[1]]
          : [legsWon[0], legsWon[1] + 1];
      setLegsWon(newLegsWon);
      const matchWon = solo
        ? newCompleted.length >= config.bestOf
        : newLegsWon[winner] >= legsTarget;
      setPhase(matchWon ? "matchOver" : "legOver");
      return;
    }
    if (!solo) setCurrent(current === 0 ? 1 : 0);
  }, [
    phase, visitDone, leg, current, visitTotal, visitCheckout,
    legNumber, completed, legsWon, solo, config.bestOf, legsTarget,
  ]);

  const nextLeg = () => {
    const first: 0 | 1 = solo ? 0 : throwFirst === 0 ? 1 : 0;
    setLegNumber((n) => n + 1);
    setThrowFirst(first);
    setCurrent(first);
    setLeg([freshLeg(), freshLeg()]);
    setVisit([]);
    setVisitBust(false);
    setVisitCheckout(false);
    setHistory([]);
    setPhase("playing");
  };

  // DartBot throws itself, a dart at a time, then hands back.
  useEffect(() => {
    if (phase !== "playing" || !botTurn) return;
    const timer = setTimeout(
      () => {
        if (visitDone) nextPlayer();
        else throwDart(botDart(config.botLevel, leg[1].remaining, 3 - visit.length));
      },
      visitDone ? 1100 : 800,
    );
    timers.current.push(timer);
    return () => clearTimeout(timer);
  }, [phase, botTurn, visitDone, visit.length, leg, config.botLevel, nextPlayer, throwDart]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const ownLegsForSave = (includePartial: boolean): SaveScorerLeg[] => {
    const legs: SaveScorerLeg[] = completed.map((done) => {
      const mine = done.players[0];
      return {
        legNumber: done.legNumber,
        dartsThrown: mine.dartsThrown,
        scored: mine.scored,
        checkoutScore: mine.checkoutScore,
        checkoutDart: mine.checkoutDart,
        won: done.winner === 0,
        first9Scored:
          mine.dartsThrown >= 9
            ? mine.visits.slice(0, 3).reduce((a, b) => a + b, 0)
            : null,
        visits: mine.visits,
        darts: mine.darts.map(({ label, value }) => ({ label, value })),
      };
    });
    if (includePartial && phase === "playing" && leg[0].dartsThrown > 0) {
      const mine = leg[0];
      const visits =
        visit.length > 0 && current === 0
          ? [...mine.visits, visitTotal]
          : mine.visits;
      legs.push({
        legNumber,
        dartsThrown: mine.dartsThrown,
        scored: mine.scored,
        checkoutScore: null,
        checkoutDart: null,
        won: false,
        first9Scored:
          mine.dartsThrown >= 9
            ? visits.slice(0, 3).reduce((a, b) => a + b, 0)
            : null,
        visits,
        darts: mine.darts.map(({ label, value }) => ({ label, value })),
      });
    }
    return legs;
  };

  const save = async (partial: boolean) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await saveScorerMatch({
        mode: config.mode,
        opponentName: solo ? null : names[1],
        botLevel: config.mode === "bot" ? config.botLevel : null,
        format: `best_of_${config.bestOf}_legs`,
        legsWon: legsWon[0],
        legsLost: solo ? 0 : legsWon[1],
        partial,
        legs: ownLegsForSave(partial),
      });
      if (result.ok) {
        setSavedPartial(partial);
        setPhase("summary");
      } else {
        setSaveError(result.error);
      }
    } catch {
      setSaveError("The match couldn't be saved — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const summary = useMemo(() => {
    const mine = completed.map((done) => done.players[0]);
    const darts = mine.reduce((a, l) => a + l.dartsThrown, 0);
    const scored = mine.reduce((a, l) => a + l.scored, 0);
    const wonLegs = completed.filter((done) => done.winner === 0);
    return {
      average: darts ? (scored / darts) * 3 : null,
      bestLeg: wonLegs.length
        ? Math.min(...wonLegs.map((done) => done.players[0].dartsThrown))
        : null,
      oneEighties: mine.reduce(
        (a, l) => a + l.visits.filter((v) => v === 180).length,
        0,
      ),
      highestCheckout: mine.reduce(
        (a, l) => Math.max(a, l.checkoutScore ?? 0),
        0,
      ),
    };
  }, [completed]);

  /* ---------------- setup ---------------- */
  if (phase === "setup") {
    const modes: { mode: ScorerMode; title: string; blurb: string }[] = [
      { mode: "mate", title: "Play a mate", blurb: "Two players, one phone, pass and play." },
      { mode: "bot", title: "Play the bot", blurb: "DartBot at the average you set." },
      { mode: "solo", title: "Solo practice", blurb: "Legs against the board." },
    ];
    return (
      <div className="space-y-4">
        <section className="card box-dark border-gold/60">
          <h2 className="font-display text-xl font-bold text-white">501 scorer</h2>
          <p className="mt-1 text-sm leading-6 text-white/85">
            Straight in, double out. Tap each dart as it&apos;s thrown —
            every leg saves into your stats.
          </p>
        </section>

        <div className="grid gap-3 md:grid-cols-3">
          {modes.map((m) => (
            <button
              key={m.mode}
              type="button"
              onClick={() => setConfig((c) => ({ ...c, mode: m.mode }))}
              aria-pressed={config.mode === m.mode}
              className={`card box-dark text-left ${
                config.mode === m.mode
                  ? "border-gold ring-2 ring-gold/70"
                  : "border-gold/40"
              }`}
            >
              <span className="font-display text-lg font-bold text-white">{m.title}</span>
              <span className="mt-1 block text-sm leading-6 text-white/85">{m.blurb}</span>
            </button>
          ))}
        </div>

        <section className="card box-dark space-y-4 border-gold/60">
          {config.mode === "mate" && (
            <label className="block">
              <span className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                Opponent name
              </span>
              <input
                value={config.opponentName}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, opponentName: e.target.value }))
                }
                placeholder="Mate"
                maxLength={60}
                className="input mt-1 w-full"
              />
            </label>
          )}

          {config.mode === "bot" && (
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                DartBot average
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {BOT_LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, botLevel: level }))}
                    aria-pressed={config.botLevel === level}
                    className={`rounded-full px-4 py-2 text-sm font-bold ${
                      config.botLevel === level
                        ? "bg-gold text-masters-900"
                        : "bg-white/10 text-white"
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
              {solo ? "Legs to play" : "Format"}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {([3, 5, 7] as const).map((bestOf) => (
                <button
                  key={bestOf}
                  type="button"
                  onClick={() => setConfig((c) => ({ ...c, bestOf }))}
                  aria-pressed={config.bestOf === bestOf}
                  className={`rounded-full px-4 py-2 text-sm font-bold ${
                    config.bestOf === bestOf
                      ? "bg-gold text-masters-900"
                      : "bg-white/10 text-white"
                  }`}
                >
                  {solo ? `${bestOf} legs` : `Best of ${bestOf}`}
                </button>
              ))}
            </div>
          </div>

          {!solo && (
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                Throws first
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {([0, 1] as const).map((who) => (
                  <button
                    key={who}
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, firstThrow: who }))}
                    aria-pressed={config.firstThrow === who}
                    className={`rounded-full px-4 py-2 text-sm font-bold ${
                      config.firstThrow === who
                        ? "bg-gold text-masters-900"
                        : "bg-white/10 text-white"
                    }`}
                  >
                    {who === 0 ? names[0] : names[1]}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-white/70">
                Legs alternate who throws first after that.
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={startMatch}
            className="w-full rounded-xl bg-gold py-4 text-base font-bold uppercase tracking-widest text-masters-900"
          >
            Start match
          </button>
        </section>
      </div>
    );
  }

  /* ---------------- summary ---------------- */
  if (phase === "summary") {
    return (
      <div className="space-y-4">
        <section className="card box-dark border-gold/60 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
            {savedPartial ? "Saved early" : "Match saved"}
          </p>
          <h2 className="mt-1 font-display text-3xl font-bold text-white">
            {solo
              ? `${completed.length} leg${completed.length === 1 ? "" : "s"} played`
              : `${names[0]} ${legsWon[0]}–${legsWon[1]} ${names[1]}`}
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-3 text-left sm:grid-cols-4">
            {[
              ["Your average", summary.average?.toFixed(1) ?? "—"],
              ["Best leg", summary.bestLeg ? `${summary.bestLeg} darts` : "—"],
              ["180s", String(summary.oneEighties)],
              [
                "Highest checkout",
                summary.highestCheckout ? String(summary.highestCheckout) : "—",
              ],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-black/25 px-3 py-3">
                <p className="text-[11px] font-bold uppercase tracking-widest text-white/70">
                  {label}
                </p>
                <p className="font-display text-2xl font-bold text-gold-bright">{value}</p>
              </div>
            ))}
          </div>
        </section>
        <div className="grid grid-cols-3 gap-3">
          <Link
            href="/darts"
            className="rounded-xl bg-masters-800 py-3 text-center text-sm font-bold text-white"
          >
            Dashboard
          </Link>
          <Link
            href="/darts/stats"
            className="rounded-xl bg-masters-800 py-3 text-center text-sm font-bold text-white"
          >
            Stats
          </Link>
          <button
            type="button"
            onClick={() => setPhase("setup")}
            className="rounded-xl bg-gold py-3 text-sm font-bold text-masters-900"
          >
            Play again
          </button>
        </div>
      </div>
    );
  }

  /* ---------------- playing / leg over / match over ---------------- */
  const remaining = leg[current].remaining;
  const route = checkoutRoute(remaining);
  const dartsLeft = 3 - visit.length;
  const lastLeg = completed[completed.length - 1];
  const canSaveEarly =
    completed.length > 0 || leg[0].dartsThrown > 0;

  const dartButton = (
    dart: ThrownDart,
    label: string,
    className: string,
  ) => (
    <button
      key={label}
      type="button"
      disabled={phase !== "playing" || visitDone || botTurn}
      onClick={() => throwDart(dart)}
      className={`py-3 text-sm font-bold text-masters-900 disabled:opacity-50 ${className}`}
    >
      {label}
    </button>
  );

  const numbers = Array.from({ length: 20 }, (_, i) => i + 1);

  return (
    <div className="space-y-3">
      {/* Scoreboard */}
      <section className="overflow-hidden rounded-2xl border border-gold/60">
        <div className={`grid ${solo ? "grid-cols-1" : "grid-cols-2"}`}>
          {([0, 1] as const)
            .filter((p) => !solo || p === 0)
            .map((p) => (
              <div
                key={p}
                className={`px-4 py-4 text-center ${
                  p === 0 ? "bg-masters-700" : "bg-masters-900"
                } ${phase === "playing" && current === p ? "ring-4 ring-inset ring-gold" : ""}`}
              >
                <p className="truncate text-xs font-bold uppercase tracking-widest text-white/75">
                  {names[p]} · Legs {legsWon[p]}
                  {throwFirst === p && !solo ? " · throws first" : ""}
                </p>
                <p className="font-display text-6xl font-bold leading-tight text-white">
                  {phase === "playing" ? leg[p].remaining : "—"}
                </p>
                <p className="mt-1 bg-black/30 py-1 text-xs font-semibold text-gold-bright">
                  PPR {matchPpr(p)?.toFixed(1) ?? "—"}
                </p>
              </div>
            ))}
        </div>
        <p className="bg-masters-800 px-4 py-2 text-center text-sm font-semibold text-white">
          {phase === "playing" &&
            (visitBust
              ? `BUST — ${names[current]} stays on ${leg[current].remaining}`
              : visitCheckout
                ? `LEG WON — ${names[current]} takes it out!`
                : route && route.length <= dartsLeft
                  ? `${names[current]} on ${remaining} — finish: ${route.join(" ")}`
                  : remaining <= 170 && !route
                    ? `${names[current]} on ${remaining} — no finish, set up a double`
                    : `Leg ${legNumber} · ${names[current]} to throw · ${remaining} remaining`)}
          {phase === "legOver" &&
            lastLeg &&
            `${names[lastLeg.winner]} wins leg ${lastLeg.legNumber} — ${legsWon[0]}–${legsWon[1]}`}
          {phase === "matchOver" &&
            (solo
              ? `Session done — ${completed.length} legs in the book`
              : `${names[legsWon[0] > legsWon[1] ? 0 : 1]} wins the match ${legsWon[0]}–${legsWon[1]}`)}
        </p>
      </section>

      {phase === "playing" && (
        <>
          {/* Current visit */}
          <div className="flex items-center justify-center gap-2">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`min-w-16 rounded-lg px-3 py-2 text-center font-display text-lg font-bold ${
                  visit[i]
                    ? visitBust
                      ? "bg-red-100 text-red-800"
                      : "bg-white text-masters-900"
                    : "bg-masters-900/10 text-slate-400"
                }`}
              >
                {visit[i]?.label ?? "—"}
              </span>
            ))}
            <span className="text-sm font-bold text-masters-800">
              {visit.length > 0 ? `= ${visitTotal}` : ""}
            </span>
          </div>

          {/* Entry grid */}
          <section className="overflow-hidden rounded-2xl border border-gold/60">
            <div className="grid grid-cols-3 gap-px bg-masters-900/20">
              {dartButton(MISS, "MISS", "bg-white py-4")}
              {dartButton(BULL_25, "BULL 25", "bg-gold-soft py-4")}
              {dartButton(BULL_50, "BULL 50", "bg-gold py-4")}
            </div>
            <div className="grid grid-cols-10 gap-px bg-masters-900/20">
              {numbers.map((n) => dartButton(singleDart(n), String(n), "bg-[#f5f0e6]"))}
            </div>
            <div className="grid grid-cols-10 gap-px bg-masters-900/20">
              {numbers.map((n) => dartButton(doubleDart(n), `D${n}`, "bg-masters-100"))}
            </div>
            <div className="grid grid-cols-10 gap-px bg-masters-900/20">
              {numbers.map((n) => dartButton(trebleDart(n), `T${n}`, "bg-gold-soft"))}
            </div>
            <div className="flex gap-px bg-masters-900/20">
              <button
                type="button"
                onClick={undo}
                disabled={botTurn || history.length === 0}
                aria-label="Undo last dart"
                className="flex-1 bg-[#f5f0e6] py-4 text-xl font-bold text-masters-900 disabled:opacity-50"
              >
                ↩
              </button>
              <button
                type="button"
                onClick={nextPlayer}
                disabled={!visitDone || botTurn}
                className="flex-[2] bg-masters-700 py-4 text-base font-bold uppercase tracking-widest text-white disabled:opacity-50"
              >
                {visitCheckout
                  ? "Leg won — continue"
                  : botTurn
                    ? "DartBot throwing…"
                    : solo
                      ? "Next visit"
                      : "Next player"}
              </button>
            </div>
          </section>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => save(true)}
              disabled={saving || !canSaveEarly}
              className="flex-1 rounded-xl bg-masters-800 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save & exit"}
            </button>
            <button
              type="button"
              onClick={() =>
                confirmAbandon ? setPhase("setup") : setConfirmAbandon(true)
              }
              className="flex-1 rounded-xl bg-white py-3 text-sm font-bold text-red-700 ring-1 ring-red-200"
            >
              {confirmAbandon ? "Tap again to abandon" : "Abandon match"}
            </button>
          </div>
        </>
      )}

      {phase === "legOver" && (
        <button
          type="button"
          onClick={nextLeg}
          className="w-full rounded-xl bg-gold py-4 text-base font-bold uppercase tracking-widest text-masters-900"
        >
          Next leg
        </button>
      )}

      {phase === "matchOver" && (
        <div className="space-y-3">
          <section className="card box-dark border-gold/60">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Your average", summary.average?.toFixed(1) ?? "—"],
                ["Best leg", summary.bestLeg ? `${summary.bestLeg} darts` : "—"],
                ["180s", String(summary.oneEighties)],
                [
                  "Highest checkout",
                  summary.highestCheckout ? String(summary.highestCheckout) : "—",
                ],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-black/25 px-3 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-white/70">
                    {label}
                  </p>
                  <p className="font-display text-2xl font-bold text-gold-bright">{value}</p>
                </div>
              ))}
            </div>
          </section>
          <button
            type="button"
            onClick={() => save(false)}
            disabled={saving}
            className="w-full rounded-xl bg-gold py-4 text-base font-bold uppercase tracking-widest text-masters-900 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save match to stats"}
          </button>
          <button
            type="button"
            onClick={() => setPhase("setup")}
            className="w-full rounded-xl bg-white py-3 text-sm font-bold text-masters-800 ring-1 ring-slate-200"
          >
            Discard and play again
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
