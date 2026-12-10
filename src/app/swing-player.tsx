"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { saveAnnotation } from "@/app/actions-stage5";
import {
  deleteVoiceover,
  getVoiceoverUploadUrl,
  saveVoiceover,
} from "@/app/actions-voiceover";
import {
  ANNOTATION_COLORS,
  ANNOTATION_SHAPES,
  drawStrokeOnCanvas,
  parseAnnotation,
  type Stroke,
  type StrokeShape,
} from "@/lib/annotation";
import {
  formatVoiceoverTime,
  isHoldSegment,
  parseVoiceover,
  pickRecorderMime,
  segmentAt,
  videoTimeAt,
  VOICEOVER_LIMITS,
  type VoiceoverData,
} from "@/lib/voiceover";

export type CompareSwingOption = {
  id: number;
  title: string;
  date: string;
  videoUrl: string | null;
};

const SPEEDS = [1, 0.5, 0.25] as const;

/** Frame step: phone swings are 30fps, so one frame is 1/30s. */
const FRAME_SECONDS = 1 / 30;

/** Touch drawing offset: a finger hides the exact point it
 * touches, so a touch stroke is drawn this far above the
 * fingertip so the coach can see the line as it is made. Mouse
 * and pen pointers are exact already and are not offset. The
 * same offset applies to pointer down and pointer move, so a
 * stroke never jumps. */
const TOUCH_DRAW_OFFSET_PX = 30;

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
 * lines straight onto the frame (gold / red / blue / white) —
 * freehand, or a straight line, circle, rectangle or arrow dragged
 * between two points — undo, clear, and save. The drawing is stored
 * as overlay data (strokes + the video time it was drawn at) — the
 * video file is never re-encoded — and the pupil sees it on their
 * own Swings page. The video can also go full screen (a CSS
 * overlay, so the drawing layer stays on top — the phone's native
 * video player would hide it) and the coach can draw on the big
 * picture from there, which is what makes it usable on a phone.
 * Tapping Annotate opens it full screen with drawing already
 * switched on; touch strokes are drawn just above the fingertip
 * so the finger never hides the line being drawn. The player
 * sizes to the video's real shape (a portrait swing fills a
 * portrait phone instead of shrinking into a 16:9 strip), and
 * in fullscreen the coach can pinch-zoom and drag to pan, with
 * zoom buttons in the toolbar — the drawing canvas scales with
 * the video, so annotations stay lined up.
 *
 * And a synced voice-over: the coach records their voice while the
 * swing plays (pausing to talk over a frozen frame, or talking past
 * the end while the video holds its last frame), and the pupil
 * hears it in sync. The audio file lives in the "swing-videos"
 * bucket; the audio-time -> video-time map is stored as JSON on the
 * swing row (see src/lib/voiceover.ts). Voice-over playback is
 * coach feedback, so it is available to every pupil on every tier
 * — it sits above the Video tools toggle, outside the Free locked
 * area. Recording is coach-only.
 */
