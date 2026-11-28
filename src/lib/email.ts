/**
 * Stage 3 — email sending via Resend (optional, free tier).
 *
 * No email provider exists in the stack yet, so this is a small
 * sender using Resend's HTTPS API (fetch — no extra dependency).
 * Setup is free: create an account at https://resend.com, add a
 * sender/domain (or use Resend's onboarding address while testing),
 * then set RESEND_API_KEY and EMAIL_FROM in Vercel env vars.
 *
 * When those are NOT set, sendEmail() returns
 * { ok: false, status: "not_configured" } instead of throwing —
 * the caller records the notification as email_status =
 * 'not_configured' and the in-app notification still exists.
 * Nothing is ever sent with invented credentials.
 */

export type EmailResult =
  | { ok: true; status: "sent" }
  | { ok: false; status: "not_configured" | "failed"; error?: string };

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
}): Promise<EmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    return { ok: false, status: "not_configured" };
  }
  if (!input.to || !input.to.includes("@")) {
    return { ok: false, status: "failed", error: "No valid recipient email." };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        text: input.text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return {
        ok: false,
        status: "failed",
        error: `Resend returned ${res.status}: ${detail.slice(0, 200)}`,
      };
    }
    return { ok: true, status: "sent" };
  } catch (e) {
    return {
      ok: false,
      status: "failed",
      error: e instanceof Error ? e.message : "Email send failed.",
    };
  }
}
