/**
 * Video annotation (Stage 5) — shared, client-safe types + parsing.
 *
 * An annotation is overlay data, NOT a re-encoded video: a list of
 * strokes drawn on a paused frame, each stroke a colour + a list of
 * points in normalised 0–1 coordinates (so the drawing lines up at
 * any player size), plus the video timestamp (seconds) the coach was
 * looking at when they drew it. It is stored as JSON in
 * swings.annotation_json (the column already exists from Stage 2).
 *
 * A stroke is either freehand (a polyline of points) or a shape:
 * line, circle, rectangle or arrow. Shape strokes carry exactly
 * two points — start and end (for a circle, opposite corners of
 * its bounding box). The `shape` field is optional and defaults
 * to "free", so every drawing saved before shapes existed still
 * parses and renders exactly as before.
 *
 * Two shapes are accepted when reading:
 *  - the Stage 5 shape: { strokes: Stroke[], time: number | null }
 *  - the prototype's legacy shape: a bare Stroke[] array
 * (the Muse prototype stored the array on its own).
 */

export type StrokeShape = "free" | "line" | "circle" | "rect" | "arrow";

/** The drawing tools, in picker order. */
export const ANNOTATION_SHAPES: Array<{ value: StrokeShape; label: string }> = [
  { value: "free", label: "✎ Freehand" },
  { value: "line", label: "╱ Line" },
  { value: "circle", label: "○ Circle" },
  { value: "rect", label: "▭ Rectangle" },
  { value: "arrow", label: "→ Arrow" },
];

export type Stroke = {
  color: string;
  width: number;
  /** "free" when absent — every pre-shapes drawing has no field. */
  shape?: StrokeShape;
  points: Array<{ x: number; y: number }>;
};

export type AnnotationData = {
  strokes: Stroke[];
  /** Video time (seconds) the drawing was made at, or null. */
  time: number | null;
};

/** The four pen colours, same as the Muse prototype. */
export const ANNOTATION_COLORS: Array<{ value: string; label: string }> = [
  { value: "#f2c94c", label: "Gold" },
  { value: "#ef4444", label: "Red" },
  { value: "#38bdf8", label: "Blue" },
  { value: "#ffffff", label: "White" },
];

/** Sanity caps so a bad payload cannot store a huge drawing. */
export const ANNOTATION_LIMITS = {
  maxStrokes: 50,
  maxPointsPerStroke: 500,
  minWidth: 1,
  maxWidth: 10,
} as const;

const EMPTY: AnnotationData = { strokes: [], time: null };

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

const SHAPES: StrokeShape[] = ["free", "line", "circle", "rect", "arrow"];

function parseStroke(raw: unknown): Stroke | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.color !== "string") return null;
  if (!ANNOTATION_COLORS.some((c) => c.value === s.color)) return null;
  if (!Array.isArray(s.points)) return null;
  // Unknown shape values fall back to freehand — an old or
  // hand-edited payload never breaks the render.
  const shape: StrokeShape =
    typeof s.shape === "string" && (SHAPES as string[]).includes(s.shape)
      ? (s.shape as StrokeShape)
      : "free";
  const width = isFiniteNumber(s.width)
    ? Math.min(
        ANNOTATION_LIMITS.maxWidth,
        Math.max(ANNOTATION_LIMITS.minWidth, s.width),
      )
    : 4;
  // Shape strokes need exactly two points (start + end); freehand
  // takes as many as it is given, up to the cap.
  const maxPoints =
    shape === "free" ? ANNOTATION_LIMITS.maxPointsPerStroke : 2;
  const points = s.points
    .slice(0, maxPoints)
    .filter(
      (p): p is { x: number; y: number } =>
        !!p &&
        typeof p === "object" &&
        isFiniteNumber((p as { x: unknown }).x) &&
        isFiniteNumber((p as { y: unknown }).y) &&
        (p as { x: number }).x >= 0 &&
        (p as { x: number }).x <= 1 &&
        (p as { y: number }).y >= 0 &&
        (p as { y: number }).y <= 1,
    )
    .map((p) => ({ x: p.x, y: p.y }));
  if (!points.length) return null;
  if (shape !== "free" && points.length !== 2) return null;
  return { color: s.color, width, shape, points };
}

