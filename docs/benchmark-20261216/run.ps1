param([string[]]$Cases=@('a300','b300','acap','b','b','acap','acap','b'),[switch]$Flush)
$ErrorActionPreference='Stop'
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'compose.yaml'))) {
  throw 'Benchmark archived. Run from a separate checkout of 359dffce0ced.'
}
Set-Location $PSScriptRoot
foreach($case in $Cases){
  $env:SIDE=$case.Substring(0,1)
  $env:MODE=if($case -eq 'atest'){'test'}else{'production'}
  $env:PERF=if($case -eq 'atest'){'true'}else{'false'}
  $env:USERS_COUNT=if($case.EndsWith('300')){'300'}else{'2550'}
  $project='gpsbench16'+[guid]::NewGuid().ToString('N').Substring(0,10)
  $files=@("-f","compose.yaml")
  if($case -eq "acap"){$files+=@("-f","capacity.yaml")}
  function Invoke-BenchCompose {
    docker compose -p $project @files @args
    if($LASTEXITCODE){throw "compose failed $args"}
  }
  Write-Output "START $case $project"
  try{
    Invoke-BenchCompose up -d --wait postgres redis
    Invoke-BenchCompose run --rm -T api pnpm exec prisma migrate deploy
    Invoke-BenchCompose up -d api
    Invoke-BenchCompose exec -T api node -e "const t=setInterval(()=>fetch('http://127.0.0.1:3000/').then(()=>process.exit(0)).catch(()=>{}),300);setTimeout(()=>process.exit(1),30000)"
    Invoke-BenchCompose run --rm -T api pnpm exec tsx scripts/prepare-load.ts
    Invoke-BenchCompose run --rm -T driver
    if($case -ne 'a300'){Invoke-BenchCompose run --rm -T api pnpm exec tsx scripts/verify-load.ts}
    if($Flush -and $env:USERS_COUNT -eq "2550"){
      $script=Get-Content ./flush.cjs -Raw
      Invoke-BenchCompose exec -T api node -e $script
      Invoke-BenchCompose run --rm -T -e VERIFY_PHASE=after-flush api pnpm exec tsx scripts/verify-load.ts
    }
    Write-Output "DONE $case"
  }catch{
    Invoke-BenchCompose logs --tail 15 api
    throw
  }finally{
    Invoke-BenchCompose down -v -t 1
  }
}
