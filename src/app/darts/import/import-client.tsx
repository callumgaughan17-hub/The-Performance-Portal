"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IMPORT_CSV_TEMPLATE,
  IMPORT_FIELDS,
  IMPORT_FORMATS,
  autoDetectMapping,
  csvRowToInput,
  emptyImportInput,
  parseCsv,
  parseScreenshotText,
  type CsvTable,
  type ImportField,
  type ImportMatchInput,
} from "@/lib/darts-import";
import { saveImportedMatch, saveImportedMatches } from "./actions";

/**
 * Darts imports — Stage 5. Three routes, one confirm form:
 *  - CSV upload with column mapping (Scolia / Darts Orakel /
 *    spreadsheet exports)
 *  - Screenshot (Dartsmind / DartCounter) with on-device OCR
 *    prefill — tesseract.js is lazy-loaded on this page only,
 *    the image never leaves the phone and is never stored
 *  - Manual entry
 * OCR only prefills; every field is confirmed by the player
 * before anything saves.
 */

type Route = "csv" | "screenshot" | "manual";
type ScreenshotSource = "dartsmind" | "dartcounter";

/* Form state is strings; converted to ImportMatchInput on save. */
type FormState = Record<string, string>;

function inputToForm(input: ImportMatchInput): FormState {
  const form: FormState = {};
  for (const [key, value] of Object.entries(input)) {
    form[key] = value == null ? "" : String(value);
  }
  return form;
}

function formToInput(form: FormState): ImportMatchInput {
  const num = (key: string) => {
    const value = Number(form[key]);
    return form[key]?.trim() && Number.isFinite(value) ? value : null;
  };
  const int = (key: string) => {
    const value = num(key);
    return value == null ? null : Math.round(value);
  };
  return {
    playedAt: form.playedAt?.trim() || null,
    opponentName: form.opponentName?.trim() || null,
    format: form.format || "best_of_5_legs",
    legsWon: int("legsWon") ?? 0,
    legsLost: int("legsLost") ?? 0,
    average: num("average"),
    first9Average: num("first9Average"),
    dartsThrown: int("dartsThrown"),
    scored: int("scored"),
    highestCheckout: int("highestCheckout"),
    oneEighties: int("oneEighties"),
    tonFortyPlus: int("tonFortyPlus"),
    tonPlus: int("tonPlus"),
  };
}

const NUMBER_FIELDS: { key: string; label: string; step?: string }[] = [
  { key: "legsWon", label: "Legs won" },
  { key: "legsLost", label: "Legs lost" },
  { key: "average", label: "3-dart average", step: "0.01" },
  { key: "first9Average", label: "First-9 average", step: "0.01" },
  { key: "dartsThrown", label: "Darts thrown (match total)" },
  { key: "highestCheckout", label: "Highest checkout" },
  { key: "oneEighties", label: "180s" },
  { key: "tonFortyPlus", label: "140+ visits" },
  { key: "tonPlus", label: "100+ visits" },
];

