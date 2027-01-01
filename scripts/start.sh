#!/bin/sh
# Start the real app: private database, server (port 4000) and website (port 5173). Ctrl+C stops all three.
set -eu
umask 077
cd "$(dirname "$0")/.."
root="$PWD/.mca-data"
port=56550
# PostgreSQL connects through a file in this folder, and macOS allows only 103 characters for its path.
if [ "$(printf %s "$root/.s.PGSQL.$port" | wc -c)" -gt 103 ]; then
  echo "This folder's path is too long for the database. Move the project to a shorter path, such as ~/mca-autopilot." >&2
  exit 1
fi
for tool in initdb pg_ctl psql createdb curl; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Install PostgreSQL 16 first: $tool was not found." >&2; exit 1; }
done
[ -x node_modules/.bin/tsx ] || { echo "Run npm ci first." >&2; exit 1; }
if ! backend/.venv/bin/python -c 'import openpyxl, docx, defusedxml' 2>/dev/null; then
  echo "Python is not set up. Run: python3.12 -m venv backend/.venv && backend/.venv/bin/python -m pip install -r backend/requirements-extraction.txt" >&2
  exit 1
fi
[ -e server/.env ] || node scripts/setup-env.mjs
host=$(ROOT="$root" node -p 'encodeURIComponent(process.env.ROOT)')
if ! grep -qF "host=$host" server/.env 2>/dev/null; then
  echo "Put this line in server/.env, then run npm start again:" >&2
  echo "DATABASE_URL=\"postgresql://mca_runtime@localhost:$port/mca_autopilot?host=$host\"" >&2
  exit 1
fi
for used in 4000 5173; do
  if curl -s -o /dev/null "http://localhost:$used"; then
    echo "Port $used is already in use. Stop the other copy first." >&2
    exit 1
  fi
done

# Only this Mac account can open the folder, so the database has no network port and no password.
mkdir -p "$root"
chmod 700 "$root"
export PGHOST="$root" PGPORT=$port PGUSER=mca_owner PGDATABASE=mca_autopilot LC_ALL=en_US.UTF-8
unset PGSERVICE PGOPTIONS PGPASSWORD PGHOSTADDR
if [ ! -e "$root/db" ]; then
  initdb -D "$root/db" -U mca_owner --auth-local=trust --auth-host=reject --locale=C -E UTF8 >/dev/null
fi
server= web=
stop() {
  trap - EXIT INT TERM
  kill $server $web 2>/dev/null || true
  wait 2>/dev/null || true
  pg_ctl -D "$root/db" -m fast -w stop >/dev/null 2>&1 || true
}
trap stop EXIT
trap 'exit 0' INT TERM
pg_ctl -D "$root/db" status >/dev/null ||
  pg_ctl -D "$root/db" -l "$root/postgres.log" -o "-k \"$root\" -h '' -p $port" -w start >/dev/null
psql -X -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='mca_autopilot'" | grep -qx 1 || createdb mca_autopilot
DATABASE_URL="postgresql://mca_owner@localhost:$port/mca_autopilot?host=$host" npm run --silent db:migrate >"$root/migrate.log" 2>&1 ||
  { cat "$root/migrate.log" >&2; exit 1; }
psql -X -Atc "SELECT 1 FROM pg_roles WHERE rolname='mca_runtime'" | grep -qx 1 || psql -X -q -c 'CREATE ROLE mca_runtime LOGIN'
psql -X -q -v ON_ERROR_STOP=1 -v runtime=mca_runtime -f server/scripts/runtime.sql

# Old virus definitions still work, so a failed refresh (offline) does not stop the app.
if command -v freshclam >/dev/null 2>&1; then freshclam --quiet || echo "Virus definitions were not refreshed."; fi

npm run --silent db:generate >/dev/null 2>&1
npm run --silent build:schemas
(cd server && exec ../node_modules/.bin/tsx src/index.ts) & server=$!
(cd frontend && exec ../node_modules/.bin/vite --port 5173 --strictPort --clearScreen false) & web=$!
until curl -sf http://localhost:4000/api/v1/health >/dev/null && curl -sf -o /dev/null http://localhost:5173; do
  kill -0 $server 2>/dev/null && kill -0 $web 2>/dev/null || exit 1
  sleep 0.3
done
echo "Ready: http://localhost:5173   (Ctrl+C stops it)"
while kill -0 $server 2>/dev/null && kill -0 $web 2>/dev/null; do sleep 2; done
echo "The server or website stopped." >&2
exit 1
