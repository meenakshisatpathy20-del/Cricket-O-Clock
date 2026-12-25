#!/bin/bash
# Saves a copy of the database in deploy/backups and keeps the newest seven. Runs by itself before every update.
#   sudo bash deploy/backup.sh                     make a copy now
#   sudo bash deploy/backup.sh restore <file>      put one back (stops the site for a few seconds)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
umask 077
if [ "${1:-}" = restore ]; then
  gunzip -t "$2"
  docker compose stop app1 app2
  gunzip -c "$2" | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 --single-transaction -U cricket cricket >/dev/null
  docker compose up -d --no-build --wait app1 app2
  echo "Restored $2"
else
  mkdir -p backups
  file="backups/$(date -u +%Y%m%d-%H%M%S).sql.gz"
  docker compose exec -T db pg_dump --clean --if-exists -U cricket cricket | gzip > "$file.part"
  mv "$file.part" "$file"
  ls -1t backups/*.sql.gz | tail -n +8 | xargs -r rm --
  echo "Saved deploy/$file"
fi