/** Render one stroke onto a canvas context. `w`/`h` are the
 * canvas pixel size; points are normalised 0–1, so the same
 * stroke lines up at any player size (including fullscreen). */
export function drawStrokeOnCanvas(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  w: number,
  h: number,
): void {
  if (s.points.length === 0) return;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const shape = s.shape ?? "free";
  if (shape === "free") {
    ctx.beginPath();
    s.points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x * w, p.y * h);
      else ctx.lineTo(p.x * w, p.y * h);
    });
    ctx.stroke();
    return;
  }
  if (s.points.length < 2) return;
  const [a, b] = s.points;
  const x0 = a.x * w;
  const y0 = a.y * h;
  const x1 = b.x * w;
  const y1 = b.y * h;
  if (shape === "line" || shape === "arrow") {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    if (shape === "arrow") {
      // Arrowhead at the end point, sized to the canvas so it
      // stays visible at any player size.
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const head = Math.max(10, Math.min(w, h) * 0.045);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(
        x1 - head * Math.cos(ang - Math.PI / 7),
        y1 - head * Math.sin(ang - Math.PI / 7),
      );
      ctx.moveTo(x1, y1);
      ctx.lineTo(
        x1 - head * Math.cos(ang + Math.PI / 7),
        y1 - head * Math.sin(ang + Math.PI / 7),
      );
      ctx.stroke();
    }
    return;
  }
  if (shape === "rect") {
    ctx.strokeRect(
      Math.min(x0, x1),
      Math.min(y0, y1),
      Math.abs(x1 - x0),
      Math.abs(y1 - y0),
    );
    return;
  }
  if (shape === "circle") {
    ctx.beginPath();
    ctx.ellipse(
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      Math.abs(x1 - x0) / 2,
      Math.abs(y1 - y0) / 2,
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }
}

/** Parse annotation JSON defensively — anything unrecognised
 * becomes an empty annotation, never a crash. */
export function parseAnnotation(json: string | null | undefined): AnnotationData {
  if (!json) return { ...EMPTY, strokes: [] };
  try {
    const parsed: unknown = JSON.parse(json);
    if (Array.isArray(parsed)) {
      // Legacy prototype shape: bare strokes array.
      return {
        strokes: parsed
          .map(parseStroke)
          .filter((s): s is Stroke => s !== null)
          .slice(0, ANNOTATION_LIMITS.maxStrokes),
        time: null,
      };
    }
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      const strokes = Array.isArray(obj.strokes)
        ? obj.strokes
            .map(parseStroke)
            .filter((s): s is Stroke => s !== null)
            .slice(0, ANNOTATION_LIMITS.maxStrokes)
        : [];
      const time = isFiniteNumber(obj.time) && obj.time >= 0 ? obj.time : null;
      return { strokes, time };
    }
  } catch {
    return { ...EMPTY, strokes: [] };
  }
  return { ...EMPTY, strokes: [] };
}

/** Validate a client-submitted annotation before saving.
 * Returns the cleaned annotation, or an error message. */
export function validateAnnotation(
  raw: unknown,
): { ok: true; data: AnnotationData } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "That drawing did not come through properly. Try again." };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.strokes)) {
    return { ok: false, error: "That drawing did not come through properly. Try again." };
  }
  if (obj.strokes.length > ANNOTATION_LIMITS.maxStrokes) {
    return {
      ok: false,
      error: `That drawing has too many lines (max ${ANNOTATION_LIMITS.maxStrokes}). Clear a few and save again.`,
    };
  }
  const strokes: Stroke[] = [];
  for (const s of obj.strokes) {
    const parsed = parseStroke(s);
    if (!parsed) {
      return { ok: false, error: "That drawing did not come through properly. Try again." };
    }
    strokes.push(parsed);
  }
  const time =
    obj.time == null
      ? null
      : isFiniteNumber(obj.time) && obj.time >= 0
        ? Math.round(obj.time * 10) / 10
        : null;
  return { ok: true, data: { strokes, time } };
}
