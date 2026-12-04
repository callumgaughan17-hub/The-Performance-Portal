import { redirect } from "next/navigation";

/** The Most Improved leaderboard now lives on the Rewards page
 * (/pupil/rewards, board section first) — this route redirects
 * there, keeping the board's ?source= and ?month= picks and
 * deep-linking to the board section. */
export default function PupilLeaderboardRedirect({
  searchParams,
}: {
  searchParams?: { month?: string; source?: string };
}) {
  const params = new URLSearchParams();
  if (searchParams?.source) params.set("source", searchParams.source);
  if (searchParams?.month) params.set("month", searchParams.month);
  const qs = params.toString();
  redirect(`/pupil/rewards${qs ? `?${qs}` : ""}#board`);
}
