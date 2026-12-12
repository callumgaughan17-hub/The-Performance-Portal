import { getOrCreateDartsPlayer, requireDartsFounder } from "../data";
import ScorerClient from "./scorer-client";

/**
 * Built-in 501 scorer (Stage 2, 12 Dec 2026) — mate, DartBot and
 * solo modes, tap-each-dart entry, legs saved into stats.
 * Founder-only like the whole darts module.
 */
export default async function DartsScorerPage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const yourName =
    player?.display_name?.trim().split(/\s+/)[0] ||
    session.profile.full_name?.trim().split(/\s+/)[0] ||
    "You";
  return <ScorerClient yourName={yourName} />;
}
