"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  markCommissionPaid,
  markCommissionUnpaid,
  type CommissionHistoryResult,
} from "@/app/actions-commission-history";

/**
 * Commission history actions (client): one row's Mark as paid /
 * Mark as unpaid controls on the owner page. Same pattern as the
 * coach billing buttons (src/app/coach/billing-actions.tsx):
 * the action returns a result object, shown inline, and the page
 * refreshes on success. Marking paid records that the founders
 * paid the coach — it moves no money. The payment reference is
 * optional (e.g. the bank transfer reference, for the books).
 */
export function CommissionPaymentActions({
  month,
  coachId,
  status,
}: {
  month: string;
  coachId: string;
  status: "owed" | "paid";
}) {
  const router = useRouter();
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CommissionHistoryResult | null>(null);

  async function onPaid() {
    setBusy(true);
    setResult(null);
    try {
      const res = await markCommissionPaid(month, coachId, reference || undefined);
      setResult(res);
      if (res.ok) router.refresh();
    } catch (e) {
      setResult({ ok: false, error: e instanceof Error ? e.message : "Could not mark that month as paid." });
    } finally {
      setBusy(false);
    }
  }

  async function onUnpaid() {
    setBusy(true);
    setResult(null);
    try {
      const res = await markCommissionUnpaid(month, coachId);
      setResult(res);
      if (res.ok) router.refresh();
    } catch (e) {
      setResult({ ok: false, error: e instanceof Error ? e.message : "Could not mark that month as unpaid." });
    } finally {
      setBusy(false);
    }
  }

  if (status === "paid") {
    return (
      <div className="space-y-1">
        <button
          type="button"
          onClick={onUnpaid}
          disabled={busy}
          className="rounded-full border border-[var(--line)] px-3 py-1 text-xs font-semibold text-slate-600 disabled:opacity-50"
        >
          {busy ? "Working…" : "Mark as unpaid"}
        </button>
        {result && !result.ok ? (
          <p className="text-xs text-red-700">{result.error}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder="Payment ref (optional)"
          aria-label="Payment reference (optional)"
          className="w-40 rounded-lg border border-[var(--line)] bg-white px-2 py-1 text-xs"
        />
        <button
          type="button"
          onClick={onPaid}
          disabled={busy}
          className="shrink-0 rounded-full bg-gold px-3 py-1 text-xs font-semibold text-masters-800 disabled:opacity-50"
        >
          {busy ? "Working…" : "Mark as paid"}
        </button>
      </div>
      {result && !result.ok ? (
        <p className="text-xs text-red-700">{result.error}</p>
      ) : null}
    </div>
  );
}
