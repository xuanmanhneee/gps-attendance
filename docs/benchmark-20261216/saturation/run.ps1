param([string[]]$Cases=@('aramp','bramp','cramp'))
$ErrorActionPreference="Stop"
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot '../compose.yaml'))) {
  throw 'Benchmark archived. Run from a separate checkout of 359dffce0ced.'
}
Set-Location $PSScriptRoot
$env:MODE='production'
$env:PERF='false'
foreach($case in $Cases){
  $env:SIDE=$case.Substring(0,1)
  $env:PROFILE=$case.Substring(1)
  $integrity=$case -in @('bnat','bintegrity','bcapacity','bdeadline','bcontrol','bretry')
  $classes=$integrity -or $case -in @('bclasses','bbusy','bpeak')
  $env:USERS_COUNT=if($classes){'3000'}else{'10000'}
  $a=$env:SIDE -eq 'a'
  $c=$env:SIDE -eq 'c'
  $env:ROLE=if($a){'api'}else{'all'}
  $env:POOL=if($a){'10'}else{'15'}
  $env:API_CPU=if($a -or $c){'1.4'}else{'2'}
  $env:API_RAM=if($a -or $c){'1280m'}else{'2048m'}
  $project='gpssat'+[guid]::NewGuid().ToString('N').Substring(0,10)
  $files=@('-f','../compose.yaml','-f','budget.yaml')
  if($classes){$files+=@('-f','classes.yaml')}
  if($integrity){
    if($case -in @('bcapacity','bdeadline')){$env:API_CPU='4'}
    $files+=@('-f','integrity.yaml')
  }
  if($a){$files+=@('-f','limit.yaml')}
  function Invoke-SatCompose {
    docker compose -p $project @files @args
    if($LASTEXITCODE){throw "compose failed $args"}
  }
  Write-Output "START $case $project"
  $services=@('api','postgres','redis')
  if($a){$services+='worker'}
  if($c){$services+='lms'}
  try{
    Invoke-SatCompose up -d --wait postgres redis
    Invoke-SatCompose run --rm -T api pnpm exec prisma migrate deploy
    Invoke-SatCompose up -d @services
    Invoke-SatCompose exec -T api node -e "setInterval(()=>fetch('http://127.0.0.1:3000/').then(()=>process.exit(0)).catch(()=>{}),300);setTimeout(()=>process.exit(1),30000)"
    if($c){Invoke-SatCompose exec -T lms deno eval (Get-Content seed.js -Raw)}
    Invoke-SatCompose run --rm -T api pnpm exec tsx scripts/prepare-load.ts
    foreach($service in $services){
      Invoke-SatCompose exec -u 0 -d -T $service sh -c ((Get-Content sample.sh -Raw).Replace("`r","")) sampler $service
    }
    Invoke-SatCompose run --rm -T driver
    if($classes -or $env:PROFILE -eq "minute" -or ($c -and $env:PROFILE -eq "edge")){
      $script=Get-Content ../flush.cjs -Raw
      docker compose -p $project @files exec -T api node -e $script
      Write-Output "FLUSH $case $LASTEXITCODE"
      if($classes -and $LASTEXITCODE){throw "Class verification failed"}
      Invoke-SatCompose exec -T postgres psql -U perf -d gps_attendance_loadtest -c "SELECT status, count(*),count(distinct user_id) FROM attendance_records GROUP BY status"
    }
    if($c -and $env:PROFILE -eq "edge"){
      Invoke-SatCompose exec -T api node -e "const {users,sessionId}=require('/perf-data/load-data.json');const db=new(require('ioredis'))(6379,'redis');db.hvals('attendance:buffer:'+sessionId).then(values=>{const ids=new Set(values.map(x=>JSON.parse(x)).filter(x=>x.status==='present').map(x=>x.userId));console.log(JSON.stringify({bufferAfter:values.length,presentAfter:ids.size,matchedAfter:users.filter(x=>ids.has(x.userId)).length}));db.disconnect()})"
    }
    Write-Output "DONE $case"
  }catch{
    Invoke-SatCompose ps -a
    Invoke-SatCompose logs --tail 8 @services
    throw
  }finally{Invoke-SatCompose down -v -t 1}
}
