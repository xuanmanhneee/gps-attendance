# Kiểm chứng end-to-end Debezium CDC -> Apache Kafka -> Shadow Consumer (idempotent qua processed_events).
# Không chạm vào attendance_records hoặc attendance_checkin_outbox (không gây side effect nghiệp vụ).
param(
  [string]$PgContainer = 'gps-attendance-perf-postgres-1',
  [string]$PgNetwork = 'gps-attendance-perf_default',
  [string]$PgAdminUser = 'perf',
  [string]$PgDb = 'gps_attendance_loadtest',
  [string]$PgCdcUser = 'debezium',
  [string]$PgCdcPassword = $env:PG_CDC_PASSWORD,
  [string]$ConnectContainer = 'gps_attendance_kafka_connect',
  [string]$ConnectUrl = 'http://127.0.0.1:8083',
  [string]$KafkaContainer = 'gps_attendance_kafka',
  [string]$ConsumerGroup = 'shadow-attendance-verifier'
)

$ErrorActionPreference = 'Stop'

if (-not $PgCdcPassword) {
  $PgCdcPassword = [guid]::NewGuid().ToString('N')
}

Write-Output "=== 1. Kết nối Kafka Connect vào mạng PostgreSQL ($PgNetwork) ==="
$connectedNets = docker inspect $ConnectContainer --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}'
if ($connectedNets -notmatch [regex]::Escape($PgNetwork)) {
  docker network connect $PgNetwork $ConnectContainer
}

Write-Output "=== 2. Tạo user CDC tối thiểu quyền ($PgCdcUser) trên PostgreSQL ==="
$setupSql = @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$PgCdcUser') THEN
    CREATE ROLE $PgCdcUser WITH LOGIN REPLICATION PASSWORD '$PgCdcPassword';
  ELSE
    ALTER ROLE $PgCdcUser WITH LOGIN REPLICATION PASSWORD '$PgCdcPassword';
  END IF;
END
`$`$;
GRANT CONNECT ON DATABASE $PgDb TO $PgCdcUser;
GRANT USAGE ON SCHEMA public TO $PgCdcUser;
GRANT SELECT ON TABLE public.outbox_events TO $PgCdcUser;
ALTER TABLE public.outbox_events OWNER TO $PgAdminUser;
"@
$setupSql | docker exec -i $PgContainer psql -v ON_ERROR_STOP=1 -U $PgAdminUser -d $PgDb | Out-Null

# Debezium filtered publication cần quyền SELECT; với pgoutput tự tạo publication chỉ khi có quyền CREATE trên DB
"GRANT CREATE ON DATABASE $PgDb TO $PgCdcUser;" | docker exec -i $PgContainer psql -v ON_ERROR_STOP=1 -U $PgAdminUser -d $PgDb | Out-Null
# Đảm bảo publication tồn tại sẵn (tránh lỗi nếu table owner khác user debezium)
$pubSql = @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'dbz_attendance_outbox') THEN
    CREATE PUBLICATION dbz_attendance_outbox FOR TABLE public.outbox_events;
  END IF;
END
`$`$;
"@
$pubSql | docker exec -i $PgContainer psql -v ON_ERROR_STOP=1 -U $PgAdminUser -d $PgDb | Out-Null

Write-Output "=== 3. Đăng ký connector Debezium ==="
$connectorPath = Join-Path $PSScriptRoot '..\..\docker\debezium\connectors\attendance-outbox.json'
$cfg = Get-Content $connectorPath -Raw | ConvertFrom-Json
$cfg.config.'database.hostname' = 'postgres'
$cfg.config.'database.port' = '5432'
$cfg.config.'database.user' = $PgCdcUser
$cfg.config.'database.password' = $PgCdcPassword
$cfg.config.'database.dbname' = $PgDb
$cfg.config.'publication.autocreate.mode' = 'disabled'

$connectorName = $cfg.name
$body = $cfg.config | ConvertTo-Json -Depth 10
Invoke-RestMethod -Method Put -Uri "$ConnectUrl/connectors/$connectorName/config" -ContentType 'application/json' -Body $body | Out-Null

