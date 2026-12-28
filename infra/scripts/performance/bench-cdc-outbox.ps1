# Comparative Benchmark: bắn event vào public.outbox_events ở tốc độ mục tiêu (100/s x 30s)
# và đo end-to-end latency từ PostgreSQL COMMIT -> Debezium WAL -> Kafka topic attendance.events.
# Không tác động tới attendance_records hoặc attendance_checkin_outbox.
param(
  [int]$RatePerSec = 100,
  [int]$DurationSec = 30,
  [string]$PgContainer = 'gps-attendance-perf-postgres-1',
  [string]$PgUser = 'perf',
  [string]$PgDb = 'gps_attendance_loadtest',
  [string]$KafkaContainer = 'gps_attendance_kafka',
  [string]$Topic = 'attendance.events'
)

$ErrorActionPreference = 'Stop'
$total = $RatePerSec * $DurationSec
$runTag = "cdc-bench-" + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
Write-Output "RUN_TAG=$runTag total=$total rate=${RatePerSec}/s duration=${DurationSec}s"

# Khởi chạy Kafka consumer nền ghi từng dòng (timestamp nhận + payload) để đo latency thật.
$consumerFile = Join-Path $env:TEMP "$runTag-kafka.log"
$consumerJob = Start-Job -ScriptBlock {
  param($kafka, $topic, $tag, $expected, $outFile)
  $seen = @{}
  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo.FileName = 'docker'
  $proc.StartInfo.Arguments = "exec $kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server 127.0.0.1:9092 --topic $topic --property print.key=true --property print.headers=true"
  $proc.StartInfo.RedirectStandardOutput = $true
  $proc.StartInfo.RedirectStandardError = $true
  $proc.StartInfo.UseShellExecute = $false
  $proc.Start() | Out-Null
  $deadline = (Get-Date).AddSeconds(90)
  while (-not $proc.StandardOutput.EndOfStream -and (Get-Date) -lt $deadline) {
    $line = $proc.StandardOutput.ReadLine()
    if ($null -eq $line) { break }
    if ($line -match $tag) {
      $recvMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      Add-Content -Path $outFile -Value "$recvMs|$line" -Encoding UTF8
      if ($line -match 'id:([0-9a-f\-]{36})') {
        $seen[$matches[1]] = $true
        if ($seen.Count -ge $expected) { break }
      }
    }
  }
  try { $proc.Kill() } catch {}
} -ArgumentList $KafkaContainer, $Topic, $runTag, $total, $consumerFile

# Đợi consumer join group xong trước khi bắn event
Start-Sleep -Seconds 5

# Bắn đúng $RatePerSec event/s trong $DurationSec giây bằng 1 kết nối psql liên tục (không tốn overhead spawn docker mỗi dòng).
$startEpoch = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$sqlLines = New-Object System.Collections.Generic.List[string]
for ($sec = 0; $sec -lt $DurationSec; $sec += 1) {
  for ($i = 0; $i -lt $RatePerSec; $i += 1) {
    $id = [guid]::NewGuid().ToString()
    $sqlLines.Add("INSERT INTO public.outbox_events (id, aggregate_type, aggregate_id, event_type, event_version, topic, payload) VALUES ('$id','attendance','$runTag-$sec-$i','AttendanceCheckedIn',1,'$Topic','{`"runTag`":`"$runTag`",`"seq`":$($sec*$RatePerSec+$i),`"status`":`"present`",`"distanceMeters`":12.5}'::jsonb);")
  }
  if ($sec -lt $DurationSec - 1) {
    $sqlLines.Add("SELECT pg_sleep(1);")
  }
}
$sqlFile = Join-Path $env:TEMP "$runTag-inserts.sql"
[System.IO.File]::WriteAllLines($sqlFile, $sqlLines, [System.Text.UTF8Encoding]::new($false))

Write-Output "=== Bắt đầu ghi $total events vào public.outbox_events ($RatePerSec/s) ==="
$sw = [System.Diagnostics.Stopwatch]::StartNew()
Get-Content $sqlFile -Raw | docker exec -i $PgContainer psql -q -v ON_ERROR_STOP=1 -U $PgUser -d $PgDb
$sw.Stop()
Write-Output "INSERT_ELAPSED_MS=$($sw.ElapsedMilliseconds)"

# Thu snapshot tài nguyên giữa/sau lượt bắn
docker stats --no-stream --format "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}" | Where-Object { $_ -match "postgres|kafka|connect" }

# Chờ consumer nhận đủ message (tối đa 60s)
Wait-Job $consumerJob -Timeout 60 | Out-Null
Stop-Job $consumerJob -ErrorAction SilentlyContinue | Out-Null
Remove-Job $consumerJob -Force -ErrorAction SilentlyContinue | Out-Null

# Lấy created_at thực tế trong PostgreSQL để tính latency end-to-end chính xác
$dbMapRaw = docker exec $PgContainer psql -U $PgUser -d $PgDb -t -A -F '|' -c "SELECT id, (EXTRACT(EPOCH FROM created_at)*1000)::bigint FROM public.outbox_events WHERE aggregate_id LIKE '$runTag-%';"
$createdMap = @{}
foreach ($l in $dbMapRaw) {
  if ($l -match '^([0-9a-f\-]{36})\|(\d+)$') {
    $createdMap[$matches[1]] = [int64]$matches[2]
  }
}

$latencies = New-Object System.Collections.Generic.List[double]
$uniqueIds = @{}
$hasSchemaWrapper = $false
if (Test-Path $consumerFile) {
  foreach ($l in (Get-Content $consumerFile)) {
    if ($l -match '^(\d+)\|.*id:([0-9a-f\-]{36})\t') {
      $recvMs = [int64]$matches[1]
      $id = $matches[2]
      if (-not $uniqueIds.ContainsKey($id) -and $createdMap.ContainsKey($id)) {
        $uniqueIds[$id] = $true
        $latencies.Add([double]($recvMs - $createdMap[$id]))
      }
      if ($l -match '"schema":') { $hasSchemaWrapper = $true }
    }
  }
}

$delivered = $uniqueIds.Count
Write-Output "DELIVERED=$delivered/$total HAS_SCHEMA_WRAPPER=$hasSchemaWrapper"
if ($latencies.Count -gt 0) {
  $sorted = $latencies | Sort-Object
  $avg = ($sorted | Measure-Object -Average).Average
  $p50 = $sorted[[int][math]::Floor($sorted.Count * 0.50)]
  $p95 = $sorted[[int][math]::Floor(($sorted.Count - 1) * 0.95)]
  $p99 = $sorted[[int][math]::Floor(($sorted.Count - 1) * 0.99)]
  $max = $sorted[-1]
  Write-Output ("CDC_LATENCY avg={0:N2}ms p50={1:N2}ms p95={2:N2}ms p99={3:N2}ms max={4:N2}ms" -f $avg, $p50, $p95, $p99, $max)
}

# Dọn file tạm
Remove-Item $sqlFile, $consumerFile -ErrorAction SilentlyContinue
