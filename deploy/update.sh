#!/bin/bash
# Starts the site, or updates it to the newest code. One app server is replaced at a time, so fans never see it go down.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
if [ "${1:-}" != start ]; then git pull --ff-only; fi
# A copy of the database first, if there is one yet.
if [ "${1:-}" != start ]; then bash backup.sh; fi
docker compose build app1
docker compose up -d --wait db redis
for app in app1 app2; do docker compose up -d --no-deps --wait --wait-timeout 180 "$app"; done
docker compose up -d caddy
docker image prune -f >/dev/null
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
