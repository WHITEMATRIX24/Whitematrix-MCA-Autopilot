#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d /tmp/mca-test.XXXXXXXX)
initdb -D "$work/db" -A trust -U mcatest --no-locale -E UTF8 >/dev/null
pg_ctl -D "$work/db" -l "$work/log" -o "-k $work -h '' -p 55487" -w start
trap 'pg_ctl -D "$work/db" -m fast -w stop' EXIT
export DATABASE_URL="postgresql://mcatest@localhost:55487/postgres?host=$work"
# Prisma loads server/.env by itself, so pin every setting the tests depend on.
export REQUIRE_REAL_AUTH=false AI_PROVIDER= GEMINI_API_KEY= OPENAI_API_KEY= CLAMSCAN_PATH= LC_ALL=en_US.UTF-8
export NODE_ENV=test ALLOW_MOCK_SCANNER=false ENABLE_LABEL_MAPPING=false DOTENV_CONFIG_PATH=/dev/null
export LOCAL_STORAGE_PATH="$work/files" MCA_TEMP_DB=yes
for migration in prisma/migrations/*/migration.sql; do
  psql -h "$work" -p 55487 -U mcatest -d postgres -v ON_ERROR_STOP=1 -q -f "$migration"
done
# One file at a time: the account tests change who is an administrator.
npm test -- --no-file-parallelism
