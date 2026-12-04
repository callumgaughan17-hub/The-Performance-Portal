export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getSessionProfile } from "@/lib/stage2";

/** The coach drill library now lives on the merged Practice &
    drills hub (/coach/practice) — this route only redirects
    there, keeping every query param (notably ?pupil=) so old
    links, dashboard tiles and notifications keep working. */
function withQuery(
  base: string,
  searchParams: { [key: string]: string | string[] | undefined },
) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) value.forEach((v) => qs.append(key, v));
    else qs.append(key, value);
  }
  const q = qs.toString();
  return q ? `${base}?${q}` : base;
}

export default async function CoachDrillsRedirect({
  searchParams,
}: {
  searchParams: { [key: string]: string | string[] | undefined };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  redirect(
    withQuery(
      session.profile.role === "coach" ? "/coach/practice" : "/pupil/practice",
      searchParams,
    ),
  );
}
