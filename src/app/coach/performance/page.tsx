import { redirect } from "next/navigation";

/** The old Performance route — Testing & Performance now lives on
 *  the Test Area page. Redirect there, keeping the query string
 *  (?pupil= etc.) so old links land on the same pupil's merged
 *  page. */
export default function CoachPerformanceRedirect({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (value === undefined) continue;
    if (Array.isArray(value)) value.forEach((v) => qs.append(key, v));
    else qs.set(key, value);
  }
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  redirect(`/coach/test-area${suffix}`);
}
