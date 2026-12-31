DO $verify$
BEGIN
  IF (SELECT count(*) FROM result) <> 2 THEN
    RAISE EXCEPTION 'Both trials must complete';
  END IF;
END
$verify$;

\echo Milliseconds since the booking transaction began
SELECT CASE id WHEN 1 THEN 'future' ELSE 'crossed' END AS trial,
       round(extract(epoch FROM waiting_since - tx_start) * 1000, 3) AS wait_from_ms,
       round(extract(epoch FROM starts_at - tx_start) * 1000, 3) AS start_ms,
       round(extract(epoch FROM checked_at - tx_start) * 1000, 3) AS check_ms,
       CASE WHEN starts_at > tx_start THEN 'open' ELSE 'closed' END AS "now()",
       CASE WHEN starts_at > checked_at THEN 'open' ELSE 'closed' END AS "clock_timestamp()"
FROM result ORDER BY id;

\echo statement_timestamp() in two separate client commands, in milliseconds since BEGIN
SELECT CASE id WHEN 1 THEN 'future' ELSE 'crossed' END AS trial,
       round(extract(epoch FROM lock_command - tx_start) * 1000, 3) AS lock_stmt_ms,
       round(extract(epoch FROM check_command - tx_start) * 1000, 3) AS next_stmt_ms,
       CASE WHEN starts_at > lock_command THEN 'open' ELSE 'closed' END AS "locking SELECT",
       CASE WHEN starts_at > check_command THEN 'open' ELSE 'closed' END AS "next command"
FROM result ORDER BY id;
