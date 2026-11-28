"use client";

import { useEffect, useRef } from "react";
import { markThreadRead } from "@/app/actions-stage4";

/**
 * Marks a chat thread read when it is opened, so the unread badge
 * clears as soon as the messages have been seen. Runs once per
 * thread view (pupilId in the key). Silent — a failure just leaves
 * the badge, it never breaks the page.
 */
export default function MarkThreadRead({ pupilId }: { pupilId: string }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    markThreadRead(pupilId).catch(() => undefined);
  }, [pupilId]);
  return null;
}
