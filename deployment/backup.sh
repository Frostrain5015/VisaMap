#!/usr/bin/env bash
set -euo pipefail
umask 077
target=/var/backups/visamap
mkdir -p "$target"
file="$target/visamap-$(date -u +%Y%m%dT%H%M%SZ).dump"
runuser -u postgres -- pg_dump --format=custom visamap > "$file.partial"
pg_restore --list "$file.partial" > /dev/null
mv "$file.partial" "$file"
find "$target" -maxdepth 1 -type f -name 'visamap-????????T??????Z.dump' -mtime +14 -delete
