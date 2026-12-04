#!/usr/bin/env bash
set -Eeuo pipefail

if [[ -z "${BACKUP_FILE:-}" ]]; then
  echo "Set BACKUP_FILE to an existing PostgreSQL custom-format archive." >&2
  exit 2
fi
if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Backup archive not found: $BACKUP_FILE" >&2
  exit 2
fi
if [[ -z "${PGDATABASE:-}" ]]; then
  echo "PGDATABASE must identify the target PostgreSQL database." >&2
  exit 2
fi

for command_name in pg_restore psql; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Required command not found: $command_name" >&2
    exit 2
  fi
done

pg_restore --list "$BACKUP_FILE" >/dev/null
target_database="$(
  psql -XAt -v ON_ERROR_STOP=1 -c 'SELECT current_database()'
)"
if [[ -z "$target_database" ]]; then
  echo "Unable to determine the target database; restore was not started." >&2
  exit 2
fi
case "$target_database" in
  postgres|template0|template1)
    echo "Refusing to restore into system database: $target_database" >&2
    exit 2
    ;;
esac

echo "WARNING: restore will replace matching objects/data in database '$target_database'."
if [[ -n "${RESTORE_CONFIRM:-}" ]]; then
  confirmation="$RESTORE_CONFIRM"
elif [[ -t 0 ]]; then
  read -r -p "Type '$target_database' to confirm the restore: " confirmation
else
  echo "Set RESTORE_CONFIRM to the exact target database name to proceed non-interactively." >&2
  exit 2
fi

if [[ "$confirmation" != "$target_database" ]]; then
  echo "Confirmation did not match; restore was cancelled." >&2
  exit 2
fi

echo "Restoring archive into database: $target_database"
pg_restore \
  --clean \
  --if-exists \
  --exit-on-error \
  --no-owner \
  --no-acl \
  --dbname="$target_database" \
  "$BACKUP_FILE"
echo "Restore completed successfully."
