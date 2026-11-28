import { PRICING } from "@/lib/pricing";

/** Video limits from pricing — the single source of truth.
 * Client-safe: no Supabase imports, so the upload form can use it. */
export const VIDEO_LIMITS = {
  maxSeconds: PRICING.videoStorage.maxSeconds,
  maxBytes: PRICING.videoStorage.maxBytes,
};

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}
