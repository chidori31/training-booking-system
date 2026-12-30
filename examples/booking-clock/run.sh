#!/bin/sh
set -eu

# Only start an isolated cluster inside this example's container.
if [ ! -r /lab/holder.sql ]; then
  echo "Run the booking-clock Compose service from the repository root" >&2
  exit 1
fi
export PGDATA=/var/lib/postgresql/data/clock PGHOST=/tmp PGUSER=postgres PGDATABASE=postgres
initdb --encoding=UTF8 --locale=C --auth-local=peer --auth-host=reject --no-sync >/tmp/init.log 2>&1 || {
  cat /tmp/init.log >&2
  exit 1
}
pg_ctl -w -t 30 -l /tmp/clock.log -o "-k /tmp -c listen_addresses=" start >/dev/null || {
  cat /tmp/clock.log >&2
  exit 1
}
trap 'pg_ctl -w -m fast stop >/dev/null' EXIT

sql() {
  psql -X -q -v ON_ERROR_STOP=1 "$@"
}

sql -f /lab/setup.sql

for id in 1 2; do
  export signal=/tmp/ready-$id
  move=false
  if [ "$id" = 2 ]; then move=true; fi
  sql -v id="$id" -v move="$move" -f /lab/holder.sql &
  holder=$!
  # Start the request only after session A owns the row.
  until [ -e "$signal" ]; do
    if ! kill -0 "$holder" 2>/dev/null; then
      echo "The holder stopped before locking the row" >&2
      exit 1
    fi
    sleep 0.01
  done
  sql -v id="$id" -f /lab/request.sql
  wait "$holder"
done

sql -f /lab/results.sql
