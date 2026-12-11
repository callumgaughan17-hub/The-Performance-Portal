"use client";

/**
 * Confirmation banner on the home page after account deletion
 * (the delete action redirects to /?account=deleted). Reads the
 * query string on the client so the home page itself stays static
 * — no searchParams prop, no auth work, no dynamic rendering.
 */

import { useEffect, useState } from "react";

export default function AccountDeletedBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("account") === "deleted") setShow(true);
  }, []);

  if (!show) return null;
  return (
    <p
      role="status"
      className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800"
    >
      Your account has been deleted. Thank you for using The
      Performance Portal — you are welcome back any time.
    </p>
  );
}
