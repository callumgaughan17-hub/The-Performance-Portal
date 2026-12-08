"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  getCoachLogoUploadUrl,
  saveCoachLogo,
  removeCoachLogo,
} from "@/app/actions-settings";

/**
 * Coach brand logo picker (Coach Settings → Public profile).
 * Uploads straight to Supabase Storage via a signed URL minted by
 * getCoachLogoUploadUrl — the same signed-upload pattern as the
 * profile photo (photo-upload-form.tsx) — then saveCoachLogo stores
 * the public URL on the coach's profile. Re-uploading replaces the
 * logo: the path is stable per coach, so the public URL never
 * changes. The logo then shows on the coach's public page and
 * directory card as a partnership lockup: TPP badge × their logo,
 * in the logo's own colours (the site does NOT recolour it gold).
 * A PNG with a transparent background works best. No cropping in
 * v1: the logo is shown with object-contain at a fixed height, so
 * any reasonable logo works.
 */
export default function LogoUploadForm({
  logoUrl,
  name,
}: {
  logoUrl: string | null;
  name: string;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setStatus(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPG, PNG or WebP logo.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("That logo is over 5 MB — pick a smaller one.");
      return;
    }
    setBusy(true);
    try {
      const { token, path } = await getCoachLogoUploadUrl({
        fileName: file.name,
        mime: file.type || "image/jpeg",
        sizeBytes: file.size,
      });
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from("coach-photos")
        .uploadToSignedUrl(path, token, file, {
          contentType: file.type || "image/jpeg",
          upsert: true,
        });
      if (uploadError) throw new Error(uploadError.message);
      const result = await saveCoachLogo(path);
      if (!result.ok) {
        throw new Error(result.error ?? "Could not save the logo.");
      }
      setStatus("Logo saved.");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Upload failed. Try again.",
      );
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function onRemove() {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const result = await removeCoachLogo();
      if (!result.ok) {
        throw new Error(result.error ?? "Could not remove the logo.");
      }
      setStatus("Logo removed.");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Remove failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-start gap-4">
      {logoUrl ? (
        <img
          src={logoUrl}
          alt="Your logo"
          className="h-16 w-auto max-w-40 shrink-0 rounded-lg object-contain"
        />
      ) : (
        <span className="flex h-16 w-28 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 px-2 text-center text-xs font-semibold text-slate-400">
          No logo yet
        </span>
      )}
      <div className="space-y-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => void onPick(e.target.files?.[0])}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {logoUrl ? "Change logo" : "Upload logo"}
          </button>
          {logoUrl ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void onRemove()}
            >
              Remove logo
            </button>
          ) : null}
        </div>
        <p className="text-xs text-slate-500">
          JPG, PNG or WebP, max 5 MB. Your logo shows on your public
          coach page and Find your coach card as a partnership lockup
          with the TPP badge — TPP × your logo. A PNG with a
          transparent background works best.
        </p>
        {error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {status ? (
          <p className="text-sm font-semibold text-green-700">{status}</p>
        ) : null}
      </div>
    </div>
  );
}