Write-Output "=== 4. Chờ connector & task chuyển sang RUNNING ==="
$deadline = (Get-Date).AddSeconds(60)
$status = $null
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 2
  try {
    $status = Invoke-RestMethod -Uri "$ConnectUrl/connectors/$connectorName/status"
    $cState = $status.connector.state
    $tState = if ($status.tasks.Count -gt 0) { $status.tasks[0].state } else { 'NONE' }
    Write-Output "connector=$cState task0=$tState"
    if ($cState -eq 'RUNNING' -and $tState -eq 'RUNNING') { break }
    if ($cState -eq 'FAILED' -or $tState -eq 'FAILED') {
      throw ($status | ConvertTo-Json -Depth 8)
    }
  } catch {
    if ($_.Exception.Message -match 'FAILED') { throw }
  }
}
if ($status.connector.state -ne 'RUNNING' -or $status.tasks[0].state -ne 'RUNNING') {
  throw "Debezium connector chưa sẵn sàng: $($status | ConvertTo-Json -Depth 6)"
}

Write-Output "=== 5. Chèn event mẫu vào public.outbox_events (shadow) ==="
$eventId = [guid]::NewGuid().ToString()
$insertSql = @"
INSERT INTO public.outbox_events (id, aggregate_type, aggregate_id, event_type, event_version, topic, payload)
VALUES (
  '$eventId',
  'attendance',
  'shadow-test-$eventId',
  'AttendanceCheckedIn',
  1,
  'attendance.events',
  '{"attemptQueueId":"$eventId","status":"present","deviceId":"shadow-device","distanceMeters":12.5,"reasons":[]}'::jsonb
);
"@
$insertSql | docker exec -i $PgContainer psql -v ON_ERROR_STOP=1 -U $PgAdminUser -d $PgDb | Out-Null
Write-Output "INSERTED_EVENT_ID=$eventId"

Write-Output "=== 6. Đọc event từ Kafka topic attendance.events ==="
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$rawLines = docker exec $KafkaContainer /opt/kafka/bin/kafka-console-consumer.sh `
  --bootstrap-server 127.0.0.1:9092 `
  --topic attendance.events `
  --from-beginning `
  --timeout-ms 15000 `
  --property print.headers=true `
  --property print.key=true 2>&1
$ErrorActionPreference = $prevEap
$rawMsg = $rawLines | Where-Object { "$_" -match [regex]::Escape($eventId) } | Select-Object -First 1

if (-not $rawMsg) {
  throw "Không nhận được event $eventId từ Kafka topic attendance.events!"
}
Write-Output "KAFKA_RECEIVED=$rawMsg"

Write-Output "=== 7. Shadow Consumer ghi processed_events 2 lần (kiểm tra idempotency) ==="
$consumeSql = @"
INSERT INTO public.processed_events (event_id, consumer_group, topic, event_type)
VALUES ('$eventId', '$ConsumerGroup', 'attendance.events', 'AttendanceCheckedIn')
ON CONFLICT (event_id, consumer_group) DO NOTHING;
INSERT INTO public.processed_events (event_id, consumer_group, topic, event_type)
VALUES ('$eventId', '$ConsumerGroup', 'attendance.events', 'AttendanceCheckedIn')
ON CONFLICT (event_id, consumer_group) DO NOTHING;
SELECT COUNT(*) AS processed_count FROM public.processed_events WHERE event_id = '$eventId' AND consumer_group = '$ConsumerGroup';
"@
$countOut = $consumeSql | docker exec -i $PgContainer psql -v ON_ERROR_STOP=1 -t -A -U $PgAdminUser -d $PgDb
$processedCount = ($countOut | Where-Object { $_ -match '^\d+$' } | Select-Object -Last 1)
Write-Output "PROCESSED_COUNT=$processedCount"
if ($processedCount -ne '1') {
  throw "Idempotency thất bại: kỳ vọng 1 dòng processed_events, thực tế $processedCount"
}

Write-Output "=== 8. Kiểm tra WAL / replication slot ==="
docker exec $PgContainer psql -U $PgAdminUser -d $PgDb -c "SELECT slot_name, active, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained_wal FROM pg_replication_slots;"
Write-Output "CDC_SHADOW_VERIFY=PASS"
