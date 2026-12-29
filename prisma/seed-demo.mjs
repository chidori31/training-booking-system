import { PrismaClient } from "@prisma/client";

const url = new URL(process.env.DATABASE_URL);
if (process.env.NODE_ENV === "production" ||
    !["localhost", "127.0.0.1", "[::1]", "db"].includes(url.hostname)) {
  throw new Error("Run the demo only against the local development database.");
}

const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" })
  .format(new Date());

const classes = [
  ["Мобильность", 1, "09:00", 45, 1],
  ["Силовая тренировка", 1, "18:30", 60, 8],
  ["Пилатес", 2, "10:00", 55, 6],
  ["Растяжка", 3, "19:00", 45, 8],
];

const data = classes.map(([title, day, time, durationMinutes, capacity]) => {
  const startsAt = new Date(`${today}T${time}:00+03:00`);
  startsAt.setUTCDate(startsAt.getUTCDate() + day);
  return { id: `demo-${startsAt.getTime()}`, title, startsAt, durationMinutes, capacity };
});

const db = new PrismaClient();
try {
  const result = await db.workout.createMany({ data, skipDuplicates: true });
  console.log(`Added ${result.count} sample workouts. Existing bookings were preserved.`);
} finally {
  await db.$disconnect();
}
