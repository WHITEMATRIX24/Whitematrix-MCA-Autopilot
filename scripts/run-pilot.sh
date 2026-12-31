#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
root="$PWD/.mca-pilot"
mkdir -p "$root"
for mca_tool in python3.12 initdb pg_ctl psql createdb shasum; do
  if ! command -v "$mca_tool" >/dev/null 2>&1; then
    echo "Local pilot requires $mca_tool on PATH. See AOC4_PILOT.md." >&2
    exit 1
  fi
done
if [ ! -x node_modules/.bin/tsx ] || [ ! -x node_modules/.bin/prisma ] || [ ! -x node_modules/.bin/vite ]; then
  npm ci
fi
if [ ! -x backend/.venv/bin/python ]; then
  python3.12 -m venv backend/.venv
fi
if ! backend/.venv/bin/python -c 'import openpyxl, docx, defusedxml, reportlab' 2>/dev/null; then
  backend/.venv/bin/python -m pip install -r backend/requirements-extraction.txt
fi
export PGHOST="$root" PGPORT=56549 PGUSER=mca_owner PGDATABASE=mca_prototype
unset PGSERVICE PGOPTIONS PGPASSWORD PGHOSTADDR
if [ ! -e "$root/db" ]; then
  initdb -D "$root/db" -U mca_owner --auth-local=trust --auth-host=reject --locale=C -E UTF8 >/dev/null
fi
if pg_ctl -D "$root/db" status >/dev/null 2>&1; then
  if [ "$(psql -X -d postgres -Atc 'SHOW data_directory')" != "$root/db" ]; then
    printf '%s\n' 'The running PostgreSQL socket does not belong to this pilot.' >&2
    exit 1
  fi
else
  pg_ctl -D "$root/db" -l "$root/postgres.log" -o "-k \"$root\" -h '' -p $PGPORT" -w start
  trap 'pg_ctl -D "$root/db" -m fast -w stop' EXIT
fi
if ! psql -X -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='mca_prototype'" | grep -qx 1; then
  createdb mca_prototype
fi
if [ ! -f "$root/schema-ready" ]; then
  psql -X -v ON_ERROR_STOP=1 -q -1 -f server/prisma/migrations/0001_init/migration.sql \
   -f server/prisma/migrations/0002_master/migration.sql -f server/prisma/migrations/0003_period/migration.sql \
   -f server/prisma/migrations/0004_checks/migration.sql -c 'CREATE ROLE mca_runtime LOGIN' \
   -v runtime=mca_runtime -f server/scripts/runtime.sql
  touch "$root/schema-ready"
fi
if ! psql -X -Atc "SELECT 1 FROM users WHERE email='employee@local-pilot.example.test'" | grep -qx 1; then
  mca_backup=$(mktemp -d "$root/backup-autofill.XXXXXXXX")
  pg_dump -Fc -f "$mca_backup/database.dump"
  pg_restore -l "$mca_backup/database.dump" >/dev/null
  printf '%s\n' 'Local database backup verified before provisioning the pilot employee.'
fi
if [ ! -f "$root/manifest" ]; then
  backend/.venv/bin/python backend/app/pipeline/sample.py "$root/sample"
  (cd "$root/sample" && shasum -a 256 reference.pdf accounts.xlsx statements.pdf auditor.docx board.docx) > "$root/manifest"
fi
(cd "$root/sample" && shasum -a 256 -c ../manifest)
export SYNTHETIC_SHA256=$(cut -d' ' -f1 "$root/manifest"|paste -sd, -)
export LOCAL_STORAGE_PATH="$root/files" NODE_ENV=development REQUIRE_REAL_AUTH=true USE_SYNTHETIC_POC_DATA=false
export ENABLE_LABEL_MAPPING=false ALLOW_ACCOUNT_REQUESTS=false
export CLAMSCAN_PATH="$(command -v clamscan || true)"
if [ -f "$root/av/main.cvd" ]; then export MCA_AV_DATABASE="$root/av"; fi
export DATABASE_URL="postgresql://mca_runtime@localhost:56549/mca_prototype?host=$(node -p 'encodeURIComponent(process.env.PGHOST)')"
export JWT_SECRET=$(node -p 'require("crypto").randomBytes(32).toString("hex")')
export CORS_ORIGINS=http://127.0.0.1:4188 API_V1_PREFIX=/api/v1
export DOTENV_CONFIG_PATH=/dev/null
DATABASE_URL="$DATABASE_URL" npm run db:generate
npm run build:schemas
VITE_API_BASE=/api/v1 VITE_PILOT=true npm -w frontend run build -- --outDir "$root/ui"
node_modules/.bin/tsx server/scripts/serve-pilot.ts "$@"
