#!/usr/bin/env bash
# Runs on the server as the site user (see .github/workflows/deploy.yml). Writes only inside $APP.
#   $1  the commit being deployed; its files were uploaded to releases/<commit>.tar.gz (git archive)
set -euo pipefail

# The script arrives on stdin, so it is read whole before anything runs.
main() {

APP="${APP_DIR:-/var/www/anministries}"
SHA="$1"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "Bad commit id." >&2; exit 1; }
REL="$APP/releases/$SHA"
TARBALL="$APP/releases/$SHA.tar.gz"
SHARED="$APP/shared"

if [ ! -f "$SHARED/.env" ]; then
  echo "Missing $SHARED/.env: the server admin sets it up with the database details." >&2
  exit 1
fi

if [ "$(readlink -f "$APP/current" 2>/dev/null || true)" = "$REL" ]; then
  echo "Commit $SHA is already live."
  rm -f "$TARBALL"
  exit 0
fi

# Storage kept between releases: uploaded photos, sessions, cache and logs.
mkdir -p "$APP/releases" \
  "$SHARED/storage/app/private" "$SHARED/storage/app/public" \
  "$SHARED/storage/framework/cache/data" "$SHARED/storage/framework/sessions" \
  "$SHARED/storage/framework/views" "$SHARED/storage/logs"

# A failed install leaves nothing behind, and the live site stays as it was.
cleanup() {
  local status=$?
  rm -f "$TARBALL"
  if [ "$status" -ne 0 ]; then echo "Deploy failed; the live site was not changed." >&2; rm -rf "$REL"; fi
}
trap cleanup EXIT

rm -rf "$REL"
mkdir -p "$REL"
tar -xzf "$TARBALL" -C "$REL"
rm -f "$TARBALL"

rm -rf "$REL/storage"
ln -s "$SHARED/storage" "$REL/storage"
ln -sfn "$SHARED/.env" "$REL/.env"
mkdir -p "$REL/bootstrap/cache"

cd "$REL"
composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-progress

# First deploy only: make the app key if shared/.env has none.
if ! grep -Eq '^APP_KEY=.+' "$SHARED/.env"; then
  php artisan key:generate --force
fi

php artisan migrate --force
php artisan config:cache
php artisan route:cache
php artisan event:cache

# Everything worked: switch the live site to this release.
ln -sfn "$REL" "$APP/current"
trap - EXIT
rm -f "$TARBALL"
echo "Live: $SHA"

# Keep the last 5 releases so an earlier one can be switched back quickly.
cd "$APP/releases"
ls -1t | grep -E '^[0-9a-f]{40}$' | tail -n +6 | while read -r old; do
  [ "$APP/releases/$old" = "$(readlink -f "$APP/current")" ] || rm -rf "$APP/releases/$old"
done
}

main "$@" < /dev/null
