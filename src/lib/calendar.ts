import { createHash } from "node:crypto";
import type { PrismaClient, Workout } from "@prisma/client";

type EventData = Pick<Workout, "id" | "title" | "startsAt" | "durationMinutes">;

function utc(date: Date) {
  const value = date.toISOString();
  if (value.length !== 24) throw new RangeError("Expected a four-digit year");
  return value.slice(0, 19).replace(/[-:]/g, "") + "Z";
}

function escapeText(value: string) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\r\n?|\n/g, "\\n");
}

// RFC 5545 section 3.1 counts octets, including the space on a continuation line.
function fold(line: string) {
  let output = "";
  let used = 0;
  for (const point of line) {
    const bytes = Buffer.byteLength(point);
    if (used + bytes > 75) {
      output += "\r\n ";
      used = 1;
    }
    output += point;
    used += bytes;
  }
  return output;
}

export function calendarFile(item: EventData, generatedAt: Date) {
  if (!Number.isSafeInteger(item.durationMinutes) || item.durationMinutes <= 0) {
    throw new RangeError("Invalid workout duration");
  }

  const end = new Date(item.startsAt.getTime() + item.durationMinutes * 60_000);
  // A class keeps its UID on repeated downloads, independent of the member.
  const uid = createHash("sha256").update("training-booking-system\0").update(item.id).digest("hex");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Training//Workout Calendar//RU",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${utc(generatedAt)}`,
    `DTSTART:${utc(item.startsAt)}`,
    `DTEND:${utc(end)}`,
    `SUMMARY:${escapeText(item.title)}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].map(fold).join("\r\n");
}

export async function calendarResponse(
  db: PrismaClient, userId: string | null, workoutId: string | null, now: Date,
) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (!userId) return new Response(null, { status: 401, headers });
  const missing = () => new Response(null, { status: 404, headers });
  if (!workoutId || !/^[A-Za-z0-9_-]{1,64}$/.test(workoutId)) return missing();

  const item = await db.workout.findFirst({
    where: {
      id: workoutId,
      startsAt: { gt: now },
      bookings: { some: { userId, status: "CONFIRMED", user: { isBlocked: false } } },
    },
    select: { id: true, title: true, startsAt: true, durationMinutes: true },
  });
  if (!item) return missing();
  headers.set("Content-Type", "text/calendar; charset=utf-8");
  headers.set("Content-Disposition", `attachment; filename="training-${utc(item.startsAt)}.ics"`);
  return new Response(calendarFile(item, now), { headers });
}
