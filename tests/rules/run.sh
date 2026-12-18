#!/usr/bin/env bash
# Runs the access rule checks against a fresh test database.
# Needs PostgreSQL with an empty database (default anministries_test) and the settings in .env.
# Example: PGHOST=127.0.0.1 PGPORT=55432 PGUSER=anministries PGPASSWORD=... tests/rules/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
export DB_DATABASE="${DB_DATABASE:-anministries_test}" PGDATABASE="${DB_DATABASE:-anministries_test}"
export DB_HOST="${PGHOST:-127.0.0.1}" DB_PORT="${PGPORT:-5432}" DB_USERNAME="${PGUSER:-anministries}" DB_PASSWORD="${PGPASSWORD:-}"
export CACHE_STORE=array APP_ENV=testing
PORT="${PORT:-8780}"
PGOPTIONS=--client-min-messages=warning psql -qc "drop schema public cascade; create schema public;"
php artisan migrate --force --quiet
rm -rf storage/app/private/photos storage/app/private/site
(cd public && exec php -S "127.0.0.1:$PORT" ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php) > storage/logs/test-server.log 2>&1 &
SERVER=$!
finish() {
  status=$?
  kill $SERVER 2>/dev/null || true
  if [ "$status" -ne 0 ]; then
    echo "--- server output"; tail -n 40 storage/logs/test-server.log 2>/dev/null || true
    echo "--- app log"; tail -n 60 storage/logs/laravel.log 2>/dev/null || true
  fi
}
trap finish EXIT
for _ in $(seq 50); do curl -sf "http://127.0.0.1:$PORT/up" > /dev/null && break; sleep 0.2; done
BASE="http://127.0.0.1:$PORT" node tests/rules/rules.test.mjs
