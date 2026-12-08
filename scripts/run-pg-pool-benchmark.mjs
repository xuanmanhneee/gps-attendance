import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const composeChoice =
  process.argv
    .slice(2)
    .find((argument) => argument.startsWith('--compose='))
    ?.split('=')[1] ??
  process.env.BASELINE_COMPOSE ??
  'local';
if (!['local', 'linux'].includes(composeChoice)) {
  throw new Error('--compose must be local or linux');
}

const tiers = [
  { name: 'small', apiPoolMax: 2, workerPoolMax: 3 },
  { name: 'medium', apiPoolMax: 4, workerPoolMax: 6 },
  { name: 'large', apiPoolMax: 8, workerPoolMax: 12 },
];
const apiReplicas = 3;
const workerReplicas = 1;
const poolsPerProcess = 2;
const toolPoolMax = 1;
const adminReserve = 15;
const maxConnections = 100;
const p95LimitMs = Number(process.env.PERF_P95_MS ?? 250);
const matrixId = `pgpool-${new Date().toISOString().replace(/[-:.]/g, '')}-${process.pid}`;
const matrixRoot = path.join(root, 'runs', matrixId);
const logsRoot = path.join(matrixRoot, 'logs');
const configRoot = path.join(matrixRoot, 'config');
const baselineRunId = '20261207T062215418Z-22664';

function getBudget(tier) {
  const applicationConnections =
    poolsPerProcess *
    (apiReplicas * tier.apiPoolMax + workerReplicas * tier.workerPoolMax);
  return {
    applicationConnections,
    toolPoolMax,
    adminReserve,
    totalWithReserve: applicationConnections + toolPoolMax + adminReserve,
    withinLimit:
      applicationConnections + toolPoolMax + adminReserve < maxConnections,
  };
}

function readJson(filePath) {
  return readFile(filePath, 'utf8').then((text) => JSON.parse(text));
}

async function runTier(tier, skipBuild) {
  const runId = `${matrixId}-${tier.name}`;
  const logPath = path.join(logsRoot, `${tier.name}-runner.log`);
  const env = {
    ...process.env,
    BASELINE_RUN_ID: runId,
    BASELINE_COMPOSE: composeChoice,
    BASELINE_API_REPLICAS: String(apiReplicas),
    BASELINE_WORKER_REPLICAS: String(workerReplicas),
    BASELINE_REPETITIONS: '3',
    BASELINE_INTERNAL_RATE: '150',
    BASELINE_INTERNAL_SECONDS: '60',
    BASELINE_WARMUP_RATE: '40',
    BASELINE_WARMUP_SECONDS: '20',
    BASELINE_COOLDOWN_SECONDS: '15',
    BASELINE_STABILITY_MAX_DRIFT_PERCENT: '20',
    BASELINE_STABILITY_MAX_DRIFT_ABSOLUTE_MS: '5',
    PERF_DB_POOL_API_MAX: String(tier.apiPoolMax),
    PERF_DB_POOL_WORKER_MAX: String(tier.workerPoolMax),
    PERF_DB_POOL_TOOL_MAX: String(toolPoolMax),
    PERF_P95_MS: String(p95LimitMs),
  };
  const argumentsList = [
    path.join(root, 'scripts', 'run-perf-baseline.mjs'),
    '--internal-only',
    `--compose=${composeChoice}`,
    ...(skipBuild ? ['--skip-build'] : []),
  ];
  const child = spawn(process.execPath, argumentsList, {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    output += text;
    process.stdout.write(text);
  });
  child.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    output += text;
    process.stderr.write(text);
  });
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  await writeFile(logPath, output);
  const runDirectory = path.join(root, 'runs', runId);
  const resultPath = path.join(runDirectory, 'baseline-result.json');
  const runData = await readJson(resultPath).catch(() => null);
  return { tier, runId, runDirectory, exitCode, runData };
}

