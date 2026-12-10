"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  getPupilPhotoUploadUrl,
  savePupilPhoto,
  removePupilPhoto,
} from "@/app/actions-profile";

/**
 * Pupil profile photo picker (Pupil Profile → Profile photo).
 * Mirrors the coach photo picker (photo-upload-form.tsx): uploads
 * straight to Supabase Storage via a signed URL minted by
 * getPupilPhotoUploadUrl — the same signed-upload pattern as the
 * swing upload — then savePupilPhoto stores the storage path on
 * the pupil's profile. Re-uploading replaces the photo: the path
 * is stable per pupil, so the stored value never changes.
 *
 * Private, unlike the coach photo: the file lives in the
 * swing-videos bucket under "pupil-photos/<pupil_id>/..." and
 * photoUrl here is a 1-hour signed URL minted server-side, so the
 * photo is visible to the pupil and their coach only — never on
 * public pages. No cropping in v1: the photo is shown with
 * object-cover in a circle, so any reasonable photo works.
 */
export default function PupilPhotoUploadForm({
  photoUrl,
  name,
}: {
  /** Signed view URL minted server-side, or null when no photo. */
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
      const { token, path } = await getPupilPhotoUploadUrl({
        fileName: file.name,
        mime: file.type || "image/jpeg",
        sizeBytes: file.size,
      });
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from("swing-videos")
        .uploadToSignedUrl(path, token, file, {
          contentType: file.type || "image/jpeg",
          upsert: true,
        });
      if (uploadError) throw new Error(uploadError.message);
      const result = await savePupilPhoto(path);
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
      const result = await removePupilPhoto();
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
          {name.trim().charAt(0).toUpperCase() || "P"}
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
          JPG, PNG or WebP, max 5 MB. This photo shows on your
          profile and to your coach — nowhere public.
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
