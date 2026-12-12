import { requireDartsFounder } from "../data";
import ImportClient from "./import-client";

/**
 * Darts imports (Stage 5) — CSV, screenshot (Dartsmind /
 * DartCounter, OCR prefill on-device) and manual entry.
 * Founder-gated like every /darts route.
 */
export default async function DartsImportPage() {
  await requireDartsFounder();
  return <ImportClient />;
}
