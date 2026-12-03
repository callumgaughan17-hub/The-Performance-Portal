"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  getCoachPhotoUploadUrl,
  saveCoachPhoto,
  removeCoachPhoto,
} from "@/app/actions-settings";

/**
 * Coach profile photo picker (Coach Settings → Public profile).
 * Uploads straight to Supabase Storage via a signed URL minted by
 * getCoachPhotoUploadUrl — the same signed-upload pattern as the
 * swing upload (actions-stage2.ts) — then saveCoachPhoto stores
 * the public URL on the coach's profile. Re-uploading replaces
 * the photo: the path is stable per coach, so the public URL
 * never changes. No cropping in v1: the photo is shown with
 * object-cover in a circle, so any reasonable photo works.
 */
export default function PhotoUploadForm({
  photoUrl,
  name,
}: {
  photoUrl: string | null;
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
      setError("Choose a JPG, PNG or WebP photo.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("That photo is over 5 MB — pick a smaller one.");
      return;
    }
    setBusy(true);
    try {
      const { token, path } = await getCoachPhotoUploadUrl({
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
      const result = await saveCoachPhoto(path);
      if (!result.ok) {
        throw new Error(result.error ?? "Could not save the photo.");
      }
      setStatus("Photo saved.");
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
      const result = await removeCoachPhoto();
      if (!result.ok) {
        throw new Error(result.error ?? "Could not remove the photo.");
      }
      setStatus("Photo removed.");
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
      {photoUrl ? (
        <img
          src={photoUrl}
          alt="Your profile photo"
          className="h-20 w-20 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-teal-600 text-3xl font-bold text-white">
          {name.trim().charAt(0).toUpperCase() || "C"}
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
            {photoUrl ? "Change photo" : "Upload photo"}
          </button>
          {photoUrl ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void onRemove()}
            >
              Remove photo
            </button>
          ) : null}
        </div>
        <p className="text-xs text-slate-500">
          JPG, PNG or WebP, max 5 MB. This photo shows on your public
          coach page and to your pupils.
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
