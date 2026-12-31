# Can a booking expire while it waits for a row lock?

[По-русски](../../README.md#если-занятие-началось-за-время-ожидания) · [Application code](../../src/lib/booking.ts) · [Integration tests](../../tests/booking.test.mjs)

[Explore 20 recorded pairs in the browser](https://chidori31.github.io/chidori31/training/clock/#crossed-1) · [Test the exact cutoff](https://chidori31.github.io/chidori31/training/clock/#try-1-6638) · [Download all 40 trials as CSV](https://chidori31.github.io/chidori31/assets/booking-clock.csv)

Run from the repository root with Docker Compose v2 and Linux containers. The first run may download `postgres:16-alpine`.

```sh
docker compose -f examples/booking-clock/compose.yaml run --rm clock
```

Two PostgreSQL sessions use one synthetic workout per trial. The [container](compose.yaml) has no network connection or published ports. It runs as the `postgres` user and keeps its temporary database in memory. No app, Node.js packages, database account or project configuration are needed.

## Read the result

Here is one run on PostgreSQL 16.16. All offsets are milliseconds since the booking transaction began. The exact offsets will vary.

| Trial | Lock wait began | Class starts | Time checked | `now()` | `clock_timestamp()` |
| --- | ---: | ---: | ---: | --- | --- |
| `future` | 1.729 | 59973.314 | 7.594 | open | open |
| `crossed` | 1.477 | 4.379 | 6.638 | open | closed |

In the second trial the request began at **0 ms**. It was already waiting at **1.477 ms**. The first session set the start to **4.379 ms** before committing. The second session read the clock at **6.638 ms**, after taking the lock.

For the rule `starts_at > check_time`, [`now()`](https://www.postgresql.org/docs/16/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT) still uses zero. That makes `4.379 > 0` true. The post-lock clock gives `4.379 > 6.638`, which is false. Use the clock that matches the business rule. This app checks eligibility after taking the lock. The transaction can still commit later.

## Does a statement clock include the wait?

The second table asks a different question. Session B runs `SELECT … FOR UPDATE`, waits for the row and receives a result. It then sends a separate command. If both commands call `statement_timestamp()`, which value could still allow a late booking?

Here is the `crossed` trial from a **separate recording** on PostgreSQL 16.16. All offsets are milliseconds since `BEGIN`.

| What session B observes | Time | Would `starts_at > time` allow booking? |
| --- | ---: | --- |
| `now()` in the final check | 0.000 | Yes |
| `statement_timestamp()` in the locking `SELECT` | 0.422 | Yes |
| PostgreSQL records the wait | 2.230 | |
| The class starts | 2.502 | |
| `statement_timestamp()` in the next command | 4.134 | No |
| `clock_timestamp()` when the final expression runs | 4.787 | No |

The locking query returned after the class started. Its statement timestamp still referred to when the server received the command. In [request.sql](request.sql), psql's [`\gset`](https://www.postgresql.org/docs/16/app-psql.html) stores that result before sending the `INSERT`. The next command has its own timestamp, so `2.502 > 4.134` is false.

The [PostgreSQL time functions](https://www.postgresql.org/docs/16/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT) answer different questions. If the class had started between 4.134 ms and 4.787 ms, the two checks in the last command could have disagreed too. This example relies on separate client commands. Sending several statements in one command message changes the experiment.

## How to reproduce the ordering

1. [Session A](holder.sql) locks a workout row with `FOR UPDATE` and signals that session B can start.
2. [Session B](request.sql) begins a [Read Committed](https://www.postgresql.org/docs/16/transaction-iso.html#XACT-READ-COMMITTED) transaction and tries to lock the same row.
3. [The barrier](setup.sql) waits for a real [`pg_locks.waitstart`](https://www.postgresql.org/docs/16/view-pg-locks.html) and confirms that A blocks B with [`pg_blocking_pids`](https://www.postgresql.org/docs/16/functions-info.html). The short sleep sets the polling interval. The test only proceeds after PostgreSQL reports the wait.
4. In the control, A keeps the class in the future. In the second trial it sets the start to the database time at millisecond precision, then commits. B acquires the row and sends a separate command to record all four readings.
5. The [result queries](results.sql) compare the four readings against the same deadline in each trial. Missing trials, an invalid event order or a timeout fail the command.

This isolates one booking rule. The SQL demo evaluates four predicates without booking seats. The [application tests](../../tests/booking.test.mjs) run the actual booking transaction and check for one reservation in the control and zero after the deadline.
