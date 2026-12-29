# Kiểm tra lag & dung lượng WAL của replication slot Debezium (cảnh báo tránh đầy đĩa PostgreSQL).
param(
  [string]$PgContainer = 'gps-attendance-perf-postgres-1',
  [string]$PgUser = 'perf',
  [string]$PgDb = 'gps_attendance_loadtest',
  [string]$SlotName = 'debezium_attendance_outbox',
  [int]$WarnMB = 512,
  [int]$CritMB = 1024
)

$ErrorActionPreference = 'Stop'

$sql = @"
SELECT
  slot_name,
  active,
  wal_status,
  COALESCE(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn), 0)::bigint AS retained_bytes,
  pg_size_pretty(COALESCE(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn), 0)) AS retained_pretty,
  COALESCE(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn), 0)::bigint AS flush_lag_bytes,
  current_setting('max_slot_wal_keep_size') AS max_keep_size
FROM pg_replication_slots
WHERE slot_name = '$SlotName';
"@

$row = docker exec $PgContainer psql -U $PgUser -d $PgDb -t -A -F '|' -c $sql
if (-not $row) {
  Write-Output "WAL_CHECK=MISSING slot=$SlotName"
  exit 1
}

$parts = "$row".Trim().Split('|')
$active = $parts[1]
$walStatus = $parts[2]
$bytes = [int64]$parts[3]
$pretty = $parts[4]
$flushBytes = [int64]$parts[5]
$maxKeepSize = $parts[6]
$mb = [math]::Round($bytes / 1MB, 2)
$flushMb = [math]::Round($flushBytes / 1MB, 2)

Write-Output "slot=$SlotName active=$active wal_status=$walStatus retained=$pretty (${mb} MB) flush_lag=${flushMb} MB max_slot_wal_keep_size=$maxKeepSize"
if ($maxKeepSize -eq '-1') {
  Write-Output "WAL_CONFIG_NOTICE=max_slot_wal_keep_size is unlimited (-1); recommend setting 4GB on Linux prod"
}
if ($active -ne 't') {
  Write-Output "WAL_CHECK=CRITICAL reason=slot_inactive"
  exit 2
}
if ($walStatus -eq 'lost') {
  Write-Output "WAL_CHECK=CRITICAL reason=wal_slot_lost"
  exit 2
}
if ($mb -ge $CritMB) {
  Write-Output "WAL_CHECK=CRITICAL reason=wal_exceeds_${CritMB}MB"
  exit 2
}
if ($mb -ge $WarnMB) {
  Write-Output "WAL_CHECK=WARNING reason=wal_exceeds_${WarnMB}MB"
  exit 1
}
Write-Output "WAL_CHECK=OK"
exit 0
