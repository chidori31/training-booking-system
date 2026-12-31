SELECT current_setting('server_version') AS postgres \gset
\echo PostgreSQL :postgres
CREATE TABLE workout (
  id int PRIMARY KEY,
  starts_at timestamptz(3) NOT NULL,
  waiting_since timestamptz
);
INSERT INTO workout (id, starts_at)
SELECT id, clock_timestamp() + interval '1 minute' FROM generate_series(1, 2) AS id;

-- Bound the loop with the holder's statement_timeout. A sleep by itself
-- is never proof that the booking transaction actually reached the lock.
CREATE FUNCTION wait_for_request() RETURNS timestamptz LANGUAGE plpgsql AS $barrier$
DECLARE
  queued_at timestamptz;
BEGIN
  LOOP
    SELECT waitstart INTO queued_at FROM pg_locks
    WHERE NOT granted AND locktype = 'transactionid'
      AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
      AND waitstart < date_trunc('milliseconds', clock_timestamp());
    IF FOUND THEN RETURN queued_at; END IF;
    PERFORM pg_sleep(0.005);
  END LOOP;
END
$barrier$;

-- Fail the command if either trial misses the intended ordering.
CREATE TABLE result (
  id int PRIMARY KEY REFERENCES workout,
  tx_start timestamptz NOT NULL,
  lock_command timestamptz NOT NULL,
  waiting_since timestamptz NOT NULL,
  starts_at timestamptz NOT NULL,
  check_command timestamptz NOT NULL,
  checked_at timestamptz NOT NULL,
  CHECK (tx_start <= lock_command AND lock_command <= waiting_since),
  CHECK (waiting_since < starts_at AND waiting_since <= check_command),
  CHECK (check_command <= checked_at),
  CHECK ((id = 1 AND checked_at < starts_at) OR (id = 2 AND check_command >= starts_at))
);
