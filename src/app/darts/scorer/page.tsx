import { requireDartsFounder } from "../data";

/**
 * Scorer shell (Stage 1). Stage 2 builds the working tap-each-dart
 * 501 scorer here — singles/doubles/trebles grid, miss, bull 25/50,
 * live remaining and PPR, bust and double-out rules, checkout
 * suggestions, undo, next player, legs saved into stats. This shell
 * keeps navigation and the mockup layout in place meanwhile.
 */
export default async function DartsScorerPage() {
  await requireDartsFounder();
  return (
    <div className="space-y-5">
      {/* Scoreboard shell, mockup layout */}
      <section className="overflow-hidden rounded-2xl border border-gold/60">
        <div className="grid grid-cols-2">
          <div className="bg-masters-700 px-4 py-5 text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-white/75">
              You · Legs 0
            </p>
            <p className="font-display text-5xl font-bold text-white">501</p>
            <p className="mt-2 bg-masters-900 py-1 text-xs font-semibold text-gold-bright">
              PPR —
            </p>
          </div>
          <div className="bg-masters-900 px-4 py-5 text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-white/75">
              Opponent · Legs 0
            </p>
            <p className="font-display text-5xl font-bold text-white">501</p>
            <p className="mt-2 bg-black/40 py-1 text-xs font-semibold text-gold-bright">
              PPR —
            </p>
          </div>
        </div>
        <p className="bg-masters-800 px-4 py-2 text-center text-sm font-semibold text-white">
          501 · Straight in, double out
        </p>
      </section>

      <section className="space-y-3 md:grid md:grid-cols-3 md:gap-4 md:space-y-0">
        {[
          {
            title: "Play a mate",
            blurb: "Two players, one phone. Tap each dart as it's thrown and every leg saves to your stats.",
          },
          {
            title: "Play the bot",
            blurb: "Set the bot's average and play legs against it — county standard or pub standard, your call.",
          },
          {
            title: "Solo practice",
            blurb: "Legs against the board for your averages, first-9 and checkout practice.",
          },
        ].map((mode) => (
          <div key={mode.title} className="card box-dark border-gold/60">
            <h2 className="font-display text-xl font-bold text-white">
              {mode.title}
            </h2>
            <p className="mt-1 text-sm leading-6 text-white/85">{mode.blurb}</p>
          </div>
        ))}
      </section>

      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-xl font-bold text-white">
          How scoring works
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Tap each dart on the singles, doubles and trebles grid — miss,
          bull 25 and bull 50 included. Remaining score and live average
          update as you throw, busts and double-out are enforced,
          checkout suggestions appear when you&apos;re on a finish, and
          every leg saves straight into your stats for your coach to see.
        </p>
      </section>
    </div>
  );
}