export function SwingPlayer({
  swingId,
  title,
  videoUrl,
  annotationJson,
  voiceoverJson,
  voiceoverUrl,
  isCoach,
  compareSwings,
  videoToolsLocked = false,
}: {
  swingId: number;
  title: string;
  videoUrl: string | null;
  annotationJson: string;
  /** Voice-over map JSON ("{}" until one is saved). */
  voiceoverJson: string;
  /** Signed audio URL for the saved voice-over, or null. */
  voiceoverUrl: string | null;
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
  // In-progress shape stroke (line/circle/rect/arrow): held in a
  // ref and previewed live while dragging, committed to `strokes`
  // only on pointer up — the saved strokes are never mutated.
  const previewRef = useRef<Stroke | null>(null);
  // True once the Infinity/NaN duration workaround below has run
  // for the current video — reset when the video changes.
  const durationFixedRef = useRef(false);

  // --- Voice-over (recording + synced playback) -----------------
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioSrcRef = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  // Recording clock: wall-clock seconds since record start. The
  // AUDIO keeps recording while the video is paused — that is the
  // point (talking over a frozen frame) — so audio time is wall
  // clock, never video time.
  const recStartRef = useRef<number | null>(null);
  const recSegmentsRef = useRef<Array<{ a0: number; a1: number; v0: number; v1: number }>>([]);
  const recSegOpenRef = useRef<{ a0: number; v0: number; playing: boolean } | null>(null);
  const recActiveRef = useRef(false);
  const recRateRef = useRef<number>(1);
  const recTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  // Last video time seen on timeupdate — the seek handler needs the
  // position BEFORE the seek, and by 'seeked' currentTime is
  // already the new one.
  const lastVideoTimeRef = useRef(0);

  type VoiceoverTake = { data: VoiceoverData; blobUrl: string; saved: boolean };
  const [savedVo, setSavedVo] = useState<VoiceoverData | null>(() => parseVoiceover(voiceoverJson));
  const [take, setTake] = useState<VoiceoverTake | null>(null);
  const [voPlaying, setVoPlaying] = useState(false);
  const [voTime, setVoTime] = useState(0);
  const [voMsg, setVoMsg] = useState("");
  const [playMsg, setPlayMsg] = useState("");
  const [voSaving, setVoSaving] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [recState, setRecState] = useState<"idle" | "recording" | "uploading" | "take">("idle");
  const [recError, setRecError] = useState("");
  const [recElapsed, setRecElapsed] = useState(0);
  const [micLevel, setMicLevel] = useState(0);

  // The take (unsaved or just saved, played from its blob URL)
  // wins over the saved voice-over; otherwise the saved one plays
  // from its signed URL. The blob URL stays valid for the life of
  // the page, so a just-saved take keeps playing from it until the
  // next load, when the signed URL takes over.
  const displayVoData = take?.data ?? savedVo;
  const displayVoUrl = take ? take.blobUrl : savedVo ? voiceoverUrl : null;

  const [toolsOpen, setToolsOpen] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  // Drawing tool: freehand, or a two-point shape.
  const [tool, setTool] = useState<StrokeShape>("free");
  // CSS fullscreen (a fixed overlay, not the native video player
  // — the native player hides the canvas, so drawing in it would
  // be impossible). Works in the installed PWA on iPhone.
  const [fullscreen, setFullscreen] = useState(false);
  // Rotate hint state: true while the fullscreen overlay is open
  // on a portrait phone (coarse pointer). Reset each time
  // fullscreen opens; the coach can dismiss it.
  const [isPortraitPhone, setIsPortraitPhone] = useState(false);
  const [rotateDismissed, setRotateDismissed] = useState(false);
  // The video's real shape, from videoWidth/videoHeight on
  // loadedmetadata — null until the metadata arrives (16:9 is
  // assumed until then). The wrapper sizes to this, so a
  // portrait swing fills a portrait phone.
  const [videoAspect, setVideoAspect] = useState<number | null>(null);
  // Fullscreen fit: the video area above the toolbar (measured
  // by ResizeObserver) and the largest box of the video's aspect
  // that fits inside it, in px. Null until first measured.
  const fsAreaRef = useRef<HTMLDivElement | null>(null);
  const [fsBox, setFsBox] = useState<{ w: number; h: number } | null>(null);
  // Fullscreen zoom: scale 1–4× and pan in screen px, applied
  // as a transform on the video wrapper so the video and the
  // drawing canvas scale together. Refs mirror the state so the
  // gesture handlers (which run between renders) read current
  // values.
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  // Active pointers in the fullscreen area, by pointer id — the
  // pinch tracker reads these, and the canvas drawing handler
  // uses them to tell a second finger from a fresh stroke.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  // In-progress pinch: the geometry at pinch start, used to
  // anchor the zoom under the fingers' midpoint.
  const pinchRef = useRef<null | {
    d0: number;
    mid0: { x: number; y: number };
    s0: number;
    pan0: { x: number; y: number };
    cx: number;
    cy: number;
  }>(null);
  // One-finger pan drag (zoomed in, draw mode off): last pointer
  // position, so each move pans by its delta.
  const panDragRef = useRef<null | { x: number; y: number }>(null);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    panRef.current = pan;
  }, [pan]);
  const [color, setColor] = useState(ANNOTATION_COLORS[0].value);
  const [strokes, setStrokes] = useState<Stroke[]>(() => parseAnnotation(annotationJson).strokes);
  const [savedTime, setSavedTime] = useState<number | null>(() => parseAnnotation(annotationJson).time);
  const [rate, setRate] = useState<number>(1);
  const [duration, setDuration] = useState(0);
  const [scrub, setScrub] = useState(0);
  // Smooth scrubbing. The video's timeupdate fires only ~4×/s, so
  // a slider driven by it steps visibly, and a drag fights the
  // finger because each seek updates `scrub` a beat behind. So:
  // while the user drags, the slider shows the finger's position
  // (dragScrub) and seeks are coalesced to one per animation
  // frame; while the video plays, a rAF loop reads currentTime
  // directly so the thumb glides instead of stepping.
  const [isPlaying, setIsPlaying] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [dragScrub, setDragScrub] = useState(0);
  const scrubbingRef = useRef(false);
  const dragScrubRef = useRef(0);
  const pendingSeekRef = useRef<number | null>(null);
  const seekRafRef = useRef<number | null>(null);
  const lastRafScrubRef = useRef(0);
  // What the sliders (and the time label) show: the finger's
  // position while dragging, the video's position otherwise.
  const displayScrub = scrubbing ? dragScrub : scrub;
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
    setIsPlaying(false);
    setScrubbing(false);
    scrubbingRef.current = false;
    setDragScrub(0);
    setVideoAspect(null);
    resetZoom();
    durationFixedRef.current = false;
  }, [videoUrl]);

  // A fresh voice-over when the card changes (e.g. after a save
  // revalidates the page with new props).
  useEffect(() => {
    setSavedVo(parseVoiceover(voiceoverJson));
  }, [swingId, voiceoverJson]);

  // Keep the hidden audio element on the voice-over being shown
  // (take blob URL, else the saved take's signed URL). Switching
  // source resets playback to the start.
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (!displayVoUrl) {
      if (audioSrcRef.current) {
        a.removeAttribute("src");
        a.load();
        audioSrcRef.current = null;
        setVoPlaying(false);
        setVoTime(0);
      }
      return;
    }
    if (audioSrcRef.current !== displayVoUrl) {
      a.src = displayVoUrl;
      a.load();
      audioSrcRef.current = displayVoUrl;
      setVoPlaying(false);
      setVoTime(0);
    }
  }, [displayVoUrl]);

  // Never leave the mic on: if the player unmounts mid-take, stop
  // the recorder, the meter and the stream.
  useEffect(() => {
    return () => {
      if (recTimerRef.current != null) window.clearInterval(recTimerRef.current);
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      try {
        recorderRef.current?.stop();
      } catch {
        /* already stopped */
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      void audioCtxRef.current?.close().catch(() => undefined);
    };
  }, []);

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
    // The video's real shape: a portrait swing (filmed upright
    // on a phone) is 9:16, not 16:9 — the wrapper sizes to this,
    // so portrait swings fill a portrait phone instead of
    // shrinking into a strip.
    if (v.videoWidth > 0 && v.videoHeight > 0) {
      setVideoAspect(v.videoWidth / v.videoHeight);
    }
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

  // The drawing canvas exists when the tools are open, or when
  // the video is full screen (a pupil sees the saved drawing big,
  // a coach draws on it from the fullscreen toolbar).
  const canvasVisible = toolsOpen || fullscreen;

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
    for (const s of list) drawStrokeOnCanvas(ctx, s, w, h);
  }, []);

  // Redraw whenever the tools open, the strokes change, the
  // comparison changes, the player goes full screen, or the player
  // is resized (e.g. phone rotated) — the canvas is sized to its
  // wrapper each time, so entering fullscreen (which changes the
  // wrapper size without a window resize) is covered here.
  useEffect(() => {
    if (canvasVisible) redraw(strokes);
  }, [canvasVisible, strokes, compareKey, fsBox, redraw]);
  useEffect(() => {
    if (!canvasVisible) return;
    const onResize = () => redraw(strokes);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [canvasVisible, strokes, redraw]);

  // Fullscreen housekeeping: stop the page behind scrolling, and
  // let Escape close it.
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [fullscreen]);

  // Leaving fullscreen resets the zoom — the next video opens at 1×.
  useEffect(() => {
    if (!fullscreen) resetZoom();
  }, [fullscreen]);

  // Fullscreen fit: the largest box of the video's aspect that
  // fits the video area above the toolbar. The toolbar is in
  // normal flow below the area, so the area's size is whatever
  // is left — a portrait video gets the full height of a
  // portrait phone, a landscape video the full width. Re-measured
  // whenever the area changes size (rotation, toolbar wrapping).
  const fitFullscreen = useCallback(() => {
    const area = fsAreaRef.current;
    if (!area) return;
    const aw = area.clientWidth;
    const ah = area.clientHeight;
    if (aw === 0 || ah === 0) return;
    const a = videoAspect ?? 16 / 9;
    let w = aw;
    let h = w / a;
    if (h > ah) {
      h = ah;
      w = h * a;
    }
    const nw = Math.max(1, Math.floor(w));
    const nh = Math.max(1, Math.floor(h));
    setFsBox((prev) =>
      prev && prev.w === nw && prev.h === nh ? prev : { w: nw, h: nh },
    );
  }, [videoAspect]);

  useEffect(() => {
    if (!fullscreen) return;
    fitFullscreen();
    const area = fsAreaRef.current;
    if (!area || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => fitFullscreen());
    ro.observe(area);
    return () => ro.disconnect();
  }, [fullscreen, fitFullscreen]);

  // Rotate hint: while fullscreen is open on a portrait phone,
  // track whether the phone is held upright. The hint shows until
  // the phone turns landscape (the resize below clears it) or the
  // coach dismisses it. It sits above the video with pointer
  // events only on its dismiss button, so it never blocks drawing.
  // It only shows for landscape videos: a portrait video already
  // fills a portrait phone, so rotating would not make it bigger.
  useEffect(() => {
    if (!fullscreen) return;
    setRotateDismissed(false);
    const update = () => {
      setIsPortraitPhone(
        window.innerHeight > window.innerWidth &&
          window.matchMedia("(pointer: coarse)").matches &&
          (videoAspect ?? 16 / 9) > 1,
      );
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [fullscreen, videoAspect]);

  // One-tap annotate (coach): open the fullscreen overlay, freeze
  // the video on the current frame and switch drawing on, so the
  // coach is drawing on the big picture straight away.
  function openAnnotate() {
    if (!videoUrl || videoToolsLocked) return;
    if (voPlaying) pauseVoiceover();
    videoRef.current?.pause();
    setDrawMode(true);
    setFullscreen(true);
  }

  // Zoom helpers. The transform is translate(pan) scale(zoom)
  // about the wrapper's centre, so pan is in screen px and the
  // video stays centred at 1×. The pan is clamped so the zoomed
  // video can never be dragged clean off the screen (a little
  // slack past the edge, so it never feels stuck).
  function clampPan(p: { x: number; y: number }, scale: number) {
    const wrap = wrapRef.current;
    const area = fsAreaRef.current;
    const w = wrap?.clientWidth ?? 0;
    const h = wrap?.clientHeight ?? 0;
    const aw = area?.clientWidth ?? w;
    const ah = area?.clientHeight ?? h;
    const maxX = Math.max(0, (w * scale - w) / 2) + aw * 0.1;
    const maxY = Math.max(0, (h * scale - h) / 2) + ah * 0.1;
    return {
      x: Math.min(maxX, Math.max(-maxX, p.x)),
      y: Math.min(maxY, Math.max(-maxY, p.y)),
    };
  }

  function applyZoom(nextScale: number, nextPan?: { x: number; y: number }) {
    const s = Math.min(4, Math.max(1, nextScale));
    // At 1× the pan snaps back to centre — no drift left over
    // from a zoomed view.
    const p = s === 1 ? { x: 0, y: 0 } : clampPan(nextPan ?? panRef.current, s);
    setZoom(s);
    setPan(p);
  }

  function resetZoom() {
    pinchRef.current = null;
    panDragRef.current = null;
    pointersRef.current.clear();
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function zoomStep(factor: number) {
    const s0 = zoomRef.current;
    const s = Math.min(4, Math.max(1, s0 * factor));
    if (s === s0) return;
    // Zoom about the centre: scale the pan by the same ratio so
    // the point in the middle stays in the middle.
    const ratio = s / s0;
    applyZoom(s, { x: panRef.current.x * ratio, y: panRef.current.y * ratio });
  }

  // Keep both videos at the chosen speed.
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
    if (compareRef.current) compareRef.current.playbackRate = rate;
  }, [rate, videoUrl, compareKey]);

  // Smooth slider thumb while playing: timeupdate fires only
  // ~4×/s, so the thumb visibly steps. While the video plays (and
  // nobody is dragging), read currentTime every animation frame
  // instead. timeupdate stays as the fallback below.
  useEffect(() => {
    if (!isPlaying || scrubbing || !videoUrl) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && !v.paused) {
        const t = v.currentTime;
        if (Math.abs(t - lastRafScrubRef.current) > 0.004) {
          lastRafScrubRef.current = t;
          setScrub(t);
        }
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, scrubbing, videoUrl]);

  // Cancel any pending coalesced seek on unmount.
  useEffect(() => {
    return () => {
      if (seekRafRef.current != null) cancelAnimationFrame(seekRafRef.current);
    };
  }, []);

  function pointerPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    // Touch pointers draw above the fingertip (see
    // TOUCH_DRAW_OFFSET_PX) — the finger would otherwise hide the
    // line being drawn. The offset is applied here, the one place
    // both pointer down and pointer move read through, so a stroke
    // never jumps between the two.
    const clientY =
      e.pointerType === "touch" ? e.clientY - TOUCH_DRAW_OFFSET_PX : e.clientY;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
  }

  // Drop an in-progress stroke for good: a freehand stroke is
  // already in `strokes` from pointer down, so cancelling means
  // taking it back out again; a shape preview only lives in a
  // ref, so it just needs clearing and a redraw. Used when iOS
  // cancels a touch stream and when a second finger lands to
  // start a pinch — a half-drawn line must not survive either.
  function cancelStroke() {
    const d = drawingRef.current;
    drawingRef.current = null;
    const hadPreview = previewRef.current !== null;
    previewRef.current = null;
    if (d) {
      const kept = strokes.filter((s) => s !== d);
      setStrokes(kept);
      redraw(kept);
    } else if (hadPreview) {
      redraw(strokes);
    }
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawMode) return;
    // A second finger is a pinch, not a new stroke — the area
    // handler below starts the pinch, so this finger does nothing
    // here. (The area handler runs after this one in the bubble
    // order, so the map still holds only the first finger here.)
    if (pointersRef.current.size > 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // iOS Safari can refuse pointer capture for touch pointers —
      // drawing still works without it, and a throw here used to
      // kill the handler before the stroke was even created.
    }
    videoRef.current?.pause();
    const start = pointerPoint(e);
    if (tool === "free") {
      const stroke: Stroke = { color, width: 4, points: [start] };
      drawingRef.current = stroke;
      setStrokes((prev) => [...prev, stroke]);
    } else {
      // Shape tool: hold the two-point stroke in a ref and preview
      // it live — it only joins the saved strokes on pointer up.
      previewRef.current = {
        shape: tool,
        color,
        width: 4,
        points: [start, start],
      };
      redraw([...strokes, previewRef.current]);
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawMode) return;
    if (tool === "free") {
      const current = drawingRef.current;
      if (!current) return;
      current.points.push(pointerPoint(e));
      redraw([...strokes.slice(0, -1), current]);
    } else {
      const preview = previewRef.current;
      if (!preview) return;
      preview.points = [preview.points[0], pointerPoint(e)];
      redraw([...strokes, preview]);
    }
  }

  function onPointerUp() {
    if (tool === "free") {
      drawingRef.current = null;
      // Sync the mutated stroke into state.
      setStrokes((prev) => [...prev]);
      return;
    }
    const preview = previewRef.current;
    previewRef.current = null;
    if (!preview) return;
    const [a, b] = preview.points;
    // An accidental tap is not a shape — drop it rather than
    // saving a dot.
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.01) {
      redraw(strokes);
      return;
    }
    setStrokes((prev) => [...prev, preview]);
    redraw([...strokes, preview]);
  }

  function onPointerCancel() {
    // iOS can cancel a touch stream (e.g. when it decides the
    // gesture is a scroll) — drop the in-progress stroke.
    cancelStroke();
  }

  // Fullscreen gestures — pinch to zoom, drag to pan. These live
  // on the fullscreen video area (not the canvas): the canvas
  // only receives pointer events while drawing, and a pinch
  // starts with a second finger that must cancel any stroke in
  // progress. One finger draws when draw mode is on (as before);
  // one finger drags to pan when zoomed in and draw mode is off.
  function onAreaPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!fullscreen) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      // Second finger lands: pinch starts, any stroke in
      // progress is dropped, and the pan drag (if any) ends.
      panDragRef.current = null;
      cancelStroke();
      const pts = [...pointersRef.current.values()];
      const wrap = wrapRef.current;
      const rect = wrap?.getBoundingClientRect();
      if (wrap && rect) {
        // The wrapper's layout centre in screen coords: the
        // transformed rect's centre minus the current pan.
        const cx = rect.left + rect.width / 2 - panRef.current.x;
        const cy = rect.top + rect.height / 2 - panRef.current.y;
        pinchRef.current = {
          d0: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          mid0: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
          s0: zoomRef.current,
          pan0: { ...panRef.current },
          cx,
          cy,
        };
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort — the gesture still works */
      }
      return;
    }
    if (pointersRef.current.size === 1 && zoomRef.current > 1 && !drawMode) {
      panDragRef.current = { x: e.clientX, y: e.clientY };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort — the gesture still works */
      }
    }
  }

  function onAreaPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!fullscreen) return;
    const p = pointersRef.current.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2) {
      const pts = [...pointersRef.current.values()];
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (pinch.d0 <= 0 || d <= 0) return;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const s = Math.min(4, Math.max(1, pinch.s0 * (d / pinch.d0)));
      const ratio = s / pinch.s0;
      // Keep the content point under the fingers' midpoint
      // fixed: pan' = mid' - C - (mid - C - pan0) * ratio.
      const nextPan = {
        x: mid.x - pinch.cx - (pinch.mid0.x - pinch.cx - pinch.pan0.x) * ratio,
        y: mid.y - pinch.cy - (pinch.mid0.y - pinch.cy - pinch.pan0.y) * ratio,
      };
      if (s === 1) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else {
        setZoom(s);
        setPan(clampPan(nextPan, s));
      }
      return;
    }
    if (panDragRef.current) {
      const dx = e.clientX - panDragRef.current.x;
      const dy = e.clientY - panDragRef.current.y;
      panDragRef.current = { x: e.clientX, y: e.clientY };
      setPan((prev) => clampPan({ x: prev.x + dx, y: prev.y + dy }, zoomRef.current));
    }
  }

  function onAreaPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!fullscreen) return;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) panDragRef.current = null;
  }

  function onAreaPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
    onAreaPointerUp(e);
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

  // --- Smooth scrubbing -------------------------------------------------
  // One animation frame's worth of seeking, at most: while the
  // user drags, input events arrive far faster than the video can
  // seek (phone MP4s have long keyframe intervals, so each seek
  // jumps). The latest requested time wins; the rAF applies it.
  function requestSeek(t: number) {
    const v = videoRef.current;
    if (!v) return;
    const clamped = Math.min(Math.max(0, t), duration > 0 ? duration : t);
    pendingSeekRef.current = clamped;
    if (seekRafRef.current != null) return;
    seekRafRef.current = requestAnimationFrame(() => {
      seekRafRef.current = null;
      const target = pendingSeekRef.current;
      pendingSeekRef.current = null;
      if (target == null) return;
      const vid = videoRef.current;
      if (vid) vid.currentTime = target;
    });
  }

  // Apply any pending seek right now (on release), instead of
  // waiting for the next frame.
  function flushSeek() {
    if (seekRafRef.current != null) {
      cancelAnimationFrame(seekRafRef.current);
      seekRafRef.current = null;
    }
    const target = pendingSeekRef.current;
    pendingSeekRef.current = null;
    if (target == null) return;
    const v = videoRef.current;
    if (v) v.currentTime = target;
  }

  // A scrub drag starts: freeze the video on the frame under the
  // finger and show the finger's position, not the ~4Hz
  // timeupdate state. Only refs and setState are touched here, so
  // the window backstop below can safely call endScrub even from
  // a stale closure.
  function beginScrub() {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    // The seek recorder (while recording a voice-over) needs the
    // position BEFORE the seek — snapshot it now, since timeupdate
    // is too slow to have it.
    lastVideoTimeRef.current = v.currentTime;
    v.pause();
    dragScrubRef.current = v.currentTime;
    setDragScrub(v.currentTime);
    scrubbingRef.current = true;
    setScrubbing(true);
    // Backstop: if pointerup fires off the slider (or the browser
    // never sends it to the input), the flag still clears.
    window.addEventListener("pointerup", endScrub, { once: true });
    window.addEventListener("pointercancel", endScrub, { once: true });
  }

  // A scrub drag ends: land on the finger's position and hand the
  // slider back to the video's position.
  function endScrub() {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setScrubbing(false);
    flushSeek();
    setScrub(dragScrubRef.current);
  }

  // The sliders' onChange. While dragging, the thumb follows the
  // finger (dragScrub) and the seek is coalesced; otherwise
  // (keyboard arrows, a track tap without a pointer drag) it is a
  // plain seek.
  function onScrubInput(value: number) {
    if (scrubbingRef.current) {
      dragScrubRef.current = value;
      setDragScrub(value);
      requestSeek(value);
      return;
    }
    setScrub(value);
    requestSeek(value);
  }

  // One frame, either way. Pauses first (the frame you land on is
  // the one you want to look at), then seeks directly — a single
  // precise seek, not the coalesced drag path.
  function stepFrame(dir: 1 | -1) {
    const v = videoRef.current;
    if (!v || !videoUrl || duration <= 0) return;
    lastVideoTimeRef.current = v.currentTime;
    v.pause();
    const next = Math.min(
      Math.max(0, v.currentTime + dir * FRAME_SECONDS),
      duration,
    );
    v.currentTime = next;
    setScrub(next);
  }

  // The coach's drawing controls — draw toggle, tool picker,
  // colours, undo, clear, save. Used in the DRAW section and,
  // with the dark variant, in the fullscreen toolbar so the coach
  // can draw on the big picture without leaving fullscreen.
  function drawControls(dark = false) {
    const idleBtn = dark
      ? "border border-white/40 text-white"
      : "border border-slate-300 text-slate-800";
    // In the fullscreen toolbar the controls are thumb-sized
    // (44px tall, larger swatches) — the inline Video tools keep
    // the compact size.
    const btnSize = dark ? "min-h-11 px-4 py-2.5" : "px-3 py-1";
    const swatchSize = dark ? "h-11 w-11" : "h-8 w-8";
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={drawMode}
          onClick={() => setDrawMode((v) => !v)}
          className={`rounded-full ${btnSize} text-sm font-bold ${
            drawMode ? "bg-amber-400 text-stone-900" : idleBtn
          }`}
        >
          {drawMode ? "Drawing on — tap the video" : "Start drawing"}
        </button>
        {ANNOTATION_SHAPES.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-label={`Draw with the ${t.label.toLowerCase()} tool`}
            aria-pressed={tool === t.value}
            onClick={() => setTool(t.value)}
            className={`rounded-full ${btnSize} text-sm font-bold ${
              tool === t.value ? "bg-amber-400 text-stone-900" : idleBtn
            }`}
          >
            {t.label}
          </button>
        ))}
        {ANNOTATION_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-label={`Draw in ${c.label.toLowerCase()}`}
            aria-pressed={color === c.value}
            onClick={() => setColor(c.value)}
            className={`${swatchSize} rounded-full ring-2 ${
              color === c.value
                ? dark
                  ? "ring-white"
                  : "ring-slate-900"
                : dark
                  ? "ring-white/30"
                  : "ring-black/10"
            }`}
            style={{ backgroundColor: c.value }}
          />
        ))}
        <button
          type="button"
          disabled={strokes.length === 0}
          onClick={() => setStrokes((prev) => prev.slice(0, -1))}
          className={`rounded-full ${btnSize} text-sm font-medium disabled:opacity-50 ${idleBtn}`}
        >
          Undo
        </button>
        <button
          type="button"
          disabled={strokes.length === 0}
          onClick={() => setStrokes([])}
          className={`rounded-full ${btnSize} text-sm font-medium disabled:opacity-50 ${idleBtn}`}
        >
          Clear
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onSaveDrawing}
          className={`rounded-full ${btnSize} text-sm font-semibold disabled:opacity-50 ${
            // In fullscreen Save is the prominent gold action, so
            // the coach can finish without hunting for it.
            dark ? "bg-amber-400 text-stone-900" : "bg-masters-700 text-white"
          }`}
        >
          {saving ? "Saving…" : "Save drawing"}
        </button>
      </div>
    );
  }

  /* ---------------------------------------------------------------- */
  /* Voice-over — synced playback                                      */
  /* ---------------------------------------------------------------- */

  async function playVoiceover() {
    const a = audioRef.current;
    const data = displayVoData;
    if (!a || !data) return;
    const v = videoRef.current;
    if (v) {
      v.playbackRate = data.rate;
      const target = videoTimeAt(data.segments, a.currentTime);
      if (Math.abs(v.currentTime - target) > 0.25) v.currentTime = target;
      // Start the video inside this tap (a user gesture) so iOS
      // allows it — the timeupdate sync below only keeps it there.
      const seg = segmentAt(data.segments, a.currentTime);
      if (seg && !isHoldSegment(seg)) {
        try {
          await v.play();
        } catch {
          /* iOS may still refuse — the sync loop seeks the right
             frame anyway, so the pupil sees the right picture. */
        }
      }
    }
    try {
      await a.play();
      setVoPlaying(true);
      setPlayMsg("");
    } catch {
      setPlayMsg("That voice-over would not play. Try again.");
    }
  }

  function pauseVoiceover() {
    audioRef.current?.pause();
    videoRef.current?.pause();
    setVoPlaying(false);
  }

  /** Audio timeupdate (~4×/s): keep the video on the frame the
   * voice-over is talking about. Holds pause the video; playing
   * stretches resume it at the recorded rate. */
  function onAudioTimeUpdate() {
    const a = audioRef.current;
    const data = displayVoData;
    if (!a || !data) return;
    const t = a.currentTime;
    setVoTime(t);
    const v = videoRef.current;
    if (!v) return; // Video tidied up: the audio plays standalone.
    const target = videoTimeAt(data.segments, t);
    if (Math.abs(v.currentTime - target) > 0.25) v.currentTime = target;
    const seg = segmentAt(data.segments, t);
    if (seg && isHoldSegment(seg)) {
      if (!v.paused) v.pause();
    } else {
      v.playbackRate = data.rate;
      if (v.paused) void v.play().catch(() => undefined);
    }
  }

  function onAudioEnded() {
    const a = audioRef.current;
    const data = displayVoData;
    if (a) a.currentTime = 0;
    const v = videoRef.current;
    if (v && data) {
      v.pause();
      v.currentTime = data.segments[0]?.v0 ?? 0;
    }
    setVoPlaying(false);
    setVoTime(0);
  }

  function onVoiceoverSeek(value: number) {
    const a = audioRef.current;
    const data = displayVoData;
    if (!a || !data) return;
    const t = Math.min(Math.max(0, value), data.duration);
    a.currentTime = t;
    setVoTime(t);
    const v = videoRef.current;
    if (v) v.currentTime = videoTimeAt(data.segments, t);
  }

  /* ---------------------------------------------------------------- */
  /* Voice-over — recording (coach only)                               */
  /* ---------------------------------------------------------------- */

  /** Audio clock: wall-clock seconds since record start. */
  function recNow(): number {
    return recStartRef.current == null ? 0 : (performance.now() - recStartRef.current) / 1000;
  }

  function recCloseSegment(now: number, videoTime: number) {
    const open = recSegOpenRef.current;
    if (!open) return;
    // Slivers (an event landing a blink after the last one) carry
    // no information — drop them so the map stays clean.
    if (now > open.a0 + 0.02) {
      recSegmentsRef.current.push({ a0: open.a0, a1: now, v0: open.v0, v1: videoTime });
    }
    recSegOpenRef.current = null;
  }

  function recOpenSegment(now: number, videoTime: number, playing: boolean) {
    recSegOpenRef.current = { a0: now, v0: videoTime, playing };
  }

  /** Video play/pause/ended while recording: close the stretch
   * that just ended and open a new one. A pause opens a hold
   * (v0 == v1 once it closes) — the coach talking over a frozen
   * frame. Duplicate events are ignored via the playing flag. */
  function recVideoEvent(playing: boolean) {
    if (!recActiveRef.current) return;
    const v = videoRef.current;
    if (!v) return;
    const open = recSegOpenRef.current;
    if (open && open.playing === playing) return;
    recCloseSegment(recNow(), v.currentTime);
    recOpenSegment(recNow(), v.currentTime, playing);
  }

  /** Video seek while recording: the stretch before the seek ends
   * at the pre-seek position (tracked on timeupdate), the next one
   * starts at the new position. */
  function recVideoSeek() {
    if (!recActiveRef.current) return;
    const v = videoRef.current;
    if (!v) return;
    const open = recSegOpenRef.current;
    if (!open) return;
    const now = recNow();
    recCloseSegment(now, lastVideoTimeRef.current);
    recOpenSegment(now, v.currentTime, open.playing);
  }

  function stopRecordingTracks() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    analyserRef.current = null;
  }

  async function startRecording() {
    if (recState === "recording" || recState === "uploading" || !videoUrl) return;
    setRecError("");
    setVoMsg("");
    if (voPlaying) pauseVoiceover();
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setRecError("This browser cannot record audio. Try Safari or Chrome on your phone.");
      return;
    }
    // A previous unsaved take is replaced by the new one.
    if (take) {
      URL.revokeObjectURL(take.blobUrl);
      setTake(null);
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setRecError(
          "Microphone access was blocked — allow the microphone for this site in your browser settings, then try again.",
        );
      } else if (err instanceof DOMException && err.name === "NotFoundError") {
        setRecError("No microphone was found on this device.");
      } else {
        setRecError("Could not start the microphone. Check it is available and try again.");
      }
      return;
    }
    const mime = pickRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      setRecError("This browser cannot record audio. Try Safari or Chrome on your phone.");
      return;
    }
    // Video starts from where it is — or from the start if it
    // already ended — at the speed the coach picked (locked for
    // the take). The play() is inside this tap, a user gesture.
    const v = videoRef.current;
    const recRate = rate;
    if (v) {
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
      if (dur > 0 && v.currentTime >= dur - 0.1) v.currentTime = 0;
      v.playbackRate = recRate;
      void v.play().catch(() => undefined);
    }
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      void finishTake(recorder);
    };
    recorderRef.current = recorder;
    streamRef.current = stream;
    recSegmentsRef.current = [];
    recSegOpenRef.current = null;
    recStartRef.current = performance.now();
    recActiveRef.current = true;
    recRateRef.current = recRate;
    recOpenSegment(0, v ? v.currentTime : 0, v ? !v.paused : false);
    // Mic level meter (cosmetic — recording works without it).
    try {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        let lastMeter = 0;
        const tick = () => {
          const an = analyserRef.current;
          if (!an) return;
          const buf = new Uint8Array(an.fftSize);
          an.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const d = (buf[i] - 128) / 128;
            sum += d * d;
          }
          const rms = Math.min(1, Math.sqrt(sum / buf.length) * 3);
          const nowMs = performance.now();
          if (nowMs - lastMeter > 100) {
            lastMeter = nowMs;
            setMicLevel(rms);
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
    } catch {
      /* meter failed — the take still records */
    }
    recorder.start(250);
    setRecState("recording");
    setRecElapsed(0);
    setMicLevel(0);
    recTimerRef.current = window.setInterval(() => {
      const el = recNow();
      setRecElapsed(el);
      if (el >= VOICEOVER_LIMITS.maxSeconds) void stopRecording();
    }, 250);
  }

  async function stopRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    if (recTimerRef.current != null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    recActiveRef.current = false;
    setRecElapsed(recNow());
    try {
      recorder.stop(); // onstop builds the take (finishTake)
    } catch {
      /* already stopped */
    }
    // Backstop: if onstop never fires, the mic still gets released
    // after 3 s. finishTake releases it sooner, once the blob is
    // built — stopping tracks twice is harmless.
    window.setTimeout(() => stopRecordingTracks(), 3000);
  }

  /** MediaRecorder stopped: build the take, upload the audio, and
   * hold it for preview (save / discard). The audio path is only
   * stored on the swing row when the coach taps Save. */
  async function finishTake(recorder: MediaRecorder) {
    const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
    const elapsed = recNow();
    const v = videoRef.current;
    recCloseSegment(elapsed, v ? v.currentTime : 0);
    stopRecordingTracks();
    let segments = recSegmentsRef.current.filter((s) => s.a1 - s.a0 >= 0.05);
    if (!segments.length) {
      // No video events arrived (e.g. the video never played) —
      // the whole take is one hold on the frame it started on.
      const held = v ? v.currentTime : 0;
      segments = [{ a0: 0, a1: elapsed, v0: held, v1: held }];
    }
    // Normalise: the map covers the take from 0 to its length.
    segments[0] = { ...segments[0], a0: 0 };
    const lastSeg = segments[segments.length - 1];
    segments[segments.length - 1] = { ...lastSeg, a1: elapsed };
    const data: VoiceoverData = {
      audioPath: "",
      mime: blob.type || "audio/webm",
      duration: Math.round(elapsed * 10) / 10,
      rate: recRateRef.current,
      segments,
    };
    setRecState("uploading");
    try {
      const { token, path } = await getVoiceoverUploadUrl({
        swingId,
        mime: data.mime,
        sizeBytes: blob.size,
      });
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from("swing-videos")
        .uploadToSignedUrl(path, token, blob, {
          contentType: data.mime,
          upsert: false,
        });
      if (uploadError) throw new Error(uploadError.message);
      data.audioPath = path;
      const blobUrl = URL.createObjectURL(blob);
      setTake((prev) => {
        if (prev) URL.revokeObjectURL(prev.blobUrl);
        return { data, blobUrl, saved: false };
      });
      setRecState("take");
    } catch (err) {
      setRecError(
        err instanceof Error ? err.message : "That take did not upload. Try recording again.",
      );
      setRecState("idle");
    }
  }

  async function onSaveTake() {
    if (!take || take.saved) return;
    setVoSaving(true);
    setVoMsg("");
    try {
      const res = await saveVoiceover(swingId, JSON.stringify(take.data));
      if (res.ok) {
        setSavedVo(take.data);
        setTake({ ...take, saved: true });
        setRecState("idle");
        setVoMsg("Voice-over saved — your pupil can hear it on this swing.");
      } else {
        setVoMsg(res.error ?? "Could not save the voice-over.");
      }
    } catch (err) {
      setVoMsg(err instanceof Error ? err.message : "Could not save the voice-over.");
    } finally {
      setVoSaving(false);
    }
  }

  function onDiscardTake() {
    if (!take || take.saved) return;
    URL.revokeObjectURL(take.blobUrl);
    setTake(null);
    setRecState("idle");
    setVoPlaying(false);
    setVoTime(0);
  }

  async function onDeleteVoiceover() {
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setDeleteArmed(false);
    setVoSaving(true);
    setVoMsg("");
    try {
      const res = await deleteVoiceover(swingId);
      if (res.ok) {
        if (take) URL.revokeObjectURL(take.blobUrl);
        setTake(null);
        setSavedVo(null);
        setVoPlaying(false);
        setVoTime(0);
        setVoMsg("Voice-over removed.");
      } else {
        setVoMsg(res.error ?? "Could not remove the voice-over.");
      }
    } catch (err) {
      setVoMsg(err instanceof Error ? err.message : "Could not remove the voice-over.");
    } finally {
      setVoSaving(false);
    }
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
        {/* Fullscreen is a CSS overlay, not the native video
            player: the native player hides the canvas, so drawing
            in it would be impossible. The overlay is a fixed flex
            column: the video area takes whatever height is left
            above the toolbar, and the video box inside is sized
            by JS fit math to the video's real aspect (see
            fitFullscreen) — a portrait swing fills a portrait
            phone instead of shrinking into a 16:9 strip, a
            landscape swing keeps behaving as it does now. dvh,
            not vh, for the fit: Safari's toolbar showing and
            hiding changes what vh means, which can make the
            canvas jump mid-draw. The canvas lives inside the
            video box, so the drawing always lines up with the
            picture — normal size or full screen — and the box
            carries a zoom transform in fullscreen, so the video
            and the drawing scale together. */}
        <div
          className={
            fullscreen
              ? "fixed inset-0 z-50 flex flex-col bg-black"
              : "contents"
          }
        >
          <div
            ref={fsAreaRef}
            onPointerDown={onAreaPointerDown}
            onPointerMove={onAreaPointerMove}
            onPointerUp={onAreaPointerUp}
            onPointerCancel={onAreaPointerCancel}
            className={
              fullscreen
                ? "relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden"
                : "contents"
            }
          >
            <div
              ref={wrapRef}
              className={`relative ${fullscreen ? "" : "w-full"}`}
              style={
                fullscreen
                  ? {
                      // Before the first fit measurement, fall
                      // back to width + aspect (max-height keeps
                      // it inside the area) so the first frame is
                      // already about right.
                      ...(fsBox
                        ? { width: fsBox.w, height: fsBox.h }
                        : {
                            width: "100%",
                            aspectRatio: videoAspect ?? 16 / 9,
                            maxHeight: "100%",
                          }),
                      transform:
                        zoom !== 1 || pan.x !== 0 || pan.y !== 0
                          ? `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
                          : undefined,
                      transformOrigin: "center center",
                    }
                  : { aspectRatio: videoAspect ?? 16 / 9 }
              }
            >
            {videoUrl ? (
              <video
                ref={videoRef}
                src={videoUrl}
                controls={!drawMode && !voPlaying}
                playsInline
                preload="auto"
                aria-label={`Swing video: ${title}`}
                onLoadedMetadata={onVideoMetadata}
                onDurationChange={onDurationChange}
                onTimeUpdate={(e) => {
                  setScrub(e.currentTarget.currentTime);
                  lastVideoTimeRef.current = e.currentTarget.currentTime;
                }}
                onPlay={() => {
                  setIsPlaying(true);
                  recVideoEvent(true);
                }}
                onPause={() => {
                  setIsPlaying(false);
                  recVideoEvent(false);
                }}
                onSeeked={recVideoSeek}
                onEnded={() => {
                  setIsPlaying(false);
                  recVideoEvent(false);
                }}
                className="h-full w-full bg-black object-contain"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-slate-50 px-4 text-center">
                <p className="font-display text-lg text-masters-800">No video here yet</p>
                <p className="text-sm text-slate-500">
                  This swing was recorded without a video file.
                </p>
              </div>
            )}
            {canvasVisible && videoUrl ? (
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
            {strokes.length > 0 && !toolsOpen && !videoToolsLocked && !fullscreen ? (
              <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white">
                ✎ Coach&apos;s drawing on this swing — open Video tools to see it
              </span>
            ) : null}
            {videoUrl && !fullscreen ? (
              isCoach && !videoToolsLocked ? (
                // One-tap annotate: opens the overlay, pauses on
                // the frame and switches drawing on. Pupils keep
                // the plain Full screen button below.
                <button
                  type="button"
                  aria-label="Annotate full screen"
                  onClick={openAnnotate}
                  className="absolute right-2 top-2 z-10 min-h-11 rounded-full bg-amber-400 px-4 py-2.5 text-sm font-bold text-stone-900 shadow-lg"
                >
                  ✎ Annotate
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Watch full screen"
                  onClick={() => setFullscreen(true)}
                  className="absolute right-2 top-2 z-10 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white"
                >
                  ⛶ Full screen
                </button>
              )
            ) : null}
            {/* Hidden audio element for the voice-over. The source is
                set from displayVoUrl (take blob URL, else the saved
                take's signed URL) by the effect above. */}
            <audio
              ref={audioRef}
              preload="metadata"
              aria-label={`Coach's voice-over for ${title}`}
              onTimeUpdate={onAudioTimeUpdate}
              onEnded={onAudioEnded}
              className="hidden"
            />
          </div>
          </div>
          {fullscreen && isPortraitPhone && !rotateDismissed ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
              <p className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm font-semibold text-white">
                Rotate your phone for a bigger picture
                <button
                  type="button"
                  aria-label="Dismiss the rotate hint"
                  onClick={() => setRotateDismissed(true)}
                  className="rounded-full border border-white/40 px-2.5 py-1 text-xs font-bold text-white"
                >
                  ✕
                </button>
              </p>
            </div>
          ) : null}
          {fullscreen ? (
            <div className="shrink-0 bg-black/70 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
              {videoUrl && duration > 0 && !videoToolsLocked ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Previous frame"
                    disabled={voPlaying || recState === "recording"}
                    onClick={() => stepFrame(-1)}
                    className="min-h-11 min-w-11 shrink-0 rounded-full border border-white/40 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                  >
                    ‹
                  </button>
                  <input
                    type="range"
                    aria-label="Scrub through the swing video"
                    min={0}
                    max={duration}
                    step={0.01}
                    value={Math.min(displayScrub, duration)}
                    disabled={voPlaying}
                    onChange={(e) => onScrubInput(Number(e.target.value))}
                    onPointerDown={beginScrub}
                    onPointerUp={endScrub}
                    onPointerCancel={endScrub}
                    onBlur={endScrub}
                    className="h-11 min-w-0 flex-1 accent-amber-400"
                  />
                  <button
                    type="button"
                    aria-label="Next frame"
                    disabled={voPlaying || recState === "recording"}
                    onClick={() => stepFrame(1)}
                    className="min-h-11 min-w-11 shrink-0 rounded-full border border-white/40 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                  >
                    ›
                  </button>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {isCoach ? drawControls(true) : null}
                {/* Zoom — pinch, or these buttons. The transform
                    scales the video and the canvas together, so
                    the drawing stays lined up while zoomed. */}
                <div className="flex items-center gap-1" role="group" aria-label="Zoom controls">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={zoom <= 1}
                    onClick={() => zoomStep(1 / 1.25)}
                    className="min-h-11 min-w-11 rounded-full border border-white/40 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                  >
                    −
                  </button>
                  <span className="min-w-14 text-center text-sm font-semibold text-white" aria-live="polite">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={zoom >= 4}
                    onClick={() => zoomStep(1.25)}
                    className="min-h-11 min-w-11 rounded-full border border-white/40 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
                    onClick={resetZoom}
                    className="min-h-11 rounded-full border border-white/40 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Reset
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setFullscreen(false)}
                  className="min-h-11 rounded-full border border-white/40 px-4 py-2.5 text-sm font-semibold text-white"
                >
                  ✕ Exit full screen
                </button>
                {saveMsg ? (
                  <span className="text-xs font-medium text-emerald-300">{saveMsg}</span>
                ) : null}
              </div>
            </div>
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
        {/* Coach's voice-over — coach feedback, so it sits above
            the Video tools toggle and outside the Free locked area:
            every pupil hears it, on any tier. */}
        {displayVoData && displayVoUrl ? (
          <div className="mb-2.5 rounded-xl bg-masters-50 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={voPlaying}
                onClick={() => void (voPlaying ? pauseVoiceover() : playVoiceover())}
                className="shrink-0 rounded-full bg-masters-700 px-3 py-1 text-sm font-semibold text-white"
              >
                {voPlaying ? "⏸ Pause voice-over" : "▶ Voice-over"}
              </button>
              <input
                type="range"
                aria-label="Scrub through the voice-over"
                min={0}
                max={displayVoData.duration}
                step={0.1}
                value={Math.min(voTime, displayVoData.duration)}
                onChange={(e) => onVoiceoverSeek(Number(e.target.value))}
                className="min-w-24 flex-1 accent-emerald-700"
              />
              <span className="shrink-0 text-xs text-slate-500">
                {formatVoiceoverTime(voTime)} / {formatVoiceoverTime(displayVoData.duration)}
              </span>
              {take && !take.saved ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                  New take — not saved yet
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Your coach talks you through the swing as it plays — the
              video holds on a frame while they explain it.
            </p>
            {playMsg ? (
              <p className="mt-1 text-xs font-medium text-red-700">{playMsg}</p>
            ) : null}
          </div>
        ) : savedVo && !take ? (
          <p className="mb-2.5 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
            A voice-over was saved on this swing but its audio could not
            be loaded. Try reloading the page.
          </p>
        ) : null}

        {videoToolsLocked ? (
          <p className="rounded-xl bg-azalea-100 px-3 py-2 text-sm text-azalea-800">
            Video tools — drawing, slow-motion scrub and side-by-side
            comparison — are part of Paid (£14.99/month). On Free you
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
                        disabled={voPlaying || recState === "recording"}
                        onClick={() => setRate(r)}
                        className={`rounded-full px-3 py-1 text-sm font-bold disabled:opacity-50 ${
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
                        ? `${displayScrub.toFixed(1)}s / ${duration.toFixed(1)}s — drag to scrub frame by frame`
                        : "Loading video length…"}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Previous frame"
                      disabled={duration <= 0 || voPlaying || recState === "recording"}
                      onClick={() => stepFrame(-1)}
                      className="min-h-11 min-w-11 shrink-0 rounded-full border border-slate-300 px-3 py-2.5 text-sm font-bold text-slate-800 disabled:opacity-50"
                    >
                      ‹
                    </button>
                    <input
                      type="range"
                      aria-label="Scrub through the swing video"
                      min={0}
                      max={duration || 0}
                      step={0.01}
                      value={Math.min(displayScrub, duration || 0)}
                      disabled={duration <= 0 || voPlaying}
                      onChange={(e) => onScrubInput(Number(e.target.value))}
                      onPointerDown={beginScrub}
                      onPointerUp={endScrub}
                      onPointerCancel={endScrub}
                      onBlur={endScrub}
                      className="min-w-0 flex-1 accent-sky-600"
                    />
                    <button
                      type="button"
                      aria-label="Next frame"
                      disabled={duration <= 0 || voPlaying || recState === "recording"}
                      onClick={() => stepFrame(1)}
                      className="min-h-11 min-w-11 shrink-0 rounded-full border border-slate-300 px-3 py-2.5 text-sm font-bold text-slate-800 disabled:opacity-50"
                    >
                      ›
                    </button>
                  </div>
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
                  {drawControls()}
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Pick a tool — freehand, line, circle, rectangle or
                    arrow — then drag on the video to draw it. Pause
                    the video where you want it first. Tap Annotate
                    on the video to open it full screen and start
                    drawing on the big picture on your phone. The
                    pupil sees exactly what you saved, and a saved
                    drawing keeps this video safe from the
                    6-month tidy-up.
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
              <p className="text-xs font-bold tracking-wide text-slate-500">VOICE-OVER</p>
              {isCoach ? (
                videoUrl ? (
                  <>
                    {recState === "idle" && !take ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void startRecording()}
                          className="rounded-full bg-masters-700 px-3 py-1 text-sm font-semibold text-white"
                        >
                          🎙 Record voice-over
                        </button>
                        <span className="text-xs text-slate-500">
                          Talk over the swing as it plays — up to 2
                          minutes. Pause the video to talk over a frozen
                          frame; keep talking past the end and it holds
                          the last frame.
                        </span>
                      </div>
                    ) : null}
                    {recState === "recording" ? (
                      <div className="mt-1.5 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-red-700">
                            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
                            Recording {formatVoiceoverTime(recElapsed)} / 2:00
                          </span>
                          <div
                            className="h-2 w-32 overflow-hidden rounded bg-slate-200"
                            aria-label="Microphone level"
                          >
                            <div
                              className="h-full rounded bg-emerald-500"
                              style={{ width: `${Math.round(micLevel * 100)}%` }}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => void stopRecording()}
                            className="rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white"
                          >
                            ■ Stop
                          </button>
                        </div>
                        <p className="text-xs text-slate-500">
                          The video is playing at the speed you picked.
                          Pause it any time to talk over a frozen frame,
                          then play on. It stops by itself at 2 minutes.
                        </p>
                      </div>
                    ) : null}
                    {recState === "uploading" ? (
                      <p className="mt-1.5 text-sm text-slate-500">Uploading your take…</p>
                    ) : null}
                    {recState === "take" && take && !take.saved ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <p className="text-sm text-slate-700">
                          Take recorded ({formatVoiceoverTime(take.data.duration)}) —
                          listen above, then save it or record again.
                        </p>
                        <button
                          type="button"
                          disabled={voSaving}
                          onClick={() => void onSaveTake()}
                          className="rounded-full bg-masters-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {voSaving ? "Saving…" : "Save voice-over"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void startRecording()}
                          className="rounded-full border border-slate-300 px-3 py-1 text-sm font-medium text-slate-800"
                        >
                          Record again
                        </button>
                        <button
                          type="button"
                          onClick={onDiscardTake}
                          className="rounded-full border border-slate-300 px-3 py-1 text-sm font-medium text-slate-800"
                        >
                          Discard
                        </button>
                      </div>
                    ) : null}
                    {take?.saved ? (
                      <p className="mt-1.5 text-sm font-medium text-emerald-700">
                        Voice-over saved — your pupil can hear it on this swing.
                      </p>
                    ) : null}
                    {savedVo && !take ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={voSaving}
                          onClick={() => void onDeleteVoiceover()}
                          className="rounded-full border border-slate-300 px-3 py-1 text-sm font-medium text-slate-800 disabled:opacity-50"
                        >
                          {deleteArmed ? "Tap again to remove it" : "Remove voice-over"}
                        </button>
                      </div>
                    ) : null}
                    {recError ? (
                      <p className="mt-1.5 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                        {recError}
                      </p>
                    ) : null}
                    {voMsg && !take?.saved ? (
                      <p className="mt-1.5 text-sm font-medium text-emerald-700">{voMsg}</p>
                    ) : null}
                  </>
                ) : (
                  <p className="mt-1 text-sm text-slate-500">
                    Voice-overs work on uploaded swing videos — this swing has no video file.
                  </p>
                )
              ) : (
                <p className="mt-1 text-sm text-slate-600">
                  {displayVoData
                    ? "Your coach has talked you through this swing — press play on the voice-over above."
                    : "No voice-over on this swing yet. When your coach records one, it appears above."}
                </p>
              )}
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
