"use client";

import { useState } from "react";

/** Copy-to-clipboard button for a referral code. */
export default function ReferralCodeCopy({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copyCode()}
      className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800"
    >
      {copied ? "Copied ✓" : "Copy code"}
    </button>
  );
}