async function readPrometheusMax(runDirectory, metricName, caseId) {
  const pathName = path.join(
    runDirectory,
    'metrics',
    `prometheus-range-${metricName}-${caseId}.json`,
  );
  const result = await readJson(pathName).catch(() => null);
  const values = (result?.data?.result ?? []).flatMap((series) =>
    (series.values ?? []).map(([, value]) => Number(value)),
  );
  const finiteValues = values.filter(Number.isFinite);
  return finiteValues.length > 0 ? Math.max(...finiteValues) : null;
}

async function readActivityPeaks(runDirectory, caseId) {
  const pathName = path.join(
    runDirectory,
    'postgres',
    `pg_stat_activity_timeseries-${caseId}.jsonl`,
  );
  const lines = await readFile(pathName, 'utf8')
    .then((text) => text.split(/\r?\n/).filter(Boolean))
    .catch(() => []);
  const samples = lines.map((line) => JSON.parse(line));
  const maximum = (field) =>
    samples.length > 0
      ? Math.max(...samples.map((sample) => Number(sample[field] ?? 0)))
      : null;
  return {
    activeConnections: maximum('activeConnections'),
    idleConnections: maximum('idleConnections'),
    lockWaits: maximum('lockWaits'),
  };
}

async function readPostgresCpuMax(runDirectory) {
  const lines = await readFile(
    path.join(runDirectory, 'metrics', 'docker-stats.csv'),
    'utf8',
  )
    .then((text) => text.split(/\r?\n/).filter(Boolean).slice(1))
    .catch(() => []);
  const values = lines
    .map((line) => {
      const fields = line.split(',');
      return fields[1]?.includes('postgres-1')
        ? Number(fields[2]?.replace('%', ''))
        : null;
    })
    .filter(Number.isFinite);
  return values.length > 0 ? Math.max(...values) : null;
}

async function collectRunCases(run) {
  const cases = run.runData?.repetitions ?? [];
  return Promise.all(
    cases.map(async (result) => {
      const caseId = result.caseId;
      const [poolWaitP95, waitingClients, batchFlushP95, activity] =
        await Promise.all([
          readPrometheusMax(run.runDirectory, 'poolAcquireWaitP95', caseId),
          readPrometheusMax(run.runDirectory, 'poolWaitingClients', caseId),
          readPrometheusMax(run.runDirectory, 'batchFlushP95', caseId),
          readActivityPeaks(run.runDirectory, caseId),
        ]);
      return {
          tier: run.tier.name,
        profile: result.profile,
        iteration: result.iteration,
        caseId,
        runnerExitCode: run.exitCode,
        ok: result.ok,
        sent: result.k6?.sent ?? null,
        accepted: result.k6?.accepted ?? null,
        httpP95Ms: result.k6?.p95Ms ?? null,
        httpP99Ms: result.k6?.p99Ms ?? null,
        httpFailureRate: result.k6?.httpFailureRate ?? null,
        droppedIterations: result.k6?.droppedIterations ?? null,
        attempts: result.reconciliation?.attempts ?? null,
        attendanceRows: result.reconciliation?.attendanceRecords ?? null,
        history: result.reconciliation?.history ?? null,
        audit: result.reconciliation?.audit ?? null,
        duplicates: result.reconciliation?.duplicates ?? null,
        backlog: result.reconciliation?.backlog ?? null,
        tooManyClientsErrors: result.tooManyClientsErrors ?? null,
        poolWaitP95Ms: poolWaitP95 === null ? null : poolWaitP95 * 1000,
        maxPoolWaitingClients: waitingClients,
        batchFlushP95Ms: batchFlushP95 === null ? null : batchFlushP95 * 1000,
        ...activity,
      };
    }),
  );
}

