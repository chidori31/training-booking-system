-- Session B saves the timestamp of the command that waits for the row.
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL statement_timeout = '12s';
SELECT id AS locked_id, statement_timestamp() AS lock_command
FROM workout WHERE id = :id FOR UPDATE \gset

-- This is a new psql command, sent only once the locking SELECT returned.
INSERT INTO result (id, tx_start, lock_command, waiting_since, starts_at, check_command, checked_at)
SELECT id, now(), :'lock_command'::timestamptz, waiting_since, starts_at,
       statement_timestamp(), clock_timestamp()
FROM workout WHERE id = :locked_id;
COMMIT;
