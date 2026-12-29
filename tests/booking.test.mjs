import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import { bookingRequest, changeBooking, upcomingWorkouts } from "../src/lib/booking.ts";
import { calendarResponse } from "../src/lib/calendar.ts";

// No fallback to DATABASE_URL. Only the test container or an explicitly
// selected local test database may receive the synthetic fixtures.
const target = new URL(process.env.TEST_DATABASE_URL ?? "file:///unset");
assert.ok(
  ["postgres:", "postgresql:"].includes(target.protocol) &&
  ["test-db", "localhost", "127.0.0.1", "[::1]"].includes(target.hostname) &&
  target.pathname === "/booking_test" && !target.search && !target.hash,
  "Expected TEST_DATABASE_URL for a local booking_test database without parameters",
);
const db = new PrismaClient({ datasourceUrl: target.href });
const workoutIds = [];
const userIds = [];
after(async () => {
  try {
    await db.workout.deleteMany({ where: { id: { in: workoutIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
  } finally {
    await db.$disconnect();
  }
});

async function fixture(capacity, people, startsAt = new Date(Date.now() + 86400000)) {
  const { id } = await db.workout.create({
    data: { title: "Test", capacity, startsAt, durationMinutes: 45 },
  });
  workoutIds.push(id);
  const clients = [];
  for (let i = 0; i < people; i++) {
    const suffix = randomUUID().slice(0, 20);
    const user = await db.user.create({
      data: {
        login: `test-${suffix}`, phone: `test-${suffix}`, fullName: "Test Account",
        age: 24, passwordHash: "fixture-without-login",
      },
    });
    userIds.push(user.id);
    clients.push(user.id);
  }
  return {
    id, clients,
    join: (user) => changeBooking(db, user, { workoutId: id, action: "join" }),
    update: (user, action, bookingId) => changeBooking(db, user, { workoutId: id, action, bookingId }),
    view: async (user) => (await upcomingWorkouts(db, user)).find((item) => item.id === id),
  };
}

test("calendar download follows confirmation, cancellation and queue promotion", async () => {
  const f = await fixture(1, 3);
  const [first, next, visitor] = f.clients;
  const download = (user) => calendarResponse(db, user, f.id, new Date());
  assert.equal(await f.join(first), "reserved");
  assert.equal(await f.join(next), "waiting");
  assert.equal((await download(first)).status, 404);
  const seat = (await f.view(first)).bookingId;
  assert.equal(await f.update(first, "confirm", seat), "confirmed");
  const result = await download(first);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("content-type"), "text/calendar; charset=utf-8");
  assert.match(result.headers.get("content-disposition"), /^attachment; filename="training-\d{8}T\d{6}Z\.ics"$/);
  assert.match(result.headers.get("cache-control"), /private, no-store/);
  const event = await result.text();
  assert.ok(event.includes("SUMMARY:Test\r\n"));
  for (const id of [f.id, ...f.clients]) assert.ok(!event.includes(id));
  assert.equal((await download(next)).status, 404);
  assert.equal((await download(visitor)).status, 404);
  assert.equal(await f.update(first, "cancel", seat), "cancelled");
  assert.equal((await download(first)).status, 404);
  const promoted = await f.view(next);
  assert.equal(promoted.status, "RESERVED");
  assert.equal((await download(next)).status, 404);
  assert.equal(await f.update(next, "confirm", promoted.bookingId), "confirmed");
  const second = await download(next);
  assert.equal(second.status, 200);
  assert.equal((await second.text()).match(/^UID:.+$/m)[0], event.match(/^UID:.+$/m)[0]);
});

test("calendar availability ends at the workout start or when the member is blocked", async () => {
  const startsAt = new Date(Date.now() + 86400000);
  const f = await fixture(1, 1, startsAt);
  const [user] = f.clients;
  await f.join(user);
  await f.update(user, "confirm", (await f.view(user)).bookingId);
  const before = new Date(startsAt.getTime() - 1);
  assert.equal((await calendarResponse(db, user, f.id, before)).status, 200);
  assert.equal((await calendarResponse(db, user, f.id, startsAt)).status, 404);
  await db.user.update({ where: { id: user }, data: { isBlocked: true } });
  assert.equal((await calendarResponse(db, user, f.id, before)).status, 404);
});

test("form data validates identifiers and actions, ignoring any supplied user id", () => {
  const base = { workoutId: "demo-1", action: "confirm", bookingId: "42" };
  assert.deepEqual(bookingRequest.parse({ ...base, userId: "ignored" }), { ...base, bookingId: 42 });
  for (const change of [{ workoutId: "" }, { action: "delete" }, { bookingId: null },
                        { bookingId: "-1" }, { bookingId: "2147483648" }, { bookingId: "1.5" }]) {
    assert.equal(bookingRequest.safeParse({ ...base, ...change }).success, false);
  }
});

test("ten concurrent clients compete for one seat without overbooking", async () => {
  const f = await fixture(1, 10);
  const results = await Promise.all(f.clients.map(f.join));
  assert.equal(results.filter((value) => value === "reserved").length, 1);
  assert.equal(results.filter((value) => value === "waiting").length, 9);
  const views = await Promise.all(f.clients.map(f.view));
  assert.ok(views.every((item) => item.occupied === 1 && item.waiting === 9));
  assert.deepEqual(views.map((item) => item.position).filter(Boolean).sort(), [1,2,3,4,5,6,7,8,9]);
});

test("parallel duplicate clicks consume one place", async () => {
  const f = await fixture(2, 1);
  const [user] = f.clients;
  const results = await Promise.all([f.join(user), f.join(user), f.join(user)]);
  assert.deepEqual(results.sort(), ["changed", "changed", "reserved"]);
  assert.equal((await f.view(user)).occupied, 1);
});

test("confirmation holds capacity and cancellation promotes the first waiting client", async () => {
  const f = await fixture(1, 3);
  const [a, b, c] = f.clients;
  await f.join(a);
  const seat = (await f.view(a)).bookingId;
  assert.equal(await f.update(a, "confirm", seat), "confirmed");
  assert.equal(await f.join(b), "waiting");
  assert.equal(await f.join(c), "waiting");
  const second = await f.view(b);
  assert.equal(await f.update(b, "confirm", second.bookingId), "changed");
  assert.equal((await f.view(c)).position, 2);
  assert.equal(await f.update(a, "cancel", seat), "cancelled");
  assert.equal(await f.update(b, "leave", second.bookingId), "changed");
  assert.equal((await f.view(b)).status, "RESERVED");
  assert.equal((await f.view(c)).position, 1);
  assert.equal((await f.view(a)).status, null);
});

test("two simultaneous cancellations promote exactly two waitlisted clients", async () => {
  const f = await fixture(2, 5);
  for (const user of f.clients) await f.join(user);
  const requests = await Promise.all(f.clients.slice(0, 2).map(async (user) =>
    [user, "cancel", (await f.view(user)).bookingId]));
  await Promise.all(requests.map((args) => f.update(...args)));
  const views = await Promise.all(f.clients.map(f.view));
  assert.deepEqual(views.map((item) => item.status), [null, null, "RESERVED", "RESERVED", "WAITLISTED"]);
  assert.equal(views[4].position, 1);
});

test("leaving and rejoining moves a client to the back of the line", async () => {
  const f = await fixture(1, 3);
  for (const user of f.clients) await f.join(user);
  const [, b, c] = f.clients;
  const old = (await f.view(b)).bookingId;
  assert.equal(await f.update(b, "leave", old), "left");
  assert.equal(await f.join(b), "waiting");
  assert.equal(await f.update(b, "leave", old), "changed");
  assert.equal((await f.view(b)).position, 2);
  assert.equal((await f.view(c)).position, 1);
});

test("a stale or another client's booking id cannot be used to cancel", async () => {
  const f = await fixture(2, 2);
  const [a, b] = f.clients;
  await f.join(a);
  await f.join(b);
  const original = (await f.view(a)).bookingId;
  assert.equal(await f.update(b, "cancel", original), "changed");
  await f.update(a, "cancel", original);
  await f.join(a);
  assert.equal(await f.update(a, "cancel", original), "changed");
  assert.equal((await f.view(a)).occupied, 2);
});

test("blocked clients cannot act or receive a seat from the waiting list", async () => {
  const f = await fixture(1, 3);
  const [a, b, c] = f.clients;
  for (const user of f.clients) await f.join(user);
  await db.user.update({ where: { id: b }, data: { isBlocked: true } });
  assert.equal(await f.join(b), "unavailable");
  assert.equal((await f.view(c)).position, 1);
  await f.update(a, "cancel", (await f.view(a)).bookingId);
  assert.equal((await f.view(c)).status, "RESERVED");
});

// Wait for the booking transaction to queue on our row. The barrier uses
// the database clock with the same millisecond precision as Workout.startsAt.
async function joinWhileLocked(f, startClass) {
  const holder = new PrismaClient({ datasourceUrl: target.href });
  let result;
  try {
    await holder.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workout" WHERE id = ${f.id} FOR UPDATE`;
      // Observe rejections even if the request fails before the lock is released.
      result = Promise.allSettled([f.join(f.clients[0])]);
      const until = performance.now() + 3000;
      do {
        const [row] = await tx.$queryRaw`
          SELECT EXISTS (
            SELECT 1 FROM pg_locks
            WHERE NOT granted AND locktype = 'transactionid'
              AND waitstart < date_trunc('milliseconds', statement_timestamp())
              AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
          ) AS waiting
        `;
        if (row.waiting) {
          if (startClass) {
            await tx.$executeRaw`
              UPDATE "Workout" SET "startsAt" = date_trunc('milliseconds', statement_timestamp())
              WHERE id = ${f.id}
            `;
          }
          return;
        }
        await delay(15);
      } while (performance.now() < until);
      assert.fail("PostgreSQL never reported the queued booking request");
    });
    const [outcome] = await result;
    if (outcome.status === "rejected") throw outcome.reason;
    return outcome.value;
  } finally {
    await result;
    await holder.$disconnect();
  }
}

test("a request waiting for the workout lock can still reserve a future class", async () => {
  const f = await fixture(1, 1);
  assert.equal(await joinWhileLocked(f, false), "reserved");
  assert.equal((await f.view(f.clients[0])).occupied, 1);
});

test("a class that starts during the lock wait rejects the queued request", async () => {
  const f = await fixture(1, 1);
  assert.equal(await joinWhileLocked(f, true), "closed");
  assert.equal(await db.booking.count({ where: { workoutId: f.id } }), 0);
});

test("past and missing workouts cannot be booked", async () => {
  const f = await fixture(1, 1, new Date(0));
  const [a] = f.clients;
  assert.equal(await f.view(a), undefined);
  assert.equal(await f.join(a), "closed");
  assert.equal(await changeBooking(db, a, { workoutId: randomUUID(), action: "join" }), "closed");
});

test("only the viewer's own reservation is returned with aggregate counts", async () => {
  const f = await fixture(2, 2);
  const [a, b] = f.clients;
  await f.join(a);
  const item = await f.view(b);
  assert.equal(item.occupied, 1);
  assert.equal(item.bookingId, null);
  assert.equal(item.status, null);
  assert.deepEqual(Object.keys(item).sort(), [
    "bookingId", "capacity", "durationMinutes", "id", "occupied",
    "position", "startsAt", "status", "title", "waiting",
  ]);
});

test("PostgreSQL rejects a non-positive capacity or duration", async () => {
  for (const invalid of [{ capacity: 0 }, { durationMinutes: -1 }]) {
    await assert.rejects(db.workout.create({
      data: { title: "Invalid", startsAt: new Date(), capacity: 1, durationMinutes: 45, ...invalid },
    }), /Workout_(capacity|duration)_positive/);
  }
});