function summarizeTier(run, cases, baselineDbCpuMax) {
  const internalCases = cases
    .filter((entry) => entry.profile === 'internal')
    .sort((left, right) => left.iteration - right.iteration);
  const p95Values = internalCases
    .map((entry) => entry.httpP95Ms)
    .filter(Number.isFinite);
  const minimumP95Ms = p95Values.length === 3 ? Math.min(...p95Values) : null;
  const maximumP95Ms = p95Values.length === 3 ? Math.max(...p95Values) : null;
  const absoluteSpreadMs =
    minimumP95Ms === null ? null : maximumP95Ms - minimumP95Ms;
  const relativeSpreadPercent =
    minimumP95Ms === null || minimumP95Ms <= 0
      ? null
      : (absoluteSpreadMs / minimumP95Ms) * 100;
  const stable =
    (relativeSpreadPercent !== null && relativeSpreadPercent <= 20) ||
    (absoluteSpreadMs !== null && absoluteSpreadMs <= 5);
  const maxLockWaits = Math.max(
    0,
    ...internalCases.map((entry) => entry.lockWaits ?? 0),
  );
  const dbCpuMax = readPostgresCpuMax(run.runDirectory);
  return dbCpuMax.then((maxDbCpuPct) => {
    const budget = getBudget(run.tier);
    const functionalPass =
      run.exitCode === 0 &&
      internalCases.length === 3 &&
      internalCases.every(
        (entry) =>
          entry.activeConnections !== null &&
          entry.idleConnections !== null &&
          entry.ok === true &&
          entry.sent === entry.accepted &&
          entry.attempts === entry.accepted &&
          entry.history === 2 * entry.attempts &&
          entry.audit === 2 * entry.attempts &&
          entry.duplicates === 0 &&
          entry.backlog === 0 &&
          entry.tooManyClientsErrors === 0 &&
          entry.httpFailureRate === 0 &&
          entry.droppedIterations === 0 &&
          entry.httpP95Ms < p95LimitMs,
      );
    const cpuDidNotIncrease =
      maxDbCpuPct !== null &&
      baselineDbCpuMax !== null &&
      maxDbCpuPct <= baselineDbCpuMax;
    const lockWaitDidNotIncrease = maxLockWaits === 0;
    return {
      name: run.tier.name,
      runId: run.runId,
      apiPoolMaxPerClient: run.tier.apiPoolMax,
      workerPoolMaxPerClient: run.tier.workerPoolMax,
      poolsPerProcess,
      budget,
      repeatedP95Ms: p95Values,
      absoluteSpreadMs,
      relativeSpreadPercent,
      stable,
      maxDbCpuPct,
      baselineDbCpuMaxPct: baselineDbCpuMax,
      cpuDidNotIncrease,
      maxLockWaits,
      lockWaitDidNotIncrease,
      poolWaitP95Ms: internalCases.map((entry) => entry.poolWaitP95Ms),
      maxPoolWaitingClients: Math.max(
        0,
        ...internalCases.map((entry) => entry.maxPoolWaitingClients ?? 0),
      ),
      activeConnectionsPeak: Math.max(
        0,
        ...internalCases.map((entry) => entry.activeConnections ?? 0),
      ),
      idleConnectionsPeak: Math.max(
        0,
        ...internalCases.map((entry) => entry.idleConnections ?? 0),
      ),
      maxBatchFlushP95Ms: Math.max(
        0,
        ...internalCases.map((entry) => entry.batchFlushP95Ms ?? 0),
      ),
      functionalPass,
      eligible:
        budget.withinLimit &&
        stable &&
        functionalPass &&
        cpuDidNotIncrease &&
        lockWaitDidNotIncrease,
      cases: internalCases,
    };
  });
}

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

