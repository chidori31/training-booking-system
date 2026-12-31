# Training

[Русский](README.md) · [Mobile screenshot](docs/mine-mobile.png) · [Booking transaction](src/lib/booking.ts) · [PostgreSQL tests](tests/booking.test.mjs)

A class booking app built with Next.js, TypeScript, Prisma and PostgreSQL. When ten people try to take the last place, one gets a reservation and the others see their positions in a FIFO waitlist. Cancelling a reservation promotes the next eligible participant in the same transaction.

**[Who gets the place after a cancellation?](https://chidori31.github.io/chidori31/training/#queue-promoted)** B joined the queue before C, so B gets the only place. When [A signs up again](https://chidori31.github.io/chidori31/training/#queue-return), A waits behind C. This walkthrough uses fictional participants. Open the [confirmed class](https://chidori31.github.io/chidori31/training/#queue-confirmed) to download a sample calendar event.

![Russian dashboard showing a waitlisted class, a confirmation, a reserved place and an open class](docs/schedule.png)

The UI is in Russian. Times use Europe/Moscow. The screenshot uses synthetic accounts.

## Try it in two windows

From the repository root with Docker Compose installed, start the disposable demo.

```sh
docker compose -p training-demo -f compose.demo.yaml up --build -d
docker compose -p training-demo -f compose.demo.yaml logs -f app
```

Open [127.0.0.1:3100](http://127.0.0.1:3100) once Next.js is ready. This stack runs migrations and creates four future classes. It requires no environment file. Set `TRAINING_DEMO_PORT` before starting to change the loopback port.

1. Choose **Зарегистрироваться** and create a fictional adult account. Use a test name, age, phone such as `+7 000 000-00-01`, a login such as `demo.one` and a test-only password. Select **Записаться** for **Мобильность**, a single-seat class.
2. Open a private window. Register a second fictional adult account with a different login and test phone number. Pick **Встать в очередь** for the same class. The position is 1 of 1.
3. In the first window click **Отменить запись**. In the second, press **Обновить**. The second account now holds the seat and can click **Подтвердить** to confirm attendance.
4. Sign out with **Выйти** and sign back in to see the saved booking. **Мои записи** filters the list to your reservations and waiting positions.

The demo database lives in memory. All its data disappears when the database container stops.

```sh
docker compose -p training-demo -f compose.demo.yaml down
```

## Add a class to a calendar

After confirming a place, click **В календарь**. The `.ics` file contains the class name, UTC start and end times and event metadata. Calendar clients display it in their own time zone. The export omits names of members, phone numbers and logins.

Only a member with a confirmed booking can download the event before it starts. Moving off the waitlist gives you a reservation. You still need to confirm it. If you cancel later, remove the imported event from your calendar manually.

The [download route](src/app/dashboard/calendar/route.ts) uses the current session. The [iCalendar writer](src/lib/calendar.ts) preserves the event UID across downloads and folds lines by UTF-8 byte length per [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.1).

## What keeps the queue consistent?

The [server action](src/app/dashboard/actions.ts) reads the current user from their session. The [booking transaction](src/lib/booking.ts) locks one workout row before counting seats or modifying reservations. A database clock check after the lock prevents changes once the class has started.

| State | Counts toward capacity | User action |
| --- | --- | --- |
| `RESERVED` | Yes | Confirm or cancel |
| `CONFIRMED` | Yes | Download a calendar file or cancel |
| `WAITLISTED` | No | Leave the queue |

A unique index enforces one entry per person and class. PostgreSQL issues the entry ID after the workout lock is acquired. This orders the queue even when requests start at the same time. Leaving and rejoining produces a new ID at the back. A stale form cannot cancel a later booking or use a leave-queue button to discard a promoted seat. Blocked users are skipped during promotion. The schedule query returns aggregate counts and the viewer's own status and position.

### When a class starts during a lock wait

A member tries to book at 18:59:59. Another transaction holds the workout row until 19:00:01. Should the booking go through for a 19:00 class?

In PostgreSQL, [`now()` returns the transaction start time](https://www.postgresql.org/docs/16/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT). A check against `now()` would still see 18:59:59. The [booking code](src/lib/booking.ts) reads `clock_timestamp()` after acquiring the lock. The class has started, so the request returns `closed`.

[Two tests](tests/booking.test.mjs) exercise this boundary on PostgreSQL. One client locks the row while a second requests a seat. The test waits for [`pg_locks`](https://www.postgresql.org/docs/16/view-pg-locks.html) to confirm the wait. It either leaves the start in the future or sets it to the database's current time before releasing the row.

| At lock acquisition | Result | Seats taken |
| --- | --- | ---: |
| Class still in the future | `reserved` | 1 |
| Class already started | `closed` | 0 |

Both cases run with the suite below. The wall times above are illustrative.

[Replay the first lock wait](https://chidori31.github.io/chidori31/training/clock/#crossed-1). The class started at 4.379 ms and the check ran at 6.638 ms. [Set the start equal to the check](https://chidori31.github.io/chidori31/training/clock/#try-1-6638), then move it one microsecond later. Only the start time changes in this model.

Try just the [two PostgreSQL sessions](examples/booking-clock/). Run this from the repository root with Docker Compose and Linux containers. The temporary database uses no app credentials or network ports.

```sh
docker compose -f examples/booking-clock/compose.yaml run --rm clock
```

Read the `crossed` row. `wait_from_ms` marks the start of the lock wait. The class starts after that point but before `check_ms`. Both checks see the same row. Only `clock_timestamp()` reports `closed`. In the `future` control both report `open`.

The second table compares [the same function in two commands](examples/booking-clock/#does-a-statement-clock-include-the-wait). In `SELECT … FOR UPDATE`, `statement_timestamp()` reports a time before the lock wait. The client sends a new command after receiving the row. Its later timestamp flips the decision in the `crossed` trial.

## Reproduce the checks

This standalone test stack runs type checks, session-related input tests and booking tests against a temporary PostgreSQL 16 instance. It has no exposed ports or external runtime network.

```sh
docker compose -p training-tests -f compose.test.yaml up --build --exit-code-from tests
docker compose -p training-tests -f compose.test.yaml down
```

The suite includes ten concurrent requests for one seat, duplicate clicks, simultaneous cancellations, stale forms and invalid capacity or duration. PostgreSQL logs two expected constraint failures for the latter test.

For local development use Node.js 22.18+ and a development `DATABASE_URL`. Run `npm ci`, `npm run db:generate`, `npm run typecheck`, `npm test` and `npm run build`. Database tests require a separate `TEST_DATABASE_URL` for a local, migrated `booking_test` database. The default development Compose setup, API example and session details are in the [Russian guide](README.md).

## Scope

This is a local development project. The demo supplies classes through [a seed script](prisma/seed-demo.mjs). Coach administration, automatic expiry of unconfirmed reservations, live updates, VK notifications and password recovery are outside the current implementation.
