import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "../data";
import TestCentreClient from "./test-centre-client";

/**
 * Darts Test Centre — Stage 4. Founder gate + the player's test
 * history into the playable client (checkout, doubles, scoring,
 * bull; 501 legs link to the scorer).
 */
export default async function DartsTestCentrePage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { tests } = await getDartsHomeData(player);
  return <TestCentreClient initialTests={tests} />;
}