function ConfirmForm({
  form,
  setForm,
  prefilled,
}: {
  form: FormState;
  setForm: (form: FormState) => void;
  prefilled: Set<string>;
}) {
  const set = (key: string, value: string) =>
    setForm({ ...form, [key]: value });
  const hint = (key: string) =>
    prefilled.has(key) ? (
      <span className="ml-2 text-[11px] font-semibold text-gold-bright">
        read from screenshot — check it
      </span>
    ) : null;
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="block">
        <span className="label text-white/85">Date</span>
        <input
          type="date"
          className="input"
          value={form.playedAt ?? ""}
          onChange={(e) => set("playedAt", e.target.value)}
        />
      </label>
      <label className="block">
        <span className="label text-white/85">Opponent</span>
        <input
          className="input"
          value={form.opponentName ?? ""}
          onChange={(e) => set("opponentName", e.target.value)}
          placeholder="e.g. DartBot 65"
          maxLength={60}
        />
      </label>
      <label className="col-span-2 block">
        <span className="label text-white/85">Format</span>
        <select
          className="input"
          value={form.format ?? "best_of_5_legs"}
          onChange={(e) => set("format", e.target.value)}
        >
          {IMPORT_FORMATS.map((format) => (
            <option key={format.value} value={format.value}>
              {format.label}
            </option>
          ))}
        </select>
      </label>
      {NUMBER_FIELDS.map((field) => (
        <label key={field.key} className="block">
          <span className="label text-white/85">
            {field.label}
            {hint(field.key)}
          </span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step={field.step ?? "1"}
            className="input"
            value={form[field.key] ?? ""}
            onChange={(e) => set(field.key, e.target.value)}
          />
        </label>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Screenshot OCR — canvas preprocessing + lazy tesseract.js.          */
/* Dartsmind's saved-game image is very tall with the leg stats at     */
/* the top, so OCR runs on the full image AND a greyscale 2x top      */
/* crop; DartCounter reads fine full-frame. Tested against real        */
/* screenshots 12 Dec 2026 (see lib/darts-import.ts).                  */
/* ------------------------------------------------------------------ */

async function ocrScreenshot(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const render = (
    sourceY: number,
    sourceHeight: number,
    targetWidth: number,
  ): HTMLCanvasElement => {
    const scale = targetWidth / bitmap.width;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unavailable");
    ctx.filter = "grayscale(1) contrast(1.15)";
    ctx.drawImage(
      bitmap,
      0,
      sourceY,
      bitmap.width,
      sourceHeight,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return canvas;
  };
  const full = render(0, bitmap.height, Math.min(1600, bitmap.width));
  const topCrop = render(
    0,
    Math.round(bitmap.height * 0.22),
    Math.min(2400, bitmap.width * 2),
  );
  bitmap.close();

  const Tesseract = (await import("tesseract.js")).default;
  const worker = await Tesseract.createWorker("eng");
  try {
    const top = await worker.recognize(topCrop);
    const whole = await worker.recognize(full);
    return `${top.data.text}\n${whole.data.text}`;
  } finally {
    await worker.terminate();
  }
}

export default function ImportClient() {
  const router = useRouter();
  const [route, setRoute] = useState<Route>("screenshot");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /* Screenshot / manual shared confirm form */
  const [source, setSource] = useState<ScreenshotSource>("dartsmind");
  const [form, setForm] = useState<FormState>(() =>
    inputToForm(emptyImportInput()),
  );
  const [prefilled, setPrefilled] = useState<Set<string>>(new Set());
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [ocrState, setOcrState] = useState<
    "idle" | "reading" | "done" | "failed"
  >("idle");
  const imageInputRef = useRef<HTMLInputElement>(null);

  /* CSV state */
  const [csv, setCsv] = useState<CsvTable | null>(null);
  const [csvName, setCsvName] = useState("");
  const [mapping, setMapping] = useState<Record<ImportField, number> | null>(
    null,
  );
  const csvInputRef = useRef<HTMLInputElement>(null);

  const csvInputs = useMemo(
    () =>
      csv && mapping
        ? csv.rows.map((row) => csvRowToInput(row, mapping))
        : [],
    [csv, mapping],
  );

  function resetMessages() {
    setError(null);
    setNotice(null);
  }

  async function onScreenshot(file: File) {
    resetMessages();
    setPrefilled(new Set());
    setImageUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return URL.createObjectURL(file);
    });
    setOcrState("reading");
    try {
      const text = await ocrScreenshot(file);
      const found = parseScreenshotText(text, source);
      const keys = Object.keys(found);
      if (keys.length === 0) {
        setOcrState("failed");
        return;
      }
      setForm((previous) => {
        const next = { ...previous };
        for (const [key, value] of Object.entries(found)) {
          next[key] = String(value);
        }
        return next;
      });
      setPrefilled(new Set(keys));
      setOcrState("done");
    } catch {
      setOcrState("failed");
    }
  }

  async function onCsv(file: File) {
    resetMessages();
    try {
      const table = parseCsv(await file.text());
      if (table.headers.length === 0 || table.rows.length === 0) {
        setError("That file doesn't look like a CSV with a header row and data.");
        return;
      }
      setCsv(table);
      setCsvName(file.name);
      setMapping(autoDetectMapping(table.headers));
    } catch {
      setError("That file couldn't be read — try exporting the CSV again.");
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(
      new Blob([IMPORT_CSV_TEMPLATE], { type: "text/csv" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "tpp-darts-import-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function saveSingle() {
    resetMessages();
    startTransition(async () => {
      const result = await saveImportedMatch({
        source: route === "manual" ? "manual" : source,
        match: formToInput(form),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNotice("Match saved — it's in your dashboard and stats.");
      setForm(inputToForm(emptyImportInput()));
      setPrefilled(new Set());
      router.refresh();
    });
  }

  function saveCsv() {
    if (!csv) return;
    resetMessages();
    startTransition(async () => {
      const result = await saveImportedMatches({
        rows: csv.rows.map((row, index) => ({
          match: csvInputs[index],
          raw: Object.fromEntries(
            csv.headers.map((header, i) => [header, row[i] ?? ""]),
          ),
        })),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNotice(
        `${result.saved} match${result.saved === 1 ? "" : "es"} imported — they're in your dashboard and stats.`,
      );
      setCsv(null);
      setMapping(null);
      router.refresh();
    });
  }

  const routeTabs: { route: Route; label: string }[] = [
    { route: "screenshot", label: "Screenshot" },
    { route: "csv", label: "CSV file" },
    { route: "manual", label: "Manual entry" },
  ];

  return (
    <div className="space-y-5">
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-2xl font-bold text-white">
          Import matches
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Bring legs in from the systems you already play on.{" "}
          <strong className="text-white">Dartsmind</strong> and{" "}
          <strong className="text-white">DartCounter</strong> (including{" "}
          <strong className="text-white">Target Omni</strong>, which scores
          into DartCounter) come in by screenshot.{" "}
          <strong className="text-white">Scolia</strong> and{" "}
          <strong className="text-white">Darts Orakel</strong> (including{" "}
          <strong className="text-white">Unicorn SEER</strong>, which runs
          on the Orakel app) come in by CSV export — or use the template
          for your own spreadsheet. Nothing saves until you confirm it.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {routeTabs.map((tab) => (
            <button
              key={tab.route}
              type="button"
              onClick={() => {
                setRoute(tab.route);
                resetMessages();
              }}
              className={
                route === tab.route
                  ? "badge bg-gold-bright text-[#052e16]"
                  : "badge bg-white/15 text-white"
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {error ? (
        <p className="card border-red-300 bg-red-50 text-sm font-semibold text-red-800">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="card border-emerald-300 bg-emerald-50 text-sm font-semibold text-emerald-900">
          {notice}{" "}
          <Link href="/darts/stats" className="underline">
            See your stats
          </Link>
        </p>
      ) : null}

      {route === "csv" ? (
        <section className="card box-dark space-y-4 border-gold/60">
          <div>
            <h3 className="font-display text-xl font-bold text-white">
              CSV import
            </h3>
            <p className="mt-1 text-sm leading-6 text-white/85">
              Export from Scolia or Darts Orakel, or fill in the
              template. Columns are matched automatically — check the
              mapping, preview the rows, then import.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-gold"
              onClick={() => csvInputRef.current?.click()}
            >
              Choose CSV file
            </button>
            <button
              type="button"
              className="badge bg-white/15 px-4 py-2.5 text-white"
              onClick={downloadTemplate}
            >
              Download template
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onCsv(file);
                e.target.value = "";
              }}
            />
          </div>

          {csv && mapping ? (
            <>
              <p className="text-sm text-white/85">
                <strong className="text-white">{csvName}</strong> —{" "}
                {csv.rows.length} row{csv.rows.length === 1 ? "" : "s"},{" "}
                {csv.headers.length} columns.
              </p>
              <div className="grid grid-cols-2 gap-3">
                {IMPORT_FIELDS.map(({ field, label }) => (
                  <label key={field} className="block">
                    <span className="label text-white/85">{label}</span>
                    <select
                      className="input"
                      value={mapping[field]}
                      onChange={(e) =>
                        setMapping({
                          ...mapping,
                          [field]: Number(e.target.value),
                        })
                      }
                    >
                      <option value={-1}>Not in file</option>
                      {csv.headers.map((header, index) => (
                        <option key={index} value={index}>
                          {header || `Column ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              <div className="overflow-x-auto rounded-xl bg-white/10 p-3">
                <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                  Preview (first {Math.min(10, csvInputs.length)} of{" "}
                  {csvInputs.length})
                </p>
                <table className="mt-2 w-full text-left text-xs text-white/90">
                  <thead>
                    <tr className="text-white/60">
                      <th className="py-1 pr-2">Date</th>
                      <th className="py-1 pr-2">Opponent</th>
                      <th className="py-1 pr-2">Legs</th>
                      <th className="py-1 pr-2">Average</th>
                      <th className="py-1 pr-2">Darts</th>
                      <th className="py-1">Checkout</th>
                    </tr>
                  </thead>
                  <tbody>
                    {csvInputs.slice(0, 10).map((input, index) => (
                      <tr key={index} className="border-t border-white/10">
                        <td className="py-1 pr-2">{input.playedAt ?? "—"}</td>
                        <td className="py-1 pr-2">{input.opponentName ?? "—"}</td>
                        <td className="py-1 pr-2">
                          {input.legsWon}–{input.legsLost}
                        </td>
                        <td className="py-1 pr-2">
                          {input.average ?? "—"}
                        </td>
                        <td className="py-1 pr-2">
                          {input.dartsThrown ?? "—"}
                        </td>
                        <td className="py-1">
                          {input.highestCheckout ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                disabled={pending}
                onClick={saveCsv}
                className="btn-gold disabled:opacity-50"
              >
                {pending
                  ? "Importing…"
                  : `Import ${csvInputs.length} match${csvInputs.length === 1 ? "" : "es"}`}
              </button>
            </>
          ) : null}
        </section>
      ) : (
        <section className="card box-dark space-y-4 border-gold/60">
          {route === "screenshot" ? (
            <>
              <div>
                <h3 className="font-display text-xl font-bold text-white">
                  Screenshot import
                </h3>
                <p className="mt-1 text-sm leading-6 text-white/85">
                  Save the game image in Dartsmind, or screenshot the
                  match details in DartCounter, and upload it here.
                  The numbers are read on your phone — the image
                  itself is never uploaded or stored — and you confirm
                  everything before saving.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { value: "dartsmind", label: "Dartsmind" },
                    { value: "dartcounter", label: "DartCounter / Omni" },
                  ] as { value: ScreenshotSource; label: string }[]
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setSource(option.value)}
                    className={
                      source === option.value
                        ? "badge bg-gold-bright text-[#052e16]"
                        : "badge bg-white/15 text-white"
                    }
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn-gold"
                onClick={() => imageInputRef.current?.click()}
              >
                Choose screenshot
              </button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onScreenshot(file);
                  e.target.value = "";
                }}
              />
              {ocrState === "reading" ? (
                <p className="text-sm font-semibold text-gold-bright">
                  Reading the screenshot on your phone…
                </p>
              ) : null}
              {ocrState === "done" ? (
                <p className="text-sm font-semibold text-emerald-300">
                  Numbers read — check the marked fields against the
                  screenshot, fill any gaps, then save.
                </p>
              ) : null}
              {ocrState === "failed" ? (
                <p className="text-sm font-semibold text-white/85">
                  Couldn&apos;t read numbers from that image — no
                  problem, type them in below from the screenshot.
                </p>
              ) : null}
              {imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageUrl}
                  alt="Uploaded match screenshot"
                  className="max-h-96 w-auto rounded-xl border border-gold/60 object-contain"
                />
              ) : null}
            </>
          ) : (
            <div>
              <h3 className="font-display text-xl font-bold text-white">
                Manual entry
              </h3>
              <p className="mt-1 text-sm leading-6 text-white/85">
                A match from anywhere — league night, a friendly, a
                system without an export. Fill in what you know;
                blanks are fine.
              </p>
            </div>
          )}

          <ConfirmForm form={form} setForm={setForm} prefilled={prefilled} />

          <button
            type="button"
            disabled={pending || ocrState === "reading"}
            onClick={saveSingle}
            className="btn-gold disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save match"}
          </button>
        </section>
      )}
    </div>
  );
}
