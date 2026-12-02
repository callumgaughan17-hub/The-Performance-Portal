/**
 * Synced voice-over on swing videos — shared, client-safe types +
 * parsing, mirroring src/lib/annotation.ts.
 *
 * A voice-over is a coach's spoken commentary recorded while the
 * swing video plays, stored as an audio file in the private
 * "swing-videos" bucket plus a JSON blob on the swing row
 * (swings.voiceover_json) that maps audio time to video time:
 *
 *   {
 *     "audioPath": "voiceovers/123/1733....webm",
 *     "mime": "audio/webm",
 *     "duration": 30.4,          // audio length in seconds
 *     "rate": 1,                 // video playback speed while recording
 *     "segments": [              // audio-time -> video-time map
 *       { "a0": 0, "a1": 14, "v0": 0, "v1": 14 },   // video playing
 *       { "a0": 14, "a1": 30, "v0": 14, "v1": 14 }  // video held
 *     ]
 *   }
 *
 * The audio is usually LONGER than the video: the coach keeps
 * talking after the swing ends (the video holds its last frame) or
 * pauses the video to talk over a frozen frame (a "hold" segment,
 * v0 == v1). The map is built from video play/pause/seek/ended
 * events while recording, so playback just looks the video time up
 * from the audio time — no re-encoding, the video file is never
 * touched. Only the storage PATH is stored, never a signed URL
 * (signed URLs expire after an hour); the page generates a fresh
 * one at render time, exactly like the video.
 */

/** One stretch of the recording: audio runs a0 -> a1 while the
 * video runs v0 -> v1. A hold (paused video, or video ended) has
 * v0 == v1 — the frame stays put while the coach keeps talking. */
export type VoiceoverSegment = {
  a0: number;
  a1: number;
  v0: number;
  v1: number;
};

export type VoiceoverData = {
  /** Storage path in the "swing-videos" bucket, e.g.
   * "voiceovers/123/1733....webm". Never a signed URL. */
  audioPath: string;
  mime: string;
  /** Audio length in seconds (<= 120). */
  duration: number;
  /** Video playback speed while recording: 1, 0.5 or 0.25. */
  rate: number;
  segments: VoiceoverSegment[];
};

/** Caps, mirroring ANNOTATION_LIMITS in annotation.ts. */
export const VOICEOVER_LIMITS = {
  /** Max recording length: 2 minutes, auto-stop. */
  maxSeconds: 120,
  /** Max audio file: 10 MB server-side (a 2-minute Opus take is
   * well under 1 MB, so this is headroom, not a target). */
  maxBytes: 10 * 1024 * 1024,
  maxSegments: 200,
  /** Video times are swing-video times (swings are capped at 30 s);
   * 120 s is generous headroom for the seek-workaround era. */
  maxVideoTime: 120,
} as const;

/** The playback speeds the player offers (see SwingPlayer). */
export const VOICEOVER_RATES = [1, 0.5, 0.25] as const;

/** File extension for a recorded mime type (iOS Safari records
 * audio/mp4, most other browsers audio/webm). */
export function voiceoverExt(mime: string): string {
  if (mime.startsWith("audio/webm")) return "webm";
  if (mime.startsWith("audio/mp4")) return "m4a";
  if (mime.startsWith("audio/ogg")) return "ogg";
  if (mime.startsWith("audio/wav")) return "wav";
  return "audio";
}

/** Best audio mime this browser's MediaRecorder supports, or ""
 * for the browser default. iOS Safari gives audio/mp4; Chrome and
 * Firefox give audio/webm with Opus. Client-only: call it from a
 * component, never at module scope on the server. */
export function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const m of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* ignore — try the next one */
    }
  }
  return "";
}

/** "0:07" / "1:32" for timers and labels. */
export function formatVoiceoverTime(s: number): string {
  const total = Math.max(0, Math.floor(s));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** True when the video does not move during this segment. */
export function isHoldSegment(s: VoiceoverSegment): boolean {
  return Math.abs(s.v1 - s.v0) < 0.01;
}

/**
 * Video time (seconds) for a given audio time. Linear inside a
 * playing segment, constant inside a hold, clamped past the end.
 * Examples (14 s video, 30 s voice-over):
 *   segments [{0,14,0,14},{14,30,14,14}]
 *   audio 7 -> video 7, audio 20 -> video 14, audio 30 -> video 14.
 */
export function videoTimeAt(segments: VoiceoverSegment[], t: number): number {
  if (!segments.length) return 0;
  const last = segments[segments.length - 1];
  const tt = Math.min(Math.max(t, 0), last.a1);
  for (const s of segments) {
    if (tt <= s.a1 || s === last) {
      if (tt < s.a0) return s.v0;
      const span = s.a1 - s.a0;
      if (span <= 0) return s.v1;
      return s.v0 + ((tt - s.a0) / span) * (s.v1 - s.v0);
    }
  }
  return last.v1;
}

/** The segment an audio time falls in (for hold detection during
 * playback), or null when there are no segments. */
export function segmentAt(
  segments: VoiceoverSegment[],
  t: number,
): VoiceoverSegment | null {
  if (!segments.length) return null;
  const last = segments[segments.length - 1];
  const tt = Math.min(Math.max(t, 0), last.a1);
  for (const s of segments) {
    if (tt <= s.a1 || s === last) return s;
  }
  return last;
}

function parseSegment(raw: unknown): VoiceoverSegment | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (
    !isFiniteNumber(s.a0) ||
    !isFiniteNumber(s.a1) ||
    !isFiniteNumber(s.v0) ||
    !isFiniteNumber(s.v1)
  ) {
    return null;
  }
  return { a0: s.a0, a1: s.a1, v0: s.v0, v1: s.v1 };
}

