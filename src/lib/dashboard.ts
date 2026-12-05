/* Helpers for the redesigned dashboards (Dashboard Redesign Mockup).
   Pure functions — no DB access here. */

export function firstName(fullName: string | null, email: string): string {
  const name = (fullName || "").trim();
  if (name) return name.split(/\s+/)[0];
  return email.split("@")[0];
}

export function shortName(fullName: string | null, email: string): string {
  const name = (fullName || "").trim();
  if (!name) return email.split("@")[0];
  const parts = name.split(/\s+/);
  if (parts.length < 2) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export function initials(fullName: string | null, email: string): string {
  const name = (fullName || "").trim();
  if (!name) return email.slice(0, 2).toUpperCase();
  const parts = name.split(/\s+/);
  if (parts.length < 2) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function partOfDay(now: Date): "morning" | "afternoon" | "evening" {
  const h = now.getHours();
  if (h < 12) return "morning";
  if (h < 18) return "afternoon";
  return "evening";
}

/** "Saturday 5 December" */
export function dateLine(now: Date): string {
  return now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** "Tue 9 Dec" */
export function fmtDayShort(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** "Tuesday 9 Dec" */
export function fmtDayLongShort(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
}

/** One decimal, like the mockup: 14.6, 18.0, 10.0 */
export function fmtHandicap(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

export function lessonWhen(
  lessonDate: string,
  startTime: string,
  now: Date,
): { dateLabel: string; rel: string | null } {
  const [y, m, d] = lessonDate.split("-").map(Number);
  const [hh, mm] = startTime.split(":").map(Number);
  const when = new Date(y, m - 1, d, hh, mm);
  const diffMin = Math.round((when.getTime() - now.getTime()) / 60000);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lessonDay = new Date(y, m - 1, d);
  const dayDiff = Math.round(
    (lessonDay.getTime() - today.getTime()) / 86400000,
  );
  let dateLabel: string;
  if (dayDiff === 0) dateLabel = "Today";
  else if (dayDiff === 1) dateLabel = "Tomorrow";
  else dateLabel = fmtDayLongShort(lessonDate);
  let rel: string | null = null;
  if (diffMin >= 0 && diffMin < 60) {
    rel = diffMin <= 1 ? "starting now" : `in ${diffMin} minutes`;
  } else if (diffMin >= 60 && dayDiff === 0) {
    const hours = Math.round(diffMin / 60);
    rel = `in ${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  return { dateLabel, rel };
}

/** "Today · in 55 minutes · 60 min" / "Tomorrow · 60 min" /
    "Tuesday 9 Dec · 60 min" — the mockup's hero sub-line. */
export function lessonSub(
  lessonDate: string,
  startTime: string,
  durationMins: number,
  now: Date,
): string {
  const { dateLabel, rel } = lessonWhen(lessonDate, startTime, now);
  const bits = [dateLabel];
  if (rel) bits.push(rel);
  bits.push(`${durationMins} min`);
  return bits.join(" · ");
}

/** "09:12" today, "Yesterday", "Wed", else "2 Dec" */
export function msgTime(createdAt: string, now: Date): string {
  const d = new Date(createdAt);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const dayDiff = Math.round(
    (startOf(now).getTime() - startOf(d).getTime()) / 86400000,
  );
  if (dayDiff === 0) {
    return d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff > 1 && dayDiff < 7) {
    return d.toLocaleDateString("en-GB", { weekday: "short" });
  }
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
