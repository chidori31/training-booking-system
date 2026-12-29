import type { BookingStatus, Prisma, PrismaClient, Workout } from "@prisma/client";
import { z } from "zod";

const workoutId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const bookingRequest = z.union([
  z.object({ workoutId, action: z.literal("join") }),
  z.object({
    workoutId,
    action: z.enum(["confirm", "cancel", "leave"]),
    bookingId: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.int32()),
  }),
]);

export type Change = z.infer<typeof bookingRequest>;
export type Outcome =
  | "reserved" | "waiting" | "confirmed" | "cancelled" | "left"
  | "changed" | "closed" | "unavailable";

// Called only while holding the lock for this workout. Newcomers cannot skip
// the line. An id is allocated after acquiring the lock, so it breaks ties
// even when two transactions started at the same time.
async function fillSeats(tx: Prisma.TransactionClient, id: string, capacity: number) {
  const occupied = await tx.booking.count({
    where: { workoutId: id, status: { in: ["RESERVED", "CONFIRMED"] } },
  });
  const free = capacity - occupied;
  if (free <= 0) return 0;

  const next = await tx.booking.findMany({
    where: { workoutId: id, status: "WAITLISTED", user: { isBlocked: false } },
    orderBy: { id: "asc" },
    take: free,
    select: { id: true },
  });
  if (next.length) {
    await tx.booking.updateMany({
      where: { id: { in: next.map((row) => row.id) } },
      data: { status: "RESERVED" },
    });
  }
  return free - next.length;
}

export async function changeBooking(
  db: PrismaClient,
  userId: string,
  request: Change,
): Promise<Outcome> {
  const { workoutId, action } = request;
  return db.$transaction(async (tx): Promise<Outcome> => {
    const [workout] = await tx.$queryRaw<{ capacity: number }[]>`
      SELECT capacity FROM "Workout" WHERE id = ${workoutId} FOR UPDATE
    `;
    if (!workout) return "closed";

    // Read the time after a possible lock wait, not at transaction start.
    const [access] = await tx.$queryRaw<{ open: boolean }[]>`
      SELECT w."startsAt" > clock_timestamp() AS open
      FROM "Workout" w JOIN "User" u ON u.id = ${userId}
      WHERE w.id = ${workoutId} AND NOT u."isBlocked"
    `;
    if (!access) return "unavailable";
    if (!access.open) return "closed";

    const current = await tx.booking.findUnique({
      where: { workoutId_userId: { workoutId, userId } },
      select: { id: true, status: true },
    });

    if (action === "join") {
      if (current) return "changed";
      const available = await fillSeats(tx, workoutId, workout.capacity);
      await tx.booking.create({
        data: { workoutId, userId, status: available ? "RESERVED" : "WAITLISTED" },
      });
      return available ? "reserved" : "waiting";
    }

    // A previous tab must not cancel a new reservation or a just-promoted seat.
    if (!current || current.id !== request.bookingId) return "changed";
    const waiting = current.status === "WAITLISTED";
    if (action === "confirm") {
      if (current.status !== "RESERVED") return "changed";
      await tx.booking.update({ where: { id: current.id }, data: { status: "CONFIRMED" } });
      return "confirmed";
    }
    if ((action === "leave") !== waiting) return "changed";
    await tx.booking.delete({ where: { id: current.id } });
    if (waiting) return "left";
    await fillSeats(tx, workoutId, workout.capacity);
    return "cancelled";
  }, { isolationLevel: "ReadCommitted" });
}

export type ScheduleItem = Workout & {
  bookingId: number | null;
  status: BookingStatus | null;
  occupied: number;
  waiting: number;
  position: number | null;
};

// A single snapshot for counts, queue position and the viewer's reservation.
// No other attendee's identifier or personal data leaves PostgreSQL.
export function upcomingWorkouts(db: PrismaClient, userId: string) {
  return db.$queryRaw<ScheduleItem[]>`
    SELECT w.id, w.title, w."startsAt", w."durationMinutes", w.capacity,
           mine.id AS "bookingId", mine.status,
           count(*) FILTER (WHERE b.status IN ('RESERVED', 'CONFIRMED'))::int AS occupied,
           count(*) FILTER (WHERE b.status = 'WAITLISTED' AND NOT u."isBlocked")::int AS waiting,
           CASE WHEN mine.status = 'WAITLISTED' THEN
             count(*) FILTER (WHERE b.status = 'WAITLISTED'
               AND NOT u."isBlocked" AND b.id <= mine.id)::int
           END AS position
    FROM "Workout" w
    LEFT JOIN "Booking" mine ON mine."workoutId" = w.id AND mine."userId" = ${userId}
    LEFT JOIN "Booking" b ON b."workoutId" = w.id
    LEFT JOIN "User" u ON u.id = b."userId"
    WHERE w."startsAt" > statement_timestamp()
    GROUP BY w.id, mine.id
    ORDER BY w."startsAt", w.id
  `;
}
