-- Session B waits for the lock and then reads both clocks on the same row.
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL statement_timeout = '12s';
SELECT id AS locked_id FROM workout WHERE id = :id FOR UPDATE \gset

INSERT INTO result (id, tx_start, waiting_since, starts_at, checked_at)
SELECT id, now(), waiting_since, starts_at, clock_timestamp() FROM workout WHERE id = :id;
COMMIT;
