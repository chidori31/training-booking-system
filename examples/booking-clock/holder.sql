-- Session A owns this workout until it observes the request waiting.
BEGIN;
SET LOCAL statement_timeout = '10s';
SELECT id AS locked_id FROM workout WHERE id = :id FOR UPDATE \gset
\! touch "$signal"

UPDATE workout SET waiting_since = wait_for_request() WHERE id = :id;

-- In the second trial move the start inside the confirmed wait interval.
\if :move
  UPDATE workout SET starts_at = date_trunc('milliseconds', statement_timestamp())
    WHERE id = :id;
\endif
COMMIT;
