"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { giftPaid, revokeGift, type Stage9Result } from "@/app/actions-stage9";

/**
 * Stage 9 — coach gift buttons on the dashboard pupil list. Gift
 * Paid (free beta access, no Stripe) or take a gift back. The
 * result shows inline; the list refreshes so the tier chip updates.
 */
export function GiftButtons({
  pupilId,
  pupilName,
  gifted,
  isPaid,
}: {
  pupilId: string;
  pupilName: string;
  gifted: boolean;
  isPaid: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Stage9Result | null>(null);

  async function run(action: (fd: FormData) => Promise<Stage9Result>) {
    setBusy(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.set("pupil_id", pupilId);
      const res = await action(fd);
      setResult(res);
      if (res.ok) router.refresh();
    } catch (e) {
      setResult({
        ok: false,
        error: e instanceof Error ? e.message : "That did not save. Try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shrink-0 text-right">
      {gifted ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => run(revokeGift)}
          className="text-xs font-semibold text-slate-500 underline disabled:opacity-50"
        >
          {busy ? "Saving…" : "Take gift back"}
        </button>
      ) : !isPaid ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => run(giftPaid)}
          className="text-xs font-semibold text-masters-700 underline disabled:opacity-50"
        >
          {busy ? "Saving…" : "Gift Paid"}
        </button>
      ) : null}
      {result && !result.ok && result.error ? (
        <p className="mt-1 max-w-48 text-xs text-red-700">{result.error}</p>
      ) : null}
      {result?.ok && result.message ? (
        <p className="mt-1 max-w-48 text-xs font-medium text-emerald-700">
          {result.message}
        </p>
      ) : null}
      <span className="sr-only">{pupilName}</span>
    </div>
  );
}
