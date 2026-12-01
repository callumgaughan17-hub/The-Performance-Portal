/** Root loading screen — shown instantly on every page navigation
  (and the first load) while the next page renders on the server.
  Before this, tapping a tile or a link left a dead-looking screen
  for a second with no sign anything was happening. The header and
  bottom nav stay put; only the page area shows the spinner. */
export default function Loading() {
  return (
    <div
      className="flex min-h-[60vh] flex-col items-center justify-center gap-4 py-16"
      aria-live="polite"
    >
      <div
        className="h-12 w-12 animate-spin rounded-full border-4 border-masters-200 border-t-gold-bright"
        aria-hidden="true"
      />
      <p className="font-display text-xl text-masters-800">
        The Performance Portal
      </p>
      <p className="text-sm text-slate-500">Loading…</p>
    </div>
  );
}