async function main() {
  await mkdir(logsRoot, { recursive: true });
  await mkdir(configRoot, { recursive: true });
  const baselineDirectory = path.join(root, 'runs', baselineRunId);
  const baselineDbCpuMax = await readPostgresCpuMax(baselineDirectory);
  const runs = [];
  for (const [index, tier] of tiers.entries()) {
    const budget = getBudget(tier);
    if (!budget.withinLimit) {
      throw new Error(
        `${tier.name} pool budget ${budget.totalWithReserve} reaches PostgreSQL max_connections=${maxConnections}`,
      );
    }
    console.log(
      `[${tier.name}] API max=${tier.apiPoolMax}, Worker max=${tier.workerPoolMax}, total budget with reserve=${budget.totalWithReserve}/${maxConnections}`,
    );
    runs.push(await runTier(tier, index > 0));
  }

  const summaries = [];
  const caseRows = [];
  for (const run of runs) {
    const cases = await collectRunCases(run);
    caseRows.push(...cases);
    summaries.push(await summarizeTier(run, cases, baselineDbCpuMax));
  }
  const selected = summaries.find((summary) => summary.eligible) ?? null;
  const rollbackTier = tiers.find((tier) => tier.name === 'medium');
  if (!rollbackTier) {
    throw new Error('Medium pool tier is required as the safe rollback point');
  }
  const rollbackBudget = getBudget(rollbackTier);
  const rollback = {
    sourceRunId: baselineRunId,
    rollbackTier: rollbackTier.name,
    postgresMaxConnections: maxConnections,
    apiPoolMaxPerPrismaClient: rollbackTier.apiPoolMax,
    workerPoolMaxPerPrismaClient: rollbackTier.workerPoolMax,
    apiReplicas,
    workerReplicas,
    poolsPerProcess,
    toolPoolMax,
    applicationConnections: rollbackBudget.applicationConnections,
    adminReserve,
    totalWithReserve: rollbackBudget.totalWithReserve,
    baselineConfiguration: {
      apiPoolMaxPerPrismaClient: 15,
      workerPoolMaxPerPrismaClient: 15,
      applicationConnections:
        poolsPerProcess * (apiReplicas * 15 + workerReplicas * 15),
      totalWithReserve:
        poolsPerProcess * (apiReplicas * 15 + workerReplicas * 15) +
        toolPoolMax +
        adminReserve,
      withinLimit: false,
    },
  };
  const summariesByTier = new Map(
    summaries.map((summary) => [summary.name, summary]),
  );
  await writeFile(
    path.join(configRoot, 'postgres-pool-rollback.json'),
    `${JSON.stringify(rollback, null, 2)}\n`,
  );
  await writeFile(
    path.join(configRoot, 'docker-compose.perf.yml'),
    await readFile(path.join(root, 'docker-compose.perf.yml')),
  );
  const rows = caseRows.map((entry) =>
    [
      entry.tier,
      entry.iteration,
      entry.sent,
      entry.accepted,
      entry.httpP95Ms,
      entry.httpP99Ms,
      entry.httpFailureRate,
      entry.droppedIterations,
      entry.poolWaitP95Ms,
      entry.maxPoolWaitingClients,
      entry.activeConnections,
      entry.idleConnections,
      entry.lockWaits,
      entry.batchFlushP95Ms,
      entry.tooManyClientsErrors,
      entry.ok ? 'PASS' : 'FAIL',
      summariesByTier.get(entry.tier)?.eligible ? 'PASS' : 'FAIL',
    ]
      .map(csvEscape)
      .join(','),
  );
  const summaryMarkdown = [
    '# Phase 1 PostgreSQL pool benchmark',
    '',
    `- Matrix: \`${matrixId}\``,
    `- Baseline: \`${baselineRunId}\` (3 API replicas, 1 Worker, PostgreSQL max_connections=${maxConnections})`,
    `- Load: internal, 150 req/s for 60 s; 3 independent fixtures per tier; 15 s cooldown after flush`,
    `- Pool sizing accounts for two PrismaPg pools per process. Tool pool max=${toolPoolMax}; admin reserve=${adminReserve}.`,
    `- Stability criterion: relative P95 spread <=20% OR absolute spread <=5.0 ms.`,
    `- Baseline PostgreSQL CPU max: ${baselineDbCpuMax === null ? 'unavailable' : `${baselineDbCpuMax}%`}`,
    `- Selected lowest eligible tier: ${selected?.name ?? 'NONE'}`,
    '',
    '| Tier | API pool max | Worker pool max | Max connections incl reserve | P95 repeats (ms) | Spread ms / % | Pool wait P95 max (ms) | Waiting clients max | DB active / idle peak | Flush P95 max (ms) | DB CPU max / baseline % | Lock waits max | too many clients | Result |',
    '|---|---:|---:|---:|---|---|---:|---:|---:|---:|---|---:|---:|---|',
    ...summaries.map((summary) => {
      const maxWait = Math.max(
        0,
        ...summary.poolWaitP95Ms.filter(Number.isFinite),
      );
      return `| ${summary.name} | ${summary.apiPoolMaxPerClient} | ${summary.workerPoolMaxPerClient} | ${summary.budget.totalWithReserve} / ${maxConnections} | ${summary.repeatedP95Ms.join(', ') || '-'} | ${summary.absoluteSpreadMs?.toFixed(2) ?? '-'} / ${summary.relativeSpreadPercent?.toFixed(2) ?? '-'}% | ${maxWait.toFixed(3)} | ${summary.maxPoolWaitingClients} | ${summary.activeConnectionsPeak} / ${summary.idleConnectionsPeak} | ${summary.maxBatchFlushP95Ms.toFixed(2)} | ${summary.maxDbCpuPct ?? '-'} / ${summary.baselineDbCpuMaxPct ?? '-'} | ${summary.maxLockWaits} | ${summary.cases.reduce((count, entry) => count + (entry.tooManyClientsErrors ?? 0), 0)} | ${summary.eligible ? 'PASS' : 'FAIL'} |`;
    }),
    '',
    '## Gate notes',
    '',
    'A tier is eligible only when all three iterations reconcile with zero HTTP failures, dropped iterations, duplicates, backlog, and PostgreSQL too-many-clients errors; P95 is below the configured limit; repeatability meets the relative-or-absolute tolerance; the connection budget remains below max_connections; and lock waits and DB CPU do not exceed baseline observations.',
    '',
    `Safe rollback tier: medium (API 4 / Worker 6), with a total budget of ${rollback.totalWithReserve}/${maxConnections}. The original 15/15 baseline requires ${rollback.baselineConfiguration.totalWithReserve}/${maxConnections} and exceeds the limit.`,
    `Rollback details are recorded in [postgres-pool-rollback.json](./config/postgres-pool-rollback.json).`,
    '',
  ].join('\n');
  await writeFile(path.join(matrixRoot, 'phase1-summary.md'), summaryMarkdown);
  await writeFile(
    path.join(matrixRoot, 'phase1-summary.csv'),
    [
      'tier,repeat,sent,accepted,http_p95_ms,http_p99_ms,http_failure_rate,dropped,pool_wait_p95_ms,max_pool_waiting_clients,active_connections_peak,idle_connections_peak,lock_waits,batch_flush_p95_ms,too_many_clients_errors,result,tier_gate',
      ...rows,
    ].join('\n') + '\n',
  );
  await writeFile(
    path.join(matrixRoot, 'pool-matrix.json'),
    `${JSON.stringify(
      {
        matrixId,
        baselineRunId,
        composeChoice,
        configuration: {
          apiReplicas,
          workerReplicas,
          poolsPerProcess,
          toolPoolMax,
          adminReserve,
          maxConnections,
          p95LimitMs,
          cooldownSeconds: 15,
          repetitions: 3,
          internalRate: 150,
          internalSeconds: 60,
        },
        baselineDbCpuMax,
        rollback,
        selectedTier: selected?.name ?? null,
        tiers: summaries,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    `Pool matrix report written to runs/${matrixId}/phase1-summary.md`,
  );
  if (!selected) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
