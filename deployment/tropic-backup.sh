#!/usr/bin/env bash
set -euo pipefail
umask 077
target="${TROPIC_BACKUP_DIR:-/var/backups/tropic}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$target"
for db in "${TROPIC_API_DB:-tropic_api}" "${TROPIC_NOTIFIER_DB:-tropic_notifier}"; do
  file="$target/${db}-${stamp}.dump"
  runuser -u postgres -- pg_dump --format=custom "$db" > "$file.partial"
  pg_restore --list "$file.partial" > /dev/null
  mv "$file.partial" "$file"
  find "$target" -maxdepth 1 -type f -name "${db}-????????T??????Z.dump" -mtime +14 -delete
done
