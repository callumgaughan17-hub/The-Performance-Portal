import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "../data";
import DrillsClient from "./drills-client";

/**
 * Darts drills — Stage 4. Founder gate + assigned drills and
 * completions into the client; the starter library lives in code
 * (DARTS_DRILL_LIBRARY) and ticks write real assignment rows.
 */
export default async function DartsDrillsPage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { drills, assignments } = await getDartsHomeData(player);
  return (
    <DrillsClient
      drills={drills}
      assignments={assignments}
      ownProfileId={session.userId}
    />
  );
}
