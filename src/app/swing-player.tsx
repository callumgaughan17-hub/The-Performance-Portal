"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { saveAnnotation } from "@/app/actions-stage5";
import {
  ANNOTATION_COLORS,
  parseAnnotation,
  type Stroke,
} from "@/lib/annotation";

export type CompareSwingOption = {
  id: number;
  title: string;
  date: string;
  videoUrl: string | null;
};

const SPEEDS = [1, 0.5, 0.25] as const;

/**
 * Swing video player (Stage 5) — ported from the Muse prototype's
 * video tools, for the hosted app.
 *
 * Everyone gets: playback speed (1× / 0.5× / 0.25×), a scrub slider
 * for frame-by-frame stepping, and side-by-side comparison with
 * another swing from the same pupil (Play both / Pause both /
 * Restart both keeps the two videos together).
 *
 * The coach also gets drawing: pause the video, draw swing-plane
 * lines straight onto the frame (gold / red / blue / white), undo,
 * clear, and save. The drawing is stored as overlay data (strokes +
 * the video time it was drawn at) — the video file is never
 * re-encoded — and the pupil sees it on their own Swings page.
 */
export function SwingPlayer({
  swingId,
  title,
  videoUrl,
  annotationJson,
  isCoach,
  compareSwings,
  videoToolsLocked = false,
}: {
  swingId: number;
  title: string;
  videoUrl: string | null;
  annotationJson: string;
  isCoach: boolean;
  compareSwings: CompareSwingOption[];
  /** Stage 9 — the pupil is on Free: the Video tools section is
   * locked (drawing view, slow-mo, side-by-side are Paid). The
   * video itself still plays and written feedback still shows. */
  videoToolsLocked?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const compareRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef<Stroke | null>(null);
  // True once the Infinity/NaN duration workaround below has run
  // for the current video — reset when the video changes.
  const durationFixedRef = useRef(false);

  const [toolsOpen, setToolsOpen] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [color, setColor] = useState(ANNOTATION_COLORS[0].value);
  const [strokes, setStrokes] = useState<Stroke[]>(() => parseAnnotation(annotationJson).strokes);
  const [savedTime, setSavedTime] = useState<number | null>(() => parseAnnotation(annotationJson).time);
  const [rate, setRate] = useState<number>(1);
  const [duration, setDuration] = useState(0);
  const [scrub, setScrub] = useState(0);
  const [compareKey, setCompareKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");

  // A fresh annotation when the card changes (e.g. after a save
  // revalidates the page with new props).
  useEffect(() => {
    const parsed = parseAnnotation(annotationJson);
    setStrokes(parsed.strokes);
    setSavedTime(parsed.time);
  }, [swingId, annotationJson]);

  // Fresh duration state when the video changes.
  useEffect(() => {
    setDuration(0);
    setScrub(0);
    durationFixedRef.current = false;
  }, [videoUrl]);

  // Duration handling. Phone-recorded / in-browser-compressed MP4s
  // often report duration as Infinity (or NaN) at metadata time —
  // the browser only resolves the real length once it seeks. The
  // native controls show the true length (0:13 on the reported
  // swing) while our label printed "Infinitys" and the scrub slider
  // mapped its middle to the end of the video. So: take a finite
  // duration whenever one arrives, and if metadata gives us
  // Infinity/NaN, seek to the end once to force the browser to
  // resolve it, then jump back to the start.
  function onVideoMetadata(e: React.SyntheticEvent<HTMLVideoElement>) {
    const v = e.currentTarget;
    const d = v.duration;
    if (Number.isFinite(d) && d > 0) {
      setDuration(d);
      return;
    }
    if (!durationFixedRef.current) {
      durationFixedRef.current = true;
      try {
        v.currentTime = Number.MAX_SAFE_INTEGER;
      } catch {
        // Ignore — the label stays "Loading…" until a finite
        // duration arrives via durationchange.
      }
    }
  }

  function onDurationChange(e: React.SyntheticEvent<HTMLVideoElement>) {
    const v = e.currentTarget;
    const d = v.duration;
    if (Number.isFinite(d) && d > 0) {
      setDuration(d);
      if (v.currentTime > d) v.currentTime = 0;
    }
  }

  const redraw = useCallback((list: Stroke[]) => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (w === 0 || h === 0) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    for (const s of list) {
      if (s.points.length === 0) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      s.points.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x * w, p.y * h);
        else ctx.lineTo(p.x * w, p.y * h);
      });
      ctx.stroke();
    }
  }, []);

  // Redraw whenever the tools open, the strokes change, the
  // comparison changes, or the player is resized (e.g. phone
  // rotated) — the canvas is sized to its wrapper each time.
  useEffect(() => {
    if (toolsOpen) redraw(strokes);
  }, [toolsOpen, strokes, compareKey, redraw]);
  useEffect(() => {
    if (!toolsOpen) return;
    const onResize = () => redraw(strokes);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [toolsOpen, strokes, redraw]);

  // Keep both videos at the chosen speed.
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
    if (compareRef.current) compareRef.current.playbackRate = rate;
  }, [rate, videoUrl, compareKey]);

  function pointerPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawMode) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // iOS Safari can refuse pointer capture for touch pointers —
      // drawing still works without it, and a throw here used to
      // kill the handler before the stroke was even created.
    }
    videoRef.current?.pause();
    const stroke: Stroke = { color, width: 4, points: [pointerPoint(e)] };
    drawingRef.current = stroke;
    setStrokes((prev) => [...prev, stroke]);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const current = drawingRef.current;
    if (!drawMode || !current) return;
    current.points.push(pointerPoint(e));
    redraw([...strokes.slice(0, -1), current]);
  }

  function onPointerUp() {
    drawingRef.current = null;
    // Sync the mutated stroke into state.
    setStrokes((prev) => [...prev]);
  }

  function onPointerCancel() {
    // iOS can cancel a touch stream (e.g. when it decides the
    // gesture is a scroll) — drop the in-progress stroke.
    drawingRef.current = null;
  }

  async function onSaveDrawing() {
    setSaveMsg("");
    setSaving(true);
    try {
      const time = videoRef.current ? videoRef.current.currentTime : null;
      const res = await saveAnnotation(
        swingId,
        JSON.stringify({ strokes, time }),
      );
      if (res.ok) {
        setSavedTime(time);
        setSaveMsg("Drawing saved on this swing — your pupil can see it.");
      } else {
        setSaveMsg(res.error ?? "Could not save the drawing.");
      }
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : "Could not save the drawing.");
    } finally {
      setSaving(false);
    }
  }

  function jumpToDrawing() {
    if (savedTime == null || !videoRef.current) return;
    videoRef.current.currentTime = savedTime;
    videoRef.current.pause();
    setScrub(savedTime);
  }

  function playBoth() {
    void videoRef.current?.play();
    void compareRef.current?.play();
  }

  function pauseBoth() {
    videoRef.current?.pause();
    compareRef.current?.pause();
  }

  function restartBoth() {
    if (videoRef.current) videoRef.current.currentTime = 0;
    if (compareRef.current) compareRef.current.currentTime = 0;
    playBoth();
  }

  const compareSwing =
    compareKey !== ""
      ? (compareSwings.find((s) => String(s.id) === compareKey) ?? null)
      : null;

  return (
    <div>
      <div className={compareSwing ? "grid gap-2 bg-black/5 p-2 sm:grid-cols-2" : ""}>
        <div ref={wrapRef} className="relative">
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              controls={!drawMode}
              playsInline
              preload="metadata"
              aria-label={`Swing video: ${title}`}
              onLoadedMetadata={onVideoMetadata}
              onDurationChange={onDurationChange}
              onTimeUpdate={(e) => setScrub(e.currentTarget.currentTime)}
              className="aspect-video w-full bg-black object-contain"
            />
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center bg-slate-50 px-4 text-center">
              <p className="font-display text-lg text-masters-800">No video here yet</p>
              <p className="text-sm text-slate-500">
                This swing was recorded without a video file.
              </p>
            </div>
          )}
          {toolsOpen && videoUrl ? (
            <canvas
              ref={canvasRef}
              aria-label={`Drawing layer for ${title}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              className={`absolute inset-0 h-full w-full ${
                drawMode ? "cursor-crosshair touch-none" : "pointer-events-none"
              }`}
            />
          ) : null}
          {strokes.length > 0 && !toolsOpen && !videoToolsLocked ? (
            <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white">
              ✎ Coach&apos;s drawing on this swing — open Video tools to see it
            </span>
          ) : null}
        </div>

        {compareSwing ? (
          <div>
            {compareSwing.videoUrl ? (
              <video
                ref={compareRef}
                src={compareSwing.videoUrl}
                controls
                playsInline
                preload="metadata"
                aria-label={`Comparison swing video: ${compareSwing.title}`}
                className="aspect-video w-full bg-black object-contain"
              />
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center bg-slate-50 px-4 text-center">
                <p className="font-display text-lg text-masters-800">{compareSwing.title}</p>
                <p className="text-sm text-slate-500">No video file on that swing.</p>
              </div>
            )}
            <p className="mt-1 text-center text-xs font-medium text-slate-500">
              Comparing with: {compareSwing.title} ({compareSwing.date})
            </p>
          </div>
        ) : null}
      </div>

      <div className="border-t border-slate-200 px-4 py-2.5">
        {videoToolsLocked ? (
          <p className="rounded-xl bg-azalea-100 px-3 py-2 text-sm text-azalea-800">
            Video tools — drawing, slow-motion scrub and side-by-side
            comparison — are part of Paid (£12/month). On Free you
            still get the video above and your coach&apos;s written
            feedback on every swing.
          </p>
        ) : (
          <>
            <button
              type="button"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((v) => !v)}
              className="rounded-full border border-slate-300 px-3 py-1 text-sm font-semibold text-slate-800"
            >
              ✎ Video tools {toolsOpen ? "▴" : "▾"}
            </button>

            {toolsOpen ? (
              <div className="mt-3 space-y-3">
            <div>
              <p className="text-xs font-bold tracking-wide text-slate-500">SLOW-MOTION SCRUB</p>
              {videoUrl ? (
                <>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2" role="group" aria-label="Playback speed">
                    {SPEEDS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={rate === r}
                        onClick={() => setRate(r)}
                        className={`rounded-full px-3 py-1 text-sm font-bold ${
                          rate === r
                            ? "bg-sky-600 text-white"
                            : "border border-slate-300 text-slate-800"
                        }`}
                      >
                        {r}×
                      </button>
                    ))}
                    <span className="self-center text-xs text-slate-500">
                      {duration > 0
                        ? `${scrub.toFixed(1)}s / ${duration.toFixed(1)}s — drag to scrub frame by frame`
                        : "Loading video length…"}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Scrub through the swing video"
                    min={0}
                    max={duration || 0}
                    step={0.01}
                    value={Math.min(scrub, duration || 0)}
                    disabled={duration <= 0}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setScrub(v);
                      if (videoRef.current) videoRef.current.currentTime = v;
                    }}
                    className="mt-2 w-full accent-sky-600"
                  />
                </>
              ) : (
                <p className="mt-1 text-sm text-slate-500">
                  Slow-motion and scrubbing work on uploaded swing videos — this swing has no video file.
                </p>
              )}
            </div>

            <div>
              <p className="text-xs font-bold tracking-wide text-slate-500">DRAW ON THE SWING</p>
              {isCoach ? (
                <>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={drawMode}
                      onClick={() => setDrawMode((v) => !v)}
                      className={`rounded-full px-3 py-1 text-sm font-bold ${
                        drawMode
                          ? "bg-amber-400 text-stone-900"
                          : "border border-slate-300 text-slate-800"
                      }`}
                    >
                      {drawMode ? "Drawing on — tap the video" : "Start drawing"}
                    </button>
                    {ANNOTATION_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        aria-label={`Draw in ${c.label.toLowerCase()}`}
                        aria-pressed={color === c.value}
                        onClick={() => setColor(c.value)}
                        className={`h-8 w-8 rounded-full ring-2 ${
                          color === c.value ? "ring-slate-900" : "ring-black/10"
                        }`}
                        style={{ backgroundColor: c.value }}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                      className="rounded-full border border-slate-300 px-3 py-1 text-sm font-medium text-slate-800"
                    >
                      Undo line
                    </button>
                    <button
                      type="button"
                      onClick={() => setStrokes([])}
                      className="rounded-full border border-slate-300 px-3 py-1 text-sm font-medium text-slate-800"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={onSaveDrawing}
                      className="rounded-full bg-masters-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {saving ? "Saving…" : "Save drawing"}
                    </button>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Draw swing-plane lines, circles and checkpoints straight onto the
                    frame — pause the video where you want it first, then draw. The
                    pupil sees exactly what you saved, and a saved drawing keeps
                    this video safe from the 6-month tidy-up.
                  </p>
                </>
              ) : (
                <p className="mt-1 text-sm text-slate-600">
                  {strokes.length > 0
                    ? "Your coach has drawn on this swing — the lines are on the video above."
                    : "No coach drawing on this swing yet. When your coach adds one, it appears on the video."}
                </p>
              )}
              {savedTime != null && strokes.length > 0 ? (
                <p className="mt-1 text-sm text-slate-600">
                  Drawn at {savedTime.toFixed(1)}s into the swing.{" "}
                  <button
                    type="button"
                    onClick={jumpToDrawing}
                    className="font-semibold text-masters-700 underline"
                  >
                    Jump to that frame
                  </button>
                </p>
              ) : null}
              {saveMsg ? (
                <p className="mt-1 text-sm font-medium text-emerald-700">{saveMsg}</p>
              ) : null}
            </div>

            <div>
              <label className="block text-xs font-bold tracking-wide text-slate-500">
                SIDE-BY-SIDE COMPARISON
                <select
                  aria-label="Compare this swing side by side with"
                  value={compareKey}
                  onChange={(e) => setCompareKey(e.target.value)}
                  className="input mt-1.5 font-normal"
                >
                  <option value="">No comparison</option>
                  {compareSwings.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} — {s.date}
                    </option>
                  ))}
                </select>
              </label>
              {compareSwing ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={playBoth}
                    className="rounded-full border border-slate-300 px-3 py-1 text-sm font-semibold text-slate-800"
                  >
                    ▶ Play both
                  </button>
                  <button
                    type="button"
                    onClick={pauseBoth}
                    className="rounded-full border border-slate-300 px-3 py-1 text-sm font-semibold text-slate-800"
                  >
                    ⏸ Pause both
                  </button>
                  <button
                    type="button"
                    onClick={restartBoth}
                    className="rounded-full border border-slate-300 px-3 py-1 text-sm font-semibold text-slate-800"
                  >
                    ⟲ Restart both
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
          </>
        )}
      </div>
    </div>
  );
}
