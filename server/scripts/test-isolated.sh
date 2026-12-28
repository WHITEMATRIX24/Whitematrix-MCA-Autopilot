#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d /tmp/mca-test.XXXXXXXX)
initdb -D "$work/db" -A trust -U mcatest --no-locale -E UTF8 >/dev/null
pg_ctl -D "$work/db" -l "$work/log" -o "-k $work -h '' -p 55487" -w start
trap 'pg_ctl -D "$work/db" -m fast -w stop' EXIT
export DATABASE_URL="postgresql://mcatest@localhost:55487/postgres?host=$work"
export NODE_ENV=test USE_SYNTHETIC_POC_DATA=false ALLOW_MOCK_SCANNER=false ENABLE_LABEL_MAPPING=false DOTENV_CONFIG_PATH=/dev/null
export LOCAL_STORAGE_PATH="$work/files" MCA_TEMP_DB=yes
for migration in prisma/migrations/*/migration.sql; do
  psql -h "$work" -p 55487 -U mcatest -d postgres -v ON_ERROR_STOP=1 -q -f "$migration"
done
npm test
