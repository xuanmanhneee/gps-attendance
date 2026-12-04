#!/usr/bin/env bash
set -Eeuo pipefail

umask 077

if [[ -z "${PGDATABASE:-}" ]]; then
  echo "PGDATABASE must identify the PostgreSQL database to back up." >&2
  exit 2
fi

for command_name in pg_dump pg_restore find mktemp; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Required command not found: $command_name" >&2
    exit 2
  fi
done

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"
backup_dir="${BACKUP_DIR:-$repo_root/backups/postgres}"
mkdir -p -- "$backup_dir"
backup_dir="$(cd -- "$backup_dir" && pwd -P)"

if [[ "$backup_dir" == "/" ]]; then
  echo "Refusing to use the filesystem root as BACKUP_DIR." >&2
  exit 2
fi

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="$backup_dir/gps-attendance-$timestamp-$$.dump"
temporary_file="$(mktemp "$backup_dir/.gps-attendance-XXXXXX")"
cleanup_temporary_file() {
  if [[ -n "${temporary_file:-}" && -f "$temporary_file" ]]; then
    rm -f -- "$temporary_file"
  fi
}
trap cleanup_temporary_file EXIT

echo "Creating PostgreSQL custom-format backup for database: $PGDATABASE"
pg_dump --format=custom --file="$temporary_file"
pg_restore --list "$temporary_file" >/dev/null
mv -- "$temporary_file" "$backup_file"
temporary_file=''
echo "Backup created and archive validated: $backup_file"

echo "Removing generated backups older than 14 days from: $backup_dir"
find "$backup_dir" \
  -mindepth 1 \
  -maxdepth 1 \
  -type f \
  -name 'gps-attendance-*.dump' \
  -mmin +20160 \
  -print \
  -delete