/** Parse voice-over JSON defensively — anything unrecognised
 * becomes null (no voice-over), never a crash. "{}" reads as null. */
export function parseVoiceover(json: string | null | undefined): VoiceoverData | null {
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.audioPath !== "string" || !obj.audioPath) return null;
    if (typeof obj.mime !== "string" || !obj.mime.startsWith("audio/")) return null;
    if (!isFiniteNumber(obj.duration) || obj.duration <= 0) return null;
    if (!isFiniteNumber(obj.rate) || obj.rate <= 0) return null;
    if (!Array.isArray(obj.segments) || !obj.segments.length) return null;
    const segments = obj.segments
      .map(parseSegment)
      .filter((s): s is VoiceoverSegment => s !== null);
    if (segments.length !== obj.segments.length) return null;
    return {
      audioPath: obj.audioPath,
      mime: obj.mime,
      duration: obj.duration,
      rate: obj.rate,
      segments,
    };
  } catch {
    return null;
  }
}

/** Validate a client-submitted voice-over before saving.
 * Returns the cleaned data, or an error message. */
export function validateVoiceover(
  raw: unknown,
): { ok: true; data: VoiceoverData } | { ok: false; error: string } {
  const bad = "That voice-over did not come through properly. Record it again.";
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: bad };
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.audioPath !== "string" ||
    !/^voiceovers\/[A-Za-z0-9._\/-]+$/.test(obj.audioPath) ||
    obj.audioPath.includes("..")
  ) {
    return { ok: false, error: bad };
  }
  if (typeof obj.mime !== "string" || !obj.mime.startsWith("audio/")) {
    return { ok: false, error: bad };
  }
  if (
    !isFiniteNumber(obj.duration) ||
    obj.duration <= 0 ||
    obj.duration > VOICEOVER_LIMITS.maxSeconds
  ) {
    return {
      ok: false,
      error: `That voice-over is over the 2-minute limit. Record a shorter one.`,
    };
  }
  if (
    !isFiniteNumber(obj.rate) ||
    !(VOICEOVER_RATES as readonly number[]).includes(obj.rate)
  ) {
    return { ok: false, error: bad };
  }
  if (!Array.isArray(obj.segments) || !obj.segments.length) {
    return { ok: false, error: bad };
  }
  if (obj.segments.length > VOICEOVER_LIMITS.maxSegments) {
    return { ok: false, error: bad };
  }
  const segments: VoiceoverSegment[] = [];
  for (const rawSeg of obj.segments) {
    const s = parseSegment(rawSeg);
    if (!s) return { ok: false, error: bad };
    // Audio times run forward; video times never run backwards and
    // never past the cap. A hold has v1 == v0; a playing stretch
    // cannot gain more video time than the audio span at the
    // recorded rate (plus a second of seek slack).
    if (
      s.a0 < 0 ||
      s.a1 <= s.a0 ||
      s.v0 < 0 ||
      s.v1 < s.v0 ||
      s.v1 > VOICEOVER_LIMITS.maxVideoTime
    ) {
      return { ok: false, error: bad };
    }
    if (!isHoldSegment(s) && s.v1 - s.v0 > (s.a1 - s.a0) * obj.rate + 1) {
      return { ok: false, error: bad };
    }
    segments.push(s);
  }
  // The map must be contiguous from 0 to (about) the audio length.
  if (Math.abs(segments[0].a0) > 0.05) return { ok: false, error: bad };
  for (let i = 1; i < segments.length; i++) {
    if (Math.abs(segments[i].a0 - segments[i - 1].a1) > 0.05) {
      return { ok: false, error: bad };
    }
  }
  const last = segments[segments.length - 1];
  if (Math.abs(last.a1 - obj.duration) > 1) return { ok: false, error: bad };
  return {
    ok: true,
    data: {
      audioPath: obj.audioPath,
      mime: obj.mime,
      duration: Math.round(obj.duration * 10) / 10,
      rate: obj.rate,
      segments: segments.map((s) => ({
        a0: Math.round(s.a0 * 100) / 100,
        a1: Math.round(s.a1 * 100) / 100,
        v0: Math.round(s.v0 * 100) / 100,
        v1: Math.round(s.v1 * 100) / 100,
      })),
    },
  };
}
