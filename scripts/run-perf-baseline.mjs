import { execFileSync, spawn } from 'node:child_process';
import {
  appendFile,
  copyFile,
  cp,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const assembleRunId = args
  .find((argument) => argument.startsWith('--assemble='))
  ?.split('=')[1];
const continueFromRunId = args
  .find((argument) => argument.startsWith('--continue-from='))
  ?.split('=')[1];
const composeChoice =
  args.find((argument) => argument.startsWith('--compose='))?.split('=')[1] ??
  process.env.BASELINE_COMPOSE ??
  'local';
const dryRun = args.includes('--dry-run');
const skipBuild = args.includes('--skip-build');
const internalOnly = args.includes('--internal-only');
const laptopSoak = args.includes('--laptop-soak');
const k6Script = process.env.BASELINE_K6_SCRIPT?.trim() || 'rate.js';
const mixedReadGroup = process.env.MIXED_READ_GROUP?.trim() || 'all';
const readDiagnostic = k6Script === 'mixed-read-write.js' &&
  mixedReadGroup !== 'all';
if (laptopSoak && (internalOnly || continueFromRunId)) {
  throw new Error('--laptop-soak cannot be combined with --internal-only or --continue-from');
}
if (!['rate.js', 'mixed-read-write.js'].includes(k6Script)) {
  throw new Error(
    'BASELINE_K6_SCRIPT must be rate.js or mixed-read-write.js',
  );
}
if (k6Script === 'mixed-read-write.js' && !internalOnly) {
  throw new Error(
    'mixed-read-write.js is supported only with --internal-only',
  );
}
if (
  k6Script === 'mixed-read-write.js' &&
  !['all', 'polling', 'participant', 'admin'].includes(mixedReadGroup)
) {
  throw new Error(
    'MIXED_READ_GROUP must be all, polling, participant, or admin',
  );
}
const profileScope = laptopSoak
  ? 'laptop-soak'
  : internalOnly
    ? 'internal-only'
    : 'full';
if (!['local', 'linux'].includes(composeChoice)) {
  throw new Error('--compose must be local or linux');
}

const composeFile =
  composeChoice === 'linux'
    ? 'docker-compose.perf.linux.yml'
    : 'docker-compose.perf.yml';
const composeArgs = ['compose', '-f', composeFile];
const sharedPoolMax = process.env.PERF_DB_POOL_MAX?.trim();
process.env.PERF_DB_POOL_API_MAX =
  process.env.PERF_DB_POOL_API_MAX?.trim() || sharedPoolMax || '2';
process.env.PERF_DB_POOL_WORKER_MAX =
  process.env.PERF_DB_POOL_WORKER_MAX?.trim() || sharedPoolMax || '3';
process.env.PERF_DB_POOL_TOOL_MAX =
  process.env.PERF_DB_POOL_TOOL_MAX?.trim() || '1';
const config = {
  apiReplicas: laptopSoak ? 3 : Number(process.env.BASELINE_API_REPLICAS ?? 3),
  workerReplicas: laptopSoak
    ? 1
    : Number(process.env.BASELINE_WORKER_REPLICAS ?? 1),
  loadSessions: Number(
    process.env.BASELINE_LOAD_SESSIONS ?? (laptopSoak ? 10 : 1),
  ),
  repetitions: laptopSoak
    ? 1
    : Number(process.env.BASELINE_REPETITIONS ?? 3),
  p95Ms: Number(process.env.PERF_P95_MS ?? 250),
  warmupRate: laptopSoak
    ? 40
    : Number(process.env.BASELINE_WARMUP_RATE ?? 40),
  warmupSeconds: laptopSoak
    ? 20
    : Number(process.env.BASELINE_WARMUP_SECONDS ?? 20),
  internalRate: Number(process.env.BASELINE_INTERNAL_RATE ?? 150),
  internalSeconds: Number(process.env.BASELINE_INTERNAL_SECONDS ?? 60),
  networkRate: Number(process.env.BASELINE_NETWORK_RATE ?? 150),
  networkSeconds: Number(process.env.BASELINE_NETWORK_SECONDS ?? 60),
  soakRate: laptopSoak
    ? 100
    : Number(process.env.BASELINE_SOAK_RATE ?? 150),
  soakSeconds: laptopSoak
    ? 1800
    : Number(process.env.BASELINE_SOAK_SECONDS ?? 300),
  cooldownSeconds: laptopSoak
    ? 20
    : Number(process.env.BASELINE_COOLDOWN_SECONDS ?? 20),
  stabilityMaxDriftPercent: Number(
    process.env.BASELINE_STABILITY_MAX_DRIFT_PERCENT ?? 20,
  ),
  stabilityMaxDriftAbsoluteMs: Number(
    process.env.BASELINE_STABILITY_MAX_DRIFT_ABSOLUTE_MS ?? 5,
  ),
  networkDelayMs: Number(process.env.NETWORK_DELAY_MS ?? 50),
  networkJitterMs: Number(process.env.NETWORK_JITTER_MS ?? 10),
  networkLossPercent: Number(process.env.NETWORK_LOSS_PERCENT ?? 0),
};
if (laptopSoak) {
  process.env.PERF_DB_POOL_API_MAX = '2';
  process.env.PERF_DB_POOL_WORKER_MAX = '3';
  process.env.PERF_DB_POOL_TOOL_MAX = '1';
  process.env.WORKER_SHARDS = '2';
  process.env.ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD = '2000';
}

const positiveIntegerNames = [
  'apiReplicas',
  'workerReplicas',
  'loadSessions',
  'repetitions',
  'warmupRate',
  'warmupSeconds',
  'internalRate',
  'internalSeconds',
  'networkRate',
  'networkSeconds',
  'soakRate',
  'soakSeconds',
  'cooldownSeconds',
  'stabilityMaxDriftPercent',
];
for (const name of positiveIntegerNames) {
  if (!Number.isSafeInteger(config[name]) || config[name] < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
}
if (!Number.isFinite(config.p95Ms) || config.p95Ms <= 0) {
  throw new Error('PERF_P95_MS must be a positive number');
}
if (!laptopSoak && config.repetitions < (readDiagnostic ? 1 : 3)) {
  throw new Error(
    `BASELINE_REPETITIONS must be at least ${readDiagnostic ? 1 : 3}`,
  );
}
if (
  config.warmupRate < 30 ||
  config.warmupRate > 50 ||
  config.warmupSeconds < 15 ||
  config.warmupSeconds > 30
) {
  throw new Error('Warm-up must be 30-50 req/s for 15-30 seconds');
}
if (
  !Number.isFinite(config.networkLossPercent) ||
  config.networkLossPercent < 0 ||
  config.networkLossPercent > 100 ||
  !Number.isFinite(config.networkJitterMs) ||
  config.networkJitterMs < 0 ||
  !Number.isFinite(config.networkDelayMs) ||
  config.networkDelayMs < 0
) {
  throw new Error('Network emulation settings are invalid');
}
if (config.soakSeconds < 300) {
  throw new Error('BASELINE_SOAK_SECONDS must be at least 300 seconds');
}
for (const [profile, rate, duration] of [
  ['warmup', config.warmupRate, config.warmupSeconds],
  ['internal', config.internalRate, config.internalSeconds],
  ['network', config.networkRate, config.networkSeconds],
  ['soak', config.soakRate, config.soakSeconds],
]) {
  const fixtureUsers = rate * duration + Math.max(100, Math.ceil(rate * 0.05));
  if (fixtureUsers % config.loadSessions !== 0) {
    throw new Error(
      `${profile} fixture size ${fixtureUsers} must be divisible by BASELINE_LOAD_SESSIONS (${config.loadSessions})`,
    );
  }
}
if (config.cooldownSeconds < 15 || config.cooldownSeconds > 30) {
  throw new Error(
    'BASELINE_COOLDOWN_SECONDS must be between 15 and 30 seconds',
  );
}
if (config.stabilityMaxDriftPercent > 100) {
  throw new Error(
    'BASELINE_STABILITY_MAX_DRIFT_PERCENT must not exceed 100 percent',
  );
}
if (
  !Number.isFinite(config.stabilityMaxDriftAbsoluteMs) ||
  config.stabilityMaxDriftAbsoluteMs < 0
) {
  throw new Error(
    'BASELINE_STABILITY_MAX_DRIFT_ABSOLUTE_MS must be a non-negative number',
  );
}

function expectedRunCount(repetitions, scope = profileScope) {
  const measuredProfiles =
    scope === 'internal-only' || scope === 'laptop-soak' ? 1 : 3;
  return 1 + repetitions * measuredProfiles;
}

const runId =
  assembleRunId ??
  process.env.BASELINE_RUN_ID ??
  `${new Date().toISOString().replace(/[-:.]/g, '')}-${process.pid}`;
if (!/^[A-Za-z0-9._-]+$/.test(runId)) {
  throw new Error(
    'BASELINE_RUN_ID may contain only letters, numbers, dot, _ and -',
  );
}
const resultRoot = path.posix.join('.perf-results', runId);
const prometheusConfigRelativePath = path.posix.join(
  resultRoot,
  'prometheus.yml',
);
const prometheusUrl =
  process.env.BASELINE_PROMETHEUS_URL ??
  (composeChoice === 'linux'
    ? `http://${process.env.PERF_MONITORING_HOST_IP ?? '127.0.0.1'}:9090`
    : 'http://127.0.0.1:9090');
const repetitions = [];
let failures = [];
let warnings = [];
let infrastructureFailures = [];
let activePlan;
let runFinished = false;
let continuation = null;

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function recordInfrastructureFailure(caseId, category, detail) {
  if (
    infrastructureFailures.some(
      (failure) =>
        failure.caseId === caseId &&
        failure.category === category &&
        failure.detail === detail,
    )
  ) {
    return;
  }
  infrastructureFailures.push({ caseId, category, detail });
}

function recordInfrastructureError(caseId, error) {
  const detail = error instanceof Error ? error.message : String(error);
  const categories = classifyInfrastructureErrors(detail);
  for (const category of categories.length > 0
    ? categories
    : ['runner_infrastructure_error']) {
    recordInfrastructureFailure(caseId, category, detail);
  }
}

function classifyInfrastructureErrors(output, exitCode) {
  const text = String(output).toLowerCase();
  const categories = [];
  if (/502 bad gateway|bad gateway.*502|http(?: status)? 502/.test(text)) {
    categories.push('http_502');
  }
  if (/unexpected eof|\beof\b/.test(text)) categories.push('eof');
  if (/connection reset|reset by peer/.test(text)) {
    categories.push('connection_reset');
  }
  if (
    /dns lookup|dns resolution|could not resolve|name resolution/.test(text)
  ) {
    categories.push('dns_lookup_failed');
  }
  if (/connection refused/.test(text)) categories.push('connection_refused');
  if (
    /\b(?:timed out|i\/o timeout|timeout|deadline exceeded|context deadline exceeded)\b/.test(
      text,
    )
  ) {
    categories.push('timeout');
  }
  if (exitCode === 125 && categories.length === 0) {
    categories.push('docker_container_runtime_failure');
  }
  return [...new Set(categories)];
}

function getRunStatus(complete = false) {
  if (infrastructureFailures.length > 0) return 'INVALID_INFRA_INTERRUPTED';
  if (complete) {
    if (repetitions.length < expectedRunCount(config.repetitions))
      return 'INCOMPLETE';
    return failures.length > 0
      ? 'COMPLETED_WITH_THRESHOLD_FAILURES'
      : 'COMPLETED';
  }
  return 'IN_PROGRESS';
}

function calculateStability() {
  const profileNames =
    profileScope === 'internal-only'
      ? ['internal']
      : profileScope === 'laptop-soak'
        ? ['laptop-soak']
        : ['internal', 'network-rtt100', 'soak'];
  return profileNames.map((profile) => {
    const runs = repetitions
      .filter((result) => result.profile === profile && result.k6)
      .sort((left, right) => left.iteration - right.iteration);
    const p95Values = runs
      .map((result) => result.k6.p95Ms)
      .filter((value) => Number.isFinite(value));
    const enoughRuns = p95Values.length === config.repetitions;
    const minimumP95Ms = enoughRuns ? Math.min(...p95Values) : null;
    const maximumP95Ms = enoughRuns ? Math.max(...p95Values) : null;
    const absoluteSpreadMs =
      enoughRuns && minimumP95Ms !== null && maximumP95Ms !== null
        ? maximumP95Ms - minimumP95Ms
        : null;
    const driftPercent =
      enoughRuns && minimumP95Ms > 0
        ? ((maximumP95Ms - minimumP95Ms) / minimumP95Ms) * 100
        : null;
    return {
      profile,
      repeats: p95Values.length,
      p95Ms: p95Values,
      minimumP95Ms,
      maximumP95Ms,
      absoluteSpreadMs,
      maxToMinDriftPercent: driftPercent,
      monotonicIncrease:
        p95Values.length >= 2 &&
        p95Values.every(
          (value, index) => index === 0 || value >= p95Values[index - 1],
        ),
      thresholdPercent: config.stabilityMaxDriftPercent,
      thresholdAbsoluteMs: config.stabilityMaxDriftAbsoluteMs,
      assessed:
        profileScope !== 'laptop-soak' && config.repetitions >= 3,
      stable:
        profileScope !== 'laptop-soak' &&
        config.repetitions >= 3 &&
        enoughRuns &&
        ((driftPercent !== null &&
          driftPercent <= config.stabilityMaxDriftPercent) ||
          (absoluteSpreadMs !== null &&
            absoluteSpreadMs <= config.stabilityMaxDriftAbsoluteMs)),
    };
  });
}

function calculateGateCheck(complete = false) {
  const expectedRepetitions = expectedRunCount(config.repetitions);
  const stability = calculateStability();
  const allRunsRecorded =
    repetitions.length === expectedRepetitions &&
    repetitions.every((result) => result.k6 !== null);
  const integrityReconciled = repetitions.every((result) => {
    const reconciliation = result.reconciliation;
    return Boolean(
      reconciliation &&
      reconciliation.attempts === result.k6?.accepted &&
      result.k6?.sent === result.k6?.accepted &&
      result.k6?.completed === result.k6?.accepted &&
      reconciliation.integrity === reconciliation.attempts &&
      reconciliation.attendancePresent === reconciliation.attempts &&
      reconciliation.attendanceRecords === result.fixtureUsers &&
      reconciliation.attendancePresent + reconciliation.attendanceAbsent ===
        reconciliation.attendanceRecords &&
      reconciliation.history === reconciliation.attempts * 2 &&
      reconciliation.audit === reconciliation.attempts * 2 &&
      reconciliation.duplicates === 0 &&
      reconciliation.backlog === 0 &&
      reconciliation.pending === 0,
    );
  });
  const stabilityPassed =
    profileScope === 'laptop-soak'
      ? null
      : complete &&
        stability.length === (profileScope === 'internal-only' ? 1 : 3) &&
        stability.every((result) => result.stable);
  const performancePassed =
    allRunsRecorded && repetitions.every((result) => result.ok);
  const noInfrastructureInterruptions = infrastructureFailures.length === 0;
  const laptopSoakChecks =
    profileScope === 'laptop-soak'
      ? {
          noApplicationHttpErrors: repetitions.every(
            (result) =>
              result.k6 &&
              result.k6?.applicationHttpFailures === 0 &&
              result.k6?.backpressure503 === 0,
          ),
          no502OrTransportErrors: repetitions.every(
            (result) =>
              result.k6 &&
              result.k6?.infrastructureHttp502 === 0 &&
              result.k6?.infrastructureTransportFailures === 0,
          ),
          noDuplicates: repetitions.every(
            (result) =>
              result.reconciliation &&
              result.reconciliation.duplicates === 0,
          ),
          noBacklogAfterFlush: repetitions.every(
            (result) =>
              result.reconciliation &&
              result.reconciliation.backlog === 0,
          ),
          noTooManyClients: repetitions.every(
            (result) =>
              Number.isInteger(result.tooManyClientsErrors) &&
              result.tooManyClientsErrors === 0,
          ),
          resourceTelemetryCaptured: repetitions.every((result) =>
            ['backend-api', 'backend-worker', 'postgres', 'redis'].every(
              (service) =>
                (result.resourceSummary?.services?.[service]?.sampleCount ??
                  0) > 0,
            ),
          ),
        }
      : null;
  const laptopSoakPassed =
    laptopSoakChecks !== null &&
    complete &&
    allRunsRecorded &&
    noInfrastructureInterruptions &&
    integrityReconciled &&
    performancePassed &&
    Object.values(laptopSoakChecks).every(Boolean);
  return {
    allRunsRecorded,
    noInfrastructureInterruptions,
    integrityReconciled,
    stabilityThresholdPercent: config.stabilityMaxDriftPercent,
    stabilityThresholdAbsoluteMs: config.stabilityMaxDriftAbsoluteMs,
    stability,
    stabilityPassed,
    performancePassed,
    laptopSoakChecks,
    laptopSoakPassed,
    readyForPhase1:
      profileScope === 'full' &&
      complete &&
      allRunsRecorded &&
      noInfrastructureInterruptions &&
      integrityReconciled &&
      stabilityPassed &&
      performancePassed,
  };
}

function runCommand(commandArgs, options = {}) {
  const {
    env = {},
    logPath,
    capture = true,
    allowFailure = false,
    echo = false,
    timeoutMs,
  } = options;
  return new Promise((resolve, reject) => {
    const child = spawn('docker', commandArgs, {
      cwd: root,
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    const logChunks = [];
    let settled = false;
    let timeoutHandle;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (timeoutHandle) clearTimeout(timeoutHandle);
      void (async () => {
        const stdout = Buffer.concat(stdoutChunks).toString('utf8');
        const stderr = Buffer.concat(stderrChunks).toString('utf8');
        if (logPath) {
          await writeFile(logPath, Buffer.concat(logChunks));
        }
        if (error) throw error;
        if (result.timedOut && !allowFailure) {
          throw new Error(
            `docker ${commandArgs.join(' ')} timed out after ${timeoutMs}ms`,
          );
        }
        if (result.code !== 0 && !allowFailure) {
          throw new Error(
            `docker ${commandArgs.join(' ')} failed (${result.code}):\n${stderr.slice(-4000)}${stdout.slice(-2000)}`,
          );
        }
        resolve({ ...result, stdout, stderr });
      })().catch(reject);
    };
    timeoutHandle =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => {
            child.kill();
            child.stdout.destroy();
            child.stderr.destroy();
            child.unref();
            finish(undefined, { code: 124, timedOut: true });
          }, timeoutMs)
        : null;
    child.stdout.on('data', (chunk) => {
      if (capture) stdoutChunks.push(chunk);
      if (logPath) logChunks.push(chunk);
      if (echo) process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (capture) stderrChunks.push(chunk);
      if (logPath) logChunks.push(chunk);
      if (echo) process.stderr.write(chunk);
    });
    child.once('error', (error) => finish(error));
    child.once('close', (code) => {
      finish(undefined, { code: code ?? 1 });
    });
  });
}

function compose(commandArgs, options = {}) {
  const defaultTimeoutMs =
    commandArgs[0] === 'run'
      ? 240_000
      : commandArgs[0] === 'build'
        ? 600_000
        : commandArgs[0] === 'up'
          ? 240_000
          : commandArgs[0] === 'down'
            ? 90_000
            : 30_000;
  return runCommand([...composeArgs, ...commandArgs], {
    ...options,
    timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
  });
}

async function stopTimedOutK6Containers(serviceName) {
  const containers = await runCommand(
    [
      'ps',
      '-aq',
      '--filter',
      'label=com.docker.compose.project=gps-attendance-perf',
      '--filter',
      `label=com.docker.compose.service=${serviceName}`,
      '--filter',
      'label=com.docker.compose.oneoff=True',
    ],
    { allowFailure: true, timeoutMs: 15_000 },
  );
  if (containers.timedOut || containers.code !== 0) {
    throw new Error('Could not locate the timed-out k6 container for cleanup');
  }
  const ids = containers.stdout.split(/\r?\n/).filter(Boolean);
  if (ids.length === 0) return;
  const stopped = await runCommand(['stop', '--time', '5', ...ids], {
    allowFailure: true,
    timeoutMs: 15_000,
  });
  if (stopped.timedOut || stopped.code !== 0) {
    throw new Error(
      `Could not stop timed-out k6 container(s): ${ids.join(', ')}`,
    );
  }
}

async function writeJson(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

async function writeRunPrometheusConfig(outputDirectory) {
  const templatePath = path.join(root, 'infra', 'monitoring', 'prometheus.yml');
  const template = await readFile(templatePath, 'utf8');
  const runLabelCount = template.match(/replacement: local/g)?.length ?? 0;
  if (runLabelCount !== 2) {
    throw new Error(
      `Expected two Prometheus run_id relabel rules, found ${runLabelCount}`,
    );
  }

  const renderedConfig = template.replaceAll(
    'replacement: local',
    `replacement: "${runId}"`,
  );
  const outputPath = path.join(outputDirectory, 'prometheus.yml');
  await writeFile(outputPath, renderedConfig);
  process.env.PERF_PROMETHEUS_CONFIG = path
    .relative(root, outputPath)
    .split(path.sep)
    .join('/');
}

function parseLastJsonLine(output, predicate) {
  for (const line of output.split(/\r?\n/).reverse()) {
    try {
      const value = JSON.parse(line);
      if (predicate(value)) return value;
    } catch {
      // Compose status messages are not JSON.
    }
  }
  return undefined;
}

async function prometheusRequest(endpoint, params = {}) {
  const url = new URL(endpoint, prometheusUrl);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) {
    throw new Error(
      `Prometheus ${url.pathname} returned HTTP ${response.status}`,
    );
  }
  const body = await response.json();
  if (body.status !== 'success') {
    throw new Error(`Prometheus query failed: ${JSON.stringify(body.error)}`);
  }
  return body;
}

async function getTargets() {
  const response = await prometheusRequest('/api/v1/targets', {
    state: 'active',
  });
  return response.data.activeTargets;
}

function targetsByJob(targets, jobName) {
  return targets.filter((target) => target.labels.job === jobName);
}

async function assertScrapeTargets() {
  const deadline = Date.now() + 90_000;
  let latestTargets = [];
  while (Date.now() < deadline) {
    latestTargets = await getTargets();
    const apiTargets = targetsByJob(latestTargets, 'gps-attendance-api');
    const workerTargets = targetsByJob(latestTargets, 'gps-attendance-worker');
    const allApplicationTargets = [...apiTargets, ...workerTargets];
    if (
      apiTargets.length === config.apiReplicas &&
      workerTargets.length === config.workerReplicas &&
      allApplicationTargets.every(
        (target) =>
          target.health === 'up' && target.labels.run_id === runId,
      )
    ) {
      return latestTargets;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(
    `Prometheus target mismatch: expected ${config.apiReplicas} API and ${config.workerReplicas} worker targets; got ${JSON.stringify(
      latestTargets.map((target) => ({
        job: target.labels.job,
        instance: target.labels.instance,
        runId: target.labels.run_id,
        health: target.health,
      })),
    )}`,
  );
}

async function assertHttpReady(url, label) {
  const deadline = Date.now() + 90_000;
  let latestError = 'endpoint has not responded';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5_000),
      });
      if (response.ok) return;
      latestError = `HTTP ${response.status}`;
    } catch (error) {
      latestError = error instanceof Error ? error.message : String(error);
    }
    await delay(2000);
  }
  throw new Error(`${label} did not become healthy at ${url}: ${latestError}`);
}

async function assertComposeHealthy() {
  const ids = await compose(['ps', '--all', '-q']);
  const containerIds = ids.stdout.split(/\r?\n/).filter(Boolean);
  if (containerIds.length === 0) {
    throw new Error('Performance Compose stack has no containers');
  }
  const inspected = await runCommand(['inspect', ...containerIds]);
  const containers = JSON.parse(inspected.stdout);
  const expectedCounts = {
    postgres: 1,
    redis: 1,
    ...(composeChoice === 'local' ? { 'redis-cache': 1 } : {}),
    migrate: 1,
    'backend-api': config.apiReplicas,
    'backend-worker': config.workerReplicas,
    'load-balancer': 1,
    prometheus: 1,
    grafana: 1,
  };
  const actualCounts = Object.fromEntries(
    Object.keys(expectedCounts).map((service) => [service, 0]),
  );
  const unhealthy = [];
  for (const container of containers) {
    const service = container.Config.Labels?.['com.docker.compose.service'];
    if (!Object.hasOwn(actualCounts, service)) continue;
    actualCounts[service] += 1;
    if (service === 'migrate') {
      if (
        container.State.Status !== 'exited' ||
        container.State.ExitCode !== 0
      ) {
        unhealthy.push(`${service}: state=${container.State.Status}`);
      }
      continue;
    }
    if (container.State.Status !== 'running') {
      unhealthy.push(`${service}: state=${container.State.Status}`);
    } else if (
      container.State.Health &&
      container.State.Health.Status !== 'healthy'
    ) {
      unhealthy.push(`${service}: health=${container.State.Health.Status}`);
    }
  }
  for (const [service, expected] of Object.entries(expectedCounts)) {
    if (actualCounts[service] !== expected) {
      unhealthy.push(
        `${service}: expected ${expected} container(s), got ${actualCounts[service]}`,
      );
    }
  }
  if (unhealthy.length > 0) {
    throw new Error(
      `Performance Compose containers are not healthy: ${unhealthy.join('; ')}`,
    );
  }

  const grafanaHost = process.env.PERF_GRAFANA_HOST_IP ?? '127.0.0.1';
  const grafanaAddress =
    grafanaHost === '0.0.0.0' || grafanaHost === '::'
      ? '127.0.0.1'
      : grafanaHost;
  const grafanaPort = process.env.PERF_GRAFANA_PORT ?? '3301';
  await Promise.all([
    assertHttpReady(`${prometheusUrl}/api/v1/status/runtimeinfo`, 'Prometheus'),
    assertHttpReady(
      `http://${grafanaAddress}:${grafanaPort}/api/health`,
      'Grafana',
    ),
  ]);
}

async function assertMetricReplicas(activeTargets) {
  const checks = [
    {
      name: 'API queue backlog',
      job: 'gps-attendance-api',
      query:
        `count by (job, instance) (attendance_attempt_queue_backlog{job="gps-attendance-api",run_id="${runId}"})`,
    },
    {
      name: 'Worker queue backlog',
      job: 'gps-attendance-worker',
      query:
        `count by (job, instance) (attendance_attempt_queue_backlog{job="gps-attendance-worker",run_id="${runId}"})`,
    },
    {
      name: 'HTTP duration',
      job: 'gps-attendance-api',
      query:
        `count by (job, instance) (attendance_http_request_duration_seconds_count{job="gps-attendance-api",route="/v0/attendance/check-in",method="POST",run_id="${runId}"})`,
    },
    {
      name: 'batch flush duration',
      job: 'gps-attendance-worker',
      query:
        `count by (job, instance) (attendance_batch_flush_duration_seconds_count{job="gps-attendance-worker",run_id="${runId}"})`,
    },
    {
      name: 'API Event Loop delay',
      job: 'gps-attendance-api',
      query:
        `count by (job, instance) (gps_attendance_event_loop_delay_p95_seconds{job="gps-attendance-api",run_id="${runId}"})`,
    },
    {
      name: 'Worker Event Loop delay',
      job: 'gps-attendance-worker',
      query:
        `count by (job, instance) (gps_attendance_event_loop_delay_p95_seconds{job="gps-attendance-worker",run_id="${runId}"})`,
    },
    {
      name: 'API Event Loop utilization',
      job: 'gps-attendance-api',
      query:
        `count by (job, instance) (gps_attendance_event_loop_utilization{job="gps-attendance-api",run_id="${runId}"})`,
    },
    {
      name: 'Worker Event Loop utilization',
      job: 'gps-attendance-worker',
      query:
        `count by (job, instance) (gps_attendance_event_loop_utilization{job="gps-attendance-worker",run_id="${runId}"})`,
    },
    {
      name: 'API PostgreSQL pool',
      job: 'gps-attendance-api',
      query:
        `count by (job, instance) (gps_attendance_pg_pool_total_connections{job="gps-attendance-api",run_id="${runId}"})`,
    },
    {
      name: 'Worker PostgreSQL pool',
      job: 'gps-attendance-worker',
      query:
        `count by (job, instance) (gps_attendance_pg_pool_total_connections{job="gps-attendance-worker",run_id="${runId}"})`,
    },
    {
      name: 'API PostgreSQL pool wait gauge',
      job: 'gps-attendance-api',
      query:
        `count by (job, instance) (gps_attendance_pg_pool_waiting_clients{job="gps-attendance-api",run_id="${runId}"})`,
    },
    {
      name: 'Worker PostgreSQL pool wait gauge',
      job: 'gps-attendance-worker',
      query:
        `count by (job, instance) (gps_attendance_pg_pool_waiting_clients{job="gps-attendance-worker",run_id="${runId}"})`,
    },
  ];
  const expectedInstancesByJob = new Map([
    [
      'gps-attendance-api',
      new Set(
        targetsByJob(activeTargets, 'gps-attendance-api').map(
          (target) => target.labels.instance,
        ),
      ),
    ],
    [
      'gps-attendance-worker',
      new Set(
        targetsByJob(activeTargets, 'gps-attendance-worker').map(
          (target) => target.labels.instance,
        ),
      ),
    ],
  ]);
  const deadline = Date.now() + 90_000;
  let latest = [];
  while (Date.now() < deadline) {
    latest = await Promise.all(
      checks.map(async (check) => {
        const result = await prometheusRequest('/api/v1/query', {
          query: check.query,
        });
        const expectedInstances =
          expectedInstancesByJob.get(check.job) ?? new Set();
        const observedInstances = new Set(
          result.data.result
            .filter((series) => series.metric.job === check.job)
            .map((series) => series.metric.instance),
        );
        const instances = [...observedInstances].filter((instance) =>
          expectedInstances.has(instance),
        );
        return {
          ...check,
          expected: expectedInstances.size,
          instances,
          missingInstances: [...expectedInstances].filter(
            (instance) => !observedInstances.has(instance),
          ),
        };
      }),
    );
    if (latest.every((check) => check.missingInstances.length === 0)) {
      return latest;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(
    `Prometheus metrics missing from replicas: ${JSON.stringify(latest)}`,
  );
}

async function captureContainerManifest(outputDirectory) {
  const ids = await compose(['ps', '-q']);
  const composeStatus = await compose(['ps', '--all']);
  await writeFile(
    path.join(outputDirectory, 'docker-compose-ps.txt'),
    composeStatus.stdout,
  );
  const containerIds = ids.stdout.split(/\r?\n/).filter(Boolean);
  if (containerIds.length === 0) {
    throw new Error('No running Compose containers found');
  }
  const inspected = await runCommand(['inspect', ...containerIds]);
  const containers = JSON.parse(inspected.stdout).map((container) => ({
    name: container.Name.replace(/^\//, ''),
    image: container.Config.Image,
    imageId: container.Image,
    repoDigests: container.RepoDigests ?? [],
    status: container.State.Status,
    health: container.State.Health?.Status ?? null,
    nanoCpus: container.HostConfig.NanoCpus,
    memoryBytes: container.HostConfig.Memory,
  }));
  await writeJson(path.join(outputDirectory, 'container-manifest.json'), {
    composeFile,
    capturedAt: new Date().toISOString(),
    containers,
  });
  return containers;
}

async function captureHostManifest(outputDirectory) {
  const dockerInfoResult = await runCommand(['info', '--format', '{{json .}}']);
  const dockerInfo = JSON.parse(dockerInfoResult.stdout);
  const gitRevision = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const worktreeStatus = execFileSync('git', ['status', '--porcelain'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  await writeJson(path.join(outputDirectory, 'host-manifest.json'), {
    capturedAt: new Date().toISOString(),
    gitRevision,
    worktreeDirty: worktreeStatus.length > 0,
    nodeVersion: process.version,
    docker: {
      serverVersion: dockerInfo.ServerVersion,
      operatingSystem: dockerInfo.OperatingSystem,
      osType: dockerInfo.OSType,
      architecture: dockerInfo.Architecture,
      cpus: dockerInfo.NCPU,
      memoryBytes: dockerInfo.MemTotal,
      kernelVersion: dockerInfo.KernelVersion,
    },
    benchmarkConfig: config,
    resourceDefaults: {
      apiCpus:
        process.env.PERF_API_CPUS ??
        (composeChoice === 'linux' ? '4.0' : '2.0'),
      apiMemory:
        process.env.PERF_API_MEMORY ??
        (composeChoice === 'linux' ? '4g' : '2g'),
      workerCpus:
        process.env.PERF_WORKER_CPUS ??
        (composeChoice === 'linux' ? '2.0' : '2.0'),
      workerMemory:
        process.env.PERF_WORKER_MEMORY ??
        (composeChoice === 'linux' ? '2g' : '2g'),
      postgresCpus:
        process.env.PERF_DB_CPUS ?? (composeChoice === 'linux' ? '4.0' : '2.0'),
      postgresMemory:
        process.env.PERF_DB_MEMORY ?? (composeChoice === 'linux' ? '4g' : '2g'),
      redisCpus:
        process.env.PERF_REDIS_CPUS ??
        (composeChoice === 'linux' ? '2.0' : '1.0'),
      redisMemory:
        process.env.PERF_REDIS_MEMORY ??
        (composeChoice === 'linux' ? '1536m' : '512m'),
      dbPoolMax: process.env.PERF_DB_POOL_MAX ?? '2',
      dbPoolApiMax:
        process.env.PERF_DB_POOL_API_MAX ??
        process.env.PERF_DB_POOL_MAX ??
        '2',
      dbPoolWorkerMax:
        process.env.PERF_DB_POOL_WORKER_MAX ??
        process.env.PERF_DB_POOL_MAX ??
        '3',
      dbPoolToolMax: process.env.PERF_DB_POOL_TOOL_MAX ?? '1',
    },
    postgres: {
      image: 'postgres:16-alpine',
      database: 'gps_attendance_loadtest',
    },
    redis: { image: 'redis:7.4-alpine' },
    prometheus: { image: 'prom/prometheus:v3.5.0', url: prometheusUrl },
    grafana: { image: 'grafana/grafana:11.6.1' },
    k6: { image: 'grafana/k6:2.3.0' },
  });
}

async function runPsql(query) {
  const result = await compose([
    'exec',
    '-T',
    '-e',
    'PGAPPNAME=perf-runner-observer',
    'postgres',
    'psql',
    '-U',
    'perf',
    '-d',
    'gps_attendance_loadtest',
    '-v',
    'ON_ERROR_STOP=1',
    '-At',
    '-c',
    query,
  ]);
  return result.stdout.trim();
}

async function validatePostgres(outputDirectory) {
  await runPsql('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
  const state = await runPsql(
    "SELECT current_database() || '|' || current_setting('shared_preload_libraries') || '|' || EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements') || '|' || current_setting('server_version') || '|' || current_setting('max_connections') || '|' || current_setting('shared_buffers')",
  );
  const [
    database,
    preloadLibraries,
    extensionPresent,
    serverVersion,
    maxConnections,
    sharedBuffers,
  ] = state.split('|');
  const pgStatStatementsPresent = ['t', 'true'].includes(
    extensionPresent.toLowerCase(),
  );
  if (
    database !== 'gps_attendance_loadtest' ||
    !preloadLibraries.split(',').includes('pg_stat_statements') ||
    !pgStatStatementsPresent
  ) {
    throw new Error(`pg_stat_statements is not ready: ${state}`);
  }
  await writeJson(path.join(outputDirectory, 'postgres-baseline.json'), {
    database,
    preloadLibraries,
    pgStatStatements: pgStatStatementsPresent,
    serverVersion,
    maxConnections: Number(maxConnections),
    sharedBuffers,
  });
}

async function resetPostgresStats() {
  await runPsql('SELECT pg_stat_statements_reset()');
}

async function capturePostgresStats(outputDirectory) {
  const query =
    'SELECT queryid, calls, rows, round(total_exec_time::numeric, 3) AS total_exec_ms, round(mean_exec_time::numeric, 3) AS mean_exec_ms, shared_blks_hit, shared_blks_read, left(query, 1000) AS query FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 50';
  const result = await compose([
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'perf',
    '-d',
    'gps_attendance_loadtest',
    '-v',
    'ON_ERROR_STOP=1',
    '--csv',
    '-c',
    query,
  ]);
  await writeFile(
    path.join(outputDirectory, 'pg_stat_statements.csv'),
    result.stdout,
  );
}

async function capturePostgresActivity(outputDirectory) {
  const query = `SELECT json_build_object(
    'capturedAt', clock_timestamp(),
    'database', current_database(),
    'maxConnections', current_setting('max_connections')::integer,
    'openConnections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer'),
    'activeConnections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer' AND state = 'active'),
    'idleConnections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer' AND state = 'idle'),
    'lockWaits', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer' AND wait_event_type = 'Lock'),
    'sessions', COALESCE((
      SELECT json_agg(json_build_object(
        'pid', pid,
        'applicationName', application_name,
        'state', state,
        'waitEventType', wait_event_type,
        'waitEvent', wait_event,
        'backendStart', backend_start,
        'queryStart', query_start,
        'query', left(query, 1000)
      ) ORDER BY pid)
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND application_name IS DISTINCT FROM 'perf-runner-observer'
    ), '[]'::json)
  )`;
  const snapshot = JSON.parse(await runPsql(query));
  await writeJson(
    path.join(outputDirectory, 'pg_stat_activity.json'),
    snapshot,
  );
}

async function capturePostgresActivitySample(outputDirectory) {
  const query = `SELECT json_build_object(
    'capturedAt', clock_timestamp(),
    'maxConnections', current_setting('max_connections')::integer,
    'openConnections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer'),
    'activeConnections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer' AND state = 'active'),
    'idleConnections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer' AND state = 'idle'),
    'lockWaits', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IS DISTINCT FROM 'perf-runner-observer' AND wait_event_type = 'Lock'),
    'byApplicationName', COALESCE((
      SELECT json_agg(json_build_object(
        'applicationName', application_name,
        'open', connection_count,
        'active', active_count,
        'idle', idle_count,
        'lockWaits', lock_wait_count
      ) ORDER BY application_name)
      FROM (
        SELECT
          application_name,
          count(*) AS connection_count,
          count(*) FILTER (WHERE state = 'active') AS active_count,
          count(*) FILTER (WHERE state = 'idle') AS idle_count,
          count(*) FILTER (WHERE wait_event_type = 'Lock') AS lock_wait_count
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND application_name IS DISTINCT FROM 'perf-runner-observer'
        GROUP BY application_name
      ) AS application_activity
    ), '[]'::json)
  )`;
  const sample = JSON.parse(await runPsql(query));
  await appendFile(
    path.join(outputDirectory, 'pg_stat_activity_timeseries.jsonl'),
    `${JSON.stringify(sample)}\n`,
  );
}

async function startPostgresActivitySampler(outputDirectory, caseId) {
  await capturePostgresActivitySample(outputDirectory);
  let inFlight = false;
  const interval = setInterval(() => {
    if (inFlight) return;
    inFlight = true;
    void capturePostgresActivitySample(outputDirectory)
      .catch((error) => {
        const detail = `pg_stat_activity sampling failed: ${error instanceof Error ? error.message : error}`;
        failures.push(`${caseId}: ${detail}`);
        recordInfrastructureError(caseId, new Error(detail));
      })
      .finally(() => {
        inFlight = false;
      });
  }, 5_000);
  return async () => {
    clearInterval(interval);
    while (inFlight) {
      await delay(100);
    }
    await capturePostgresActivitySample(outputDirectory);
  };
}

async function captureRedisConfig(outputDirectory) {
  const result = await compose([
    'exec',
    '-T',
    'redis',
    'redis-cli',
    'CONFIG',
    'GET',
    'maxmemory',
    'maxmemory-policy',
    'appendonly',
    'appendfsync',
  ]);
  await writeFile(
    path.join(outputDirectory, 'redis-config.txt'),
    result.stdout,
  );
  const info = await compose([
    'exec',
    '-T',
    'redis',
    'redis-cli',
    'INFO',
    'server',
    'memory',
    'persistence',
    'stats',
  ]);
  await writeFile(path.join(outputDirectory, 'redis-info.txt'), info.stdout);
}

const redisActivitySampleScript = `
local memory = redis.call('INFO', 'memory')
local usedMemory = tonumber(string.match(memory, 'used_memory:(%d+)') or '0')
local peakMemory = tonumber(string.match(memory, 'used_memory_peak:(%d+)') or '0')
local openBuffers = redis.call('SMEMBERS', 'attendance:open-buffers')
local bufferRecords = 0
for _, sessionId in ipairs(openBuffers) do
  bufferRecords = bufferRecords + redis.call('HLEN', 'attendance:buffer:' .. sessionId)
end
local time = redis.call('TIME')
return cjson.encode({
  capturedAtMs = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000),
  usedMemoryBytes = usedMemory,
  usedMemoryPeakBytes = peakMemory,
  attemptQueueDepth = redis.call('ZCARD', 'attendance:attempts:queue'),
  pendingAttempts = redis.call('ZCARD', 'attendance:attempts:pending-index'),
  openBufferSessions = #openBuffers,
  attendanceBufferRecords = bufferRecords
})
`;

async function captureRedisActivitySample(outputDirectory) {
  const result = await compose([
    'exec',
    '-T',
    'redis',
    'redis-cli',
    '--raw',
    'EVAL',
    redisActivitySampleScript,
    '0',
  ]);
  const sample = JSON.parse(result.stdout.trim());
  if (
    !Number.isSafeInteger(sample.capturedAtMs) ||
    !Number.isSafeInteger(sample.usedMemoryBytes) ||
    !Number.isSafeInteger(sample.usedMemoryPeakBytes) ||
    !Number.isSafeInteger(sample.attemptQueueDepth) ||
    !Number.isSafeInteger(sample.pendingAttempts) ||
    !Number.isSafeInteger(sample.openBufferSessions) ||
    !Number.isSafeInteger(sample.attendanceBufferRecords)
  ) {
    throw new Error('Redis activity sample contains invalid values');
  }
  await appendFile(
    path.join(outputDirectory, 'redis-activity-timeseries.jsonl'),
    `${JSON.stringify({ runId, ...sample })}\n`,
  );
}

async function startRedisActivitySampler(outputDirectory, caseId) {
  await captureRedisActivitySample(outputDirectory);
  let inFlight = false;
  const interval = setInterval(() => {
    if (inFlight) return;
    inFlight = true;
    void captureRedisActivitySample(outputDirectory)
      .catch((error) => {
        const detail = `Redis activity sampling failed: ${error instanceof Error ? error.message : error}`;
        failures.push(`${caseId}: ${detail}`);
        recordInfrastructureError(caseId, new Error(detail));
      })
      .finally(() => {
        inFlight = false;
      });
  }, 5_000);
  return async () => {
    clearInterval(interval);
    while (inFlight) {
      await delay(100);
    }
    await captureRedisActivitySample(outputDirectory);
  };
}

async function capturePrometheus(outputDirectory, startTime, endTime) {
  const runLabel = `run_id="${runId}"`;
  const queries = {
    queueBacklog: `attendance_attempt_queue_backlog{${runLabel}}`,
    batchFlushCount: `attendance_batch_flush_duration_seconds_count{${runLabel}}`,
    batchFlushP95:
      `histogram_quantile(0.95, sum by (instance, le) (rate(attendance_batch_flush_duration_seconds_bucket{${runLabel}}[1m])))`,
    checkInHttpCount:
      `attendance_http_request_duration_seconds_count{route="/v0/attendance/check-in",method="POST",${runLabel}}`,
    checkInHttpP95:
      `histogram_quantile(0.95, sum by (instance, le) (rate(attendance_http_request_duration_seconds_bucket{route="/v0/attendance/check-in",method="POST",${runLabel}}[1m])))`,
    eventLoopDelayP95: `gps_attendance_event_loop_delay_p95_seconds{${runLabel}}`,
    eventLoopDelayP99: `gps_attendance_event_loop_delay_p99_seconds{${runLabel}}`,
    eventLoopUtilization: `gps_attendance_event_loop_utilization{${runLabel}}`,
    poolWaitingClients: `gps_attendance_pg_pool_waiting_clients{${runLabel}}`,
    poolAcquireWaitP95:
      `histogram_quantile(0.95, sum by (instance, pool, le) (rate(gps_attendance_pg_pool_acquire_wait_seconds_bucket{${runLabel}}[1m])))`,
  };
  const targets = await getTargets();
  await writeJson(
    path.join(outputDirectory, 'prometheus-targets.json'),
    targets,
  );
  for (const [name, query] of Object.entries(queries)) {
    const result = await prometheusRequest('/api/v1/query_range', {
      query,
      start: startTime,
      end: endTime,
      step: '2s',
    });
    await writeJson(
      path.join(outputDirectory, `prometheus-${name}.json`),
      result,
    );
  }
}

async function captureDockerStats(outputDirectory) {
  const projectName =
    composeChoice === 'linux'
      ? 'gps-attendance-perf-linux'
      : 'gps-attendance-perf';
  const filePath = path.join(outputDirectory, 'docker-stats.csv');
  let result;
  let lastError = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const ids = await runCommand(
        [
          'ps',
          '--filter',
          `label=com.docker.compose.project=${projectName}`,
          '-q',
        ],
        { allowFailure: true, timeoutMs: 15_000 },
      );
      if (ids.code !== 0) {
        lastError = ids.timedOut
          ? 'Docker container discovery timed out after 15s'
          : ids.stderr;
      } else {
        const containerIds = ids.stdout.split(/\r?\n/).filter(Boolean);
        if (containerIds.length === 0) {
          lastError = 'no running performance containers found';
        } else {
          result = await runCommand(
            [
              'stats',
              '--no-stream',
              '--format',
              '{{.Name}},{{.CPUPerc}},{{.MemUsage}},{{.MemPerc}},{{.NetIO}},{{.BlockIO}}',
              ...containerIds,
            ],
            { allowFailure: true, timeoutMs: 15_000 },
          );
          if (result.code === 0) break;
          lastError = result.timedOut
            ? 'Docker stats command timed out after 15s'
            : result.stderr;
        }
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    if (
      attempt < 4 &&
      /no such container|eof|502|bad gateway|connection reset|timed out|timeout/i.test(
        lastError,
      )
    ) {
      console.warn(
        `Transient Docker stats error; retrying (${attempt + 1}/5): ${lastError.trim()}`,
      );
      await delay(Math.min(1000 * 2 ** attempt, 8000));
      continue;
    }
    break;
  }
  if (!result || result.code !== 0) {
    const message = `Docker stats sampling failed: ${lastError.slice(-4000)}`;
    const categories = classifyInfrastructureErrors(message, result?.code);
    for (const category of categories.length > 0
      ? categories
      : ['docker_api_error']) {
      recordInfrastructureFailure(
        path.basename(outputDirectory),
        category,
        message,
      );
    }
    throw new Error(message);
  }
  try {
    await readFile(filePath);
  } catch {
    await writeFile(
      filePath,
      'timestamp,container,cpu,memory,memory_percent,network_io,block_io\n',
    );
  }
  const rows = result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((row) => `${new Date().toISOString()},${row}`)
    .join('\n');
  if (rows) await appendFile(filePath, `${rows}\n`);
}

function dockerMemoryToBytes(value) {
  const memoryValue = value.split('/')[0].trim();
  const match = memoryValue.match(/^([\d.]+)\s*(B|kB|MB|GB|TB|KiB|MiB|GiB|TiB)?$/);
  if (!match) return null;
  const units = {
    B: 1,
    kB: 1_000,
    MB: 1_000_000,
    GB: 1_000_000_000,
    TB: 1_000_000_000_000,
    KiB: 1_024,
    MiB: 1_048_576,
    GiB: 1_073_741_824,
    TiB: 1_099_511_627_776,
  };
  return Number(match[1]) * units[match[2] ?? 'B'];
}

async function writeDockerResourceSummary(outputDirectory) {
  const statsText = await readFile(
    path.join(outputDirectory, 'docker-stats.csv'),
    'utf8',
  );
  const rows = parseCsv(statsText);
  const headers = rows[0] ?? [];
  const indexes = Object.fromEntries(headers.map((header, index) => [header, index]));
  const requiredHeaders = [
    'timestamp',
    'container',
    'cpu',
    'memory',
  ];
  if (requiredHeaders.some((header) => indexes[header] === undefined)) {
    throw new Error('Docker stats CSV is missing required resource columns');
  }

  const serviceNames = ['backend-api', 'backend-worker', 'postgres', 'redis'];
  const samplesByTimestamp = new Map();
  let containerSamples = 0;
  for (const row of rows.slice(1)) {
    const container = row[indexes.container] ?? '';
    const service = serviceNames.find((name) =>
      container.includes(`-${name}-`),
    );
    if (!service) continue;

    const timestamp = row[indexes.timestamp];
    const cpuPercent = Number((row[indexes.cpu] ?? '').replace('%', ''));
    const memoryBytes = dockerMemoryToBytes(row[indexes.memory] ?? '');
    if (!Number.isFinite(cpuPercent) || memoryBytes === null) continue;

    const byService = samplesByTimestamp.get(timestamp) ?? new Map();
    const sample = byService.get(service) ?? {
      cpuPercent: 0,
      memoryBytes: 0,
      containers: new Set(),
    };
    sample.cpuPercent += cpuPercent;
    sample.memoryBytes += memoryBytes;
    sample.containers.add(container);
    byService.set(service, sample);
    samplesByTimestamp.set(timestamp, byService);
    containerSamples += 1;
  }

  const timestamps = [...samplesByTimestamp.keys()].sort();
  const series = Object.fromEntries(
    serviceNames.map((service) => [
      service,
      timestamps.map((timestamp) => samplesByTimestamp.get(timestamp).get(service) ?? null),
    ]),
  );
  const services = Object.fromEntries(
    serviceNames.map((service) => {
      const values = series[service].filter(Boolean);
      const peakCpu = values.reduce(
        (peak, sample) =>
          sample.cpuPercent > (peak?.cpuPercent ?? -Infinity) ? sample : peak,
        null,
      );
      const peakMemory = values.reduce(
        (peak, sample) =>
          sample.memoryBytes > (peak?.memoryBytes ?? -Infinity)
            ? sample
            : peak,
        null,
      );
      return [
        service,
        {
          sampleCount: values.length,
          containerCount: new Set(values.flatMap((sample) => [...sample.containers])).size,
          peakCpuPercent: peakCpu ? Number(peakCpu.cpuPercent.toFixed(2)) : null,
          peakCpuAt: peakCpu
            ? timestamps[series[service].indexOf(peakCpu)]
            : null,
          peakMemoryMiB: peakMemory
            ? Number((peakMemory.memoryBytes / 1_048_576).toFixed(2))
            : null,
          peakMemoryAt: peakMemory
            ? timestamps[series[service].indexOf(peakMemory)]
            : null,
        },
      ];
    }),
  );
  const resourceSummary = {
    sampleIntervalSeconds: 10,
    timestampCount: timestamps.length,
    containerSamples,
    aggregation: 'API values are summed across running replicas at each sample.',
    services,
  };
  await writeJson(
    path.join(outputDirectory, 'resource-peaks.json'),
    resourceSummary,
  );

  const colors = {
    'backend-api': '#2563eb',
    'backend-worker': '#16a34a',
    postgres: '#d97706',
    redis: '#dc2626',
  };
  const chartWidth = 1120;
  const plotLeft = 100;
  const plotRight = 1080;
  const plotWidth = plotRight - plotLeft;
  const pointsFor = (service, field, top, height, maximum) =>
    series[service]
      .map((sample, index) => {
        if (!sample) return null;
        const x =
          plotLeft +
          (timestamps.length <= 1
            ? 0
            : (index / (timestamps.length - 1)) * plotWidth);
        const value = field === 'memoryBytes'
          ? sample.memoryBytes / 1_048_576
          : sample.cpuPercent;
        const y = top + height - (value / maximum) * height;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter(Boolean)
      .join(' ');
  const drawPanel = (title, field, top, height, unit) => {
    const values = serviceNames.flatMap((service) =>
      series[service]
        .filter(Boolean)
        .map((sample) =>
          field === 'memoryBytes'
            ? sample.memoryBytes / 1_048_576
            : sample.cpuPercent,
        ),
    );
    const maximum = Math.max(1, Math.ceil(Math.max(0, ...values) / 4) * 4);
    const grid = Array.from({ length: 5 }, (_, index) => {
      const y = top + (height / 4) * index;
      const label = Math.round(maximum * (1 - index / 4));
      return `<line x1="${plotLeft}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="#e2e8f0"/><text x="${plotLeft - 12}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="12">${label} ${unit}</text>`;
    }).join('');
    const lines = serviceNames
      .map(
        (service) =>
          `<polyline fill="none" stroke="${colors[service]}" stroke-width="2" points="${pointsFor(service, field, top, height, maximum)}"/>`,
      )
      .join('');
    return `<text x="${plotLeft}" y="${top - 14}" fill="#0f172a" font-size="16" font-weight="600">${title}</text>${grid}${lines}`;
  };
  const legend = serviceNames
    .map(
      (service, index) =>
        `<g transform="translate(${plotLeft + index * 235},594)"><line x1="0" y1="0" x2="20" y2="0" stroke="${colors[service]}" stroke-width="3"/><text x="28" y="4" fill="#334155" font-size="12">${service}</text></g>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${chartWidth}" height="620" viewBox="0 0 ${chartWidth} 620"><rect width="100%" height="100%" fill="white"/><text x="${plotLeft}" y="24" fill="#0f172a" font-size="18" font-weight="700">Container resource usage</text>${drawPanel('CPU peak over time (Docker %; API replicas summed)', 'cpuPercent', 65, 190, '%')}${drawPanel('Memory usage over time (replicas summed)', 'memoryBytes', 330, 190, 'MiB')}${legend}<text x="${plotLeft}" y="618" fill="#64748b" font-size="11">${timestamps[0] ?? ''} — ${timestamps[timestamps.length - 1] ?? ''}; raw samples in docker-stats.csv</text></svg>`;
  await writeFile(path.join(outputDirectory, 'resource-usage.svg'), svg);
  return resourceSummary;
}

async function startDockerStatsSampler(outputDirectory, caseId) {
  await captureDockerStats(outputDirectory);
  let inFlight = false;
  const interval = setInterval(() => {
    if (inFlight) return;
    inFlight = true;
    void captureDockerStats(outputDirectory)
      .catch((error) => {
        failures.push(
          `${caseId}: ${error instanceof Error ? error.message : error}`,
        );
      })
      .finally(() => {
        inFlight = false;
      });
  }, 10_000);
  return async () => {
    clearInterval(interval);
    while (inFlight) {
      await delay(100);
    }
    await captureDockerStats(outputDirectory);
  };
}

async function captureComposeLogs(outputDirectory, since) {
  await compose(['logs', '--no-color', '--timestamps', '--since', since], {
    capture: false,
    logPath: path.join(outputDirectory, 'compose.log'),
    timeoutMs: 30_000,
  });
}

function makeEnvironment(overrides = {}) {
  return {
    ...process.env,
    PERF_RESULTS_DIR: overrides.resultsDirectory ?? resultRoot,
    PERF_P95_MS: String(config.p95Ms),
    LOAD_DATA_PATH: '/perf-data/load-data.json',
    LOAD_SESSIONS: String(config.loadSessions),
    LOAD_SCENARIO: 'standard',
    LOAD_REVIEW_WINDOW_SECONDS: '10',
    VERIFY_TIMEOUT_MS: '180000',
    NETWORK_DELAY_MS: String(config.networkDelayMs),
    NETWORK_JITTER_MS: String(config.networkJitterMs),
    NETWORK_LOSS_PERCENT: String(config.networkLossPercent),
    ...overrides,
  };
}

function readMetric(summary, metricName, field) {
  return summary?.metrics?.[metricName]?.values?.[field] ?? null;
}

function readMetricCount(summary, metricName) {
  return readMetric(summary, metricName, 'count') ?? 0;
}

function readCounterMetric(summary, metricName) {
  const metric = summary?.metrics?.[metricName];
  if (metric?.type === 'counter') {
    return Number.isSafeInteger(metric.values?.count) ? metric.values.count : 0;
  }
  return readMetric(summary, metricName, 'count') ?? 0;
}

async function verifyPhase({
  caseId,
  phase,
  sharedEnv,
  outputDirectory,
  expectedAttempts,
  expectedPresent,
}) {
  const reportName =
    phase === 'before-flush'
      ? 'verify-before-flush.json'
      : 'verify-after-flush.json';
  const result = await compose(['run', '--rm', '--no-deps', 'verify'], {
    env: {
      ...sharedEnv,
      VERIFY_EXPECTED_ATTEMPTS: String(expectedAttempts),
      VERIFY_EXPECTED_PRESENT: String(expectedPresent),
      VERIFY_PHASE: phase,
      VERIFY_REPORT_PATH: `/results/${reportName}`,
    },
    logPath: path.join(
      outputDirectory,
      `${reportName.replace('.json', '')}.log`,
    ),
    allowFailure: true,
  });
  let report = null;
  if (result.timedOut) {
    const detail = `${phase} verification command timed out`;
    failures.push(`${caseId}: ${detail}`);
    recordInfrastructureFailure(caseId, 'timeout', detail);
    return { exitCode: result.code, report };
  }
  try {
    report = JSON.parse(
      await readFile(path.join(outputDirectory, reportName), 'utf8'),
    );
  } catch {
    failures.push(`${caseId}: ${phase} verification report missing`);
  }
  return { exitCode: result.code, report };
}

async function runCase({
  profile,
  iteration,
  rate,
  durationSeconds,
  useNetworkShaping,
}) {
  const caseId = `${profile}-r${String(iteration).padStart(2, '0')}`;
  const relativeResultsDirectory = path.posix.join(resultRoot, caseId);
  const outputDirectory = path.resolve(root, relativeResultsDirectory);
  await mkdir(outputDirectory, { recursive: true });
  const expectedRequests = rate * durationSeconds;
  const fixtureUsers = expectedRequests + Math.max(100, Math.ceil(rate * 0.05));
  const p95ThresholdMs =
    profile === 'warmup' ? Number.MAX_SAFE_INTEGER : config.p95Ms;
  if (fixtureUsers % config.loadSessions !== 0) {
    throw new Error(
      `Fixture user count ${fixtureUsers} must be divisible by BASELINE_LOAD_SESSIONS (${config.loadSessions})`,
    );
  }
  const sessionMinutes = Math.ceil(durationSeconds / 60) + 15;
  const startedAt = new Date();
  let measurementStartSeconds = null;
  let prepareResult;
  let k6ExitCode = null;
  let beforeVerifyExitCode = null;
  let afterVerifyExitCode = null;
  let scheduleFlushExitCode = null;
  let summary = null;
  let beforeVerify = null;
  let afterVerify = null;
  let fixturePrepared = false;
  let expectedAttempts = 0;
  let expectedPresent = 0;
  let stopStatsSampler;
  let stopPostgresActivitySampler;
  let stopRedisActivitySampler;
  let resourceSummary = null;
  const k6Service = useNetworkShaping ? 'load-mobile-network' : 'load';
  let k6TimedOut = false;
  let skipContainerFollowUp = false;
  const caseInfrastructureFailures = [];
  const sharedEnv = makeEnvironment({
    PERF_RESULTS_DIR: relativeResultsDirectory,
    LOAD_USERS: String(fixtureUsers),
    LOAD_SESSION_MINUTES: String(sessionMinutes),
    RATE_PER_SEC: String(rate),
    RATE_DURATION_SECONDS: String(durationSeconds),
    LOAD_DURATION: `${durationSeconds}s`,
    K6_SCRIPT: k6Script,
    MIXED_READ_GROUP: mixedReadGroup,
    PERF_P95_MS: String(p95ThresholdMs),
    P95_MS: String(p95ThresholdMs),
    MIXED_ORGANIZER_POLL_VUS: String(
      process.env.MIXED_ORGANIZER_POLL_VUS ?? 5,
    ),
    MIXED_ROSTER_DETAIL_VUS: String(
      process.env.MIXED_ROSTER_DETAIL_VUS ?? 5,
    ),
    MIXED_READ_API_VUS: String(process.env.MIXED_READ_API_VUS ?? 20),
    MIXED_ADMIN_READ_VUS: String(process.env.MIXED_ADMIN_READ_VUS ?? 5),
    MIXED_ORGANIZER_POLL_INTERVAL_SECONDS: String(
      process.env.MIXED_ORGANIZER_POLL_INTERVAL_SECONDS ?? 2,
    ),
    MIXED_ROSTER_DETAIL_INTERVAL_SECONDS: String(
      process.env.MIXED_ROSTER_DETAIL_INTERVAL_SECONDS ?? 2,
    ),
    MIXED_READ_INTERVAL_SECONDS: String(
      process.env.MIXED_READ_INTERVAL_SECONDS ?? 1,
    ),
    MIXED_ADMIN_READ_INTERVAL_SECONDS: String(
      process.env.MIXED_ADMIN_READ_INTERVAL_SECONDS ?? 2,
    ),
  });

  console.log(
    `[${caseId}] Preparing ${fixtureUsers} fixture users across ${config.loadSessions} sessions for ${rate} req/s x ${durationSeconds}s`,
  );
  try {
    prepareResult = await compose(['run', '--rm', '--no-deps', 'prepare'], {
      env: sharedEnv,
      logPath: path.join(outputDirectory, 'prepare.log'),
    });
    const fixtureInfo = parseLastJsonLine(prepareResult.stdout, (value) =>
      Number.isSafeInteger(value.sessionId),
    );
    if (!fixtureInfo) {
      throw new Error('Could not read the generated fixture session ID');
    }
    fixturePrepared = true;
    await writeJson(path.join(outputDirectory, 'fixture.json'), {
      ...fixtureInfo,
      users: fixtureUsers,
      expectedRequests,
      rate,
      durationSeconds,
    });
    await resetPostgresStats();
    await assertScrapeTargets();

    console.log(
      `[${caseId}] Running k6 ${useNetworkShaping ? 'with' : 'without'} network shaping`,
    );
    stopStatsSampler = await startDockerStatsSampler(outputDirectory, caseId);
    stopPostgresActivitySampler = await startPostgresActivitySampler(
      outputDirectory,
      caseId,
    );
    stopRedisActivitySampler = await startRedisActivitySampler(
      outputDirectory,
      caseId,
    );
    measurementStartSeconds = Date.now() / 1000;
    const k6TimeoutMs = Math.max(180_000, (durationSeconds + 120) * 1000);
    const k6Result = await compose(['run', '--rm', '--no-deps', k6Service], {
      env: sharedEnv,
      logPath: path.join(outputDirectory, 'k6.log'),
      allowFailure: true,
      timeoutMs: k6TimeoutMs,
    });
    k6ExitCode = k6Result.code;
    if (k6Result.timedOut) {
      k6TimedOut = true;
      throw new Error(`k6 runner command timed out after ${k6TimeoutMs}ms`);
    }
    const k6Log = await readFile(
      path.join(outputDirectory, 'k6.log'),
      'utf8',
    ).catch(() => '');
    const k6ErrorText = `${k6Result.stdout}\n${k6Result.stderr}\n${k6Log}`;
    for (const category of classifyInfrastructureErrors(
      k6ErrorText,
      k6ExitCode,
    )) {
      const detail = `k6 runner reported ${category}`;
      caseInfrastructureFailures.push({ category, detail });
      recordInfrastructureFailure(caseId, category, detail);
    }

    const k6SummaryPath = path.join(outputDirectory, 'k6-summary.json');
    try {
      summary = JSON.parse(await readFile(k6SummaryPath, 'utf8'));
    } catch {
      throw new Error('k6 did not create its summary JSON');
    }
    const sentCount = readMetric(summary, 'check_in_sent', 'count');
    const completedCount = readMetric(summary, 'check_in_completed', 'count');
    const acceptedCount = readCounterMetric(summary, 'check_in_accepted');
    if (
      !Number.isSafeInteger(sentCount) ||
      !Number.isSafeInteger(completedCount) ||
      !Number.isSafeInteger(acceptedCount) ||
      completedCount > sentCount ||
      acceptedCount > completedCount
    ) {
      throw new Error('k6 summary is missing valid check-in counters');
    }
    const infrastructureMetricCategories = [
      ['http_502', 'check_in_infrastructure_http_502'],
      ['transport_failure', 'check_in_infrastructure_transport_failures'],
      ['eof', 'check_in_infrastructure_eof'],
      ['connection_reset', 'check_in_infrastructure_connection_reset'],
      ['dns_lookup_failed', 'check_in_infrastructure_dns_lookup'],
      ['timeout', 'check_in_infrastructure_timeout'],
    ];
    for (const [category, metricName] of infrastructureMetricCategories) {
      const count = readMetricCount(summary, metricName);
      if (count > 0) {
        const detail = `${count} request(s) classified as ${category}`;
        caseInfrastructureFailures.push({ category, count, detail });
        recordInfrastructureFailure(caseId, category, detail);
      }
    }
    expectedAttempts = completedCount;
    expectedPresent = acceptedCount;

    const beforeResult = await verifyPhase({
      caseId,
      phase: 'before-flush',
      sharedEnv,
      outputDirectory,
      expectedAttempts,
      expectedPresent,
    });
    beforeVerifyExitCode = beforeResult.exitCode;
    beforeVerify = beforeResult.report;

    const flushResult = await compose(
      ['run', '--rm', '--no-deps', 'schedule-flush'],
      {
        env: sharedEnv,
        logPath: path.join(outputDirectory, 'schedule-flush.log'),
        allowFailure: true,
      },
    );
    scheduleFlushExitCode = flushResult.code;
    if (flushResult.timedOut) {
      const detail = 'schedule flush command timed out';
      failures.push(`${caseId}: ${detail}`);
      recordInfrastructureFailure(caseId, 'timeout', detail);
    }
    const afterResult = await verifyPhase({
      caseId,
      phase: 'after-flush',
      sharedEnv,
      outputDirectory,
      expectedAttempts,
      expectedPresent,
    });
    afterVerifyExitCode = afterResult.exitCode;
    afterVerify = afterResult.report;
  } catch (error) {
    failures.push(
      `${caseId}: ${error instanceof Error ? error.message : error}`,
    );
    if (k6TimedOut) {
      try {
        await stopTimedOutK6Containers(k6Service);
      } catch (cleanupError) {
        skipContainerFollowUp = true;
        failures.push(
          `${caseId}: timed-out k6 container cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : cleanupError}`,
        );
        recordInfrastructureError(caseId, cleanupError);
      }
    }
    const detail = error instanceof Error ? error.message : String(error);
    for (const category of classifyInfrastructureErrors(detail, k6ExitCode)) {
      caseInfrastructureFailures.push({ category, detail });
      recordInfrastructureFailure(caseId, category, detail);
    }
  } finally {
    if (
      fixturePrepared &&
      scheduleFlushExitCode === null &&
      !skipContainerFollowUp
    ) {
      if (beforeVerifyExitCode === null) {
        const beforeResult = await verifyPhase({
          caseId,
          phase: 'before-flush',
          sharedEnv,
          outputDirectory,
          expectedAttempts,
          expectedPresent,
        }).catch((error) => {
          failures.push(
            `${caseId}: before-flush verification failed: ${error instanceof Error ? error.message : error}`,
          );
          recordInfrastructureError(caseId, error);
          return null;
        });
        if (beforeResult) {
          beforeVerifyExitCode = beforeResult.exitCode;
          beforeVerify = beforeResult.report;
        }
      }
      const flushResult = await compose(
        ['run', '--rm', '--no-deps', 'schedule-flush'],
        {
          env: sharedEnv,
          logPath: path.join(outputDirectory, 'schedule-flush.log'),
          allowFailure: true,
        },
      ).catch((error) => {
        failures.push(
          `${caseId}: fallback flush failed: ${error instanceof Error ? error.message : error}`,
        );
        recordInfrastructureError(caseId, error);
        return null;
      });
      if (flushResult?.timedOut) {
        const detail = 'fallback schedule flush command timed out';
        failures.push(`${caseId}: ${detail}`);
        recordInfrastructureError(caseId, new Error(detail));
      }
      if (flushResult) scheduleFlushExitCode = flushResult.code;
      if (afterVerifyExitCode === null) {
        const afterResult = await verifyPhase({
          caseId,
          phase: 'after-flush',
          sharedEnv,
          outputDirectory,
          expectedAttempts,
          expectedPresent,
        }).catch((error) => {
          failures.push(
            `${caseId}: after-flush verification failed: ${error instanceof Error ? error.message : error}`,
          );
          recordInfrastructureError(caseId, error);
          return null;
        });
        if (afterResult) {
          afterVerifyExitCode = afterResult.exitCode;
          afterVerify = afterResult.report;
        }
      } else if (fixturePrepared && skipContainerFollowUp) {
        failures.push(
          `${caseId}: skipped verification and flush because timed-out k6 container cleanup failed`,
        );
      }
    }
    if (stopStatsSampler) {
      await stopStatsSampler().catch((error) => {
        failures.push(
          `${caseId}: Docker stats capture failed: ${error instanceof Error ? error.message : error}`,
        );
        recordInfrastructureError(caseId, error);
      });
    } else {
      await captureDockerStats(outputDirectory).catch((error) => {
        failures.push(
          `${caseId}: Docker stats capture failed: ${error instanceof Error ? error.message : error}`,
        );
        recordInfrastructureError(caseId, error);
      });
    }
    await writeDockerResourceSummary(outputDirectory)
      .then((summary) => {
        resourceSummary = summary;
      })
      .catch((error) => {
        failures.push(
          `${caseId}: resource summary failed: ${error instanceof Error ? error.message : error}`,
        );
        recordInfrastructureError(caseId, error);
      });
    if (stopPostgresActivitySampler) {
      await stopPostgresActivitySampler().catch((error) => {
        failures.push(
          `${caseId}: pg_stat_activity sampling failed: ${error instanceof Error ? error.message : error}`,
        );
        recordInfrastructureError(caseId, error);
      });
    }
    if (stopRedisActivitySampler) {
      await stopRedisActivitySampler().catch((error) => {
        failures.push(
          `${caseId}: Redis activity sampling failed: ${error instanceof Error ? error.message : error}`,
        );
        recordInfrastructureError(caseId, error);
      });
    }
    await captureRedisConfig(outputDirectory).catch((error) => {
      failures.push(
        `${caseId}: Redis configuration capture failed: ${error instanceof Error ? error.message : error}`,
      );
      recordInfrastructureError(caseId, error);
    });
    const endedAt = new Date();
    await capturePrometheus(
      outputDirectory,
      measurementStartSeconds ?? startedAt.getTime() / 1000,
      endedAt.getTime() / 1000,
    ).catch((error) => {
      failures.push(
        `${caseId}: Prometheus capture failed: ${error instanceof Error ? error.message : error}`,
      );
      recordInfrastructureError(caseId, error);
    });
    await capturePostgresStats(outputDirectory).catch((error) => {
      failures.push(
        `${caseId}: pg_stat_statements capture failed: ${error instanceof Error ? error.message : error}`,
      );
      recordInfrastructureError(caseId, error);
    });
    await capturePostgresActivity(outputDirectory).catch((error) => {
      failures.push(
        `${caseId}: pg_stat_activity capture failed: ${error instanceof Error ? error.message : error}`,
      );
      recordInfrastructureError(caseId, error);
    });
    await captureComposeLogs(outputDirectory, startedAt.toISOString()).catch(
      (error) => {
        failures.push(
          `${caseId}: Compose log capture failed: ${error instanceof Error ? error.message : error}`,
        );
        recordInfrastructureError(caseId, error);
      },
    );
    const composeLogText = await readFile(
      path.join(outputDirectory, 'compose.log'),
      'utf8',
    ).catch(() => '');
    const tooManyClientsErrors = (
      composeLogText.match(
        /too many clients|remaining connection slots are reserved/gi,
      ) ?? []
    ).length;
    const runInfrastructureFailures = infrastructureFailures.filter(
      (failure) => failure.caseId === caseId,
    );
    const sentCount = sentCountFor(summary);
    const safeToContinue = Boolean(
      Number.isSafeInteger(sentCount) &&
      runInfrastructureFailures.length === 0 &&
      beforeVerifyExitCode === 0 &&
      scheduleFlushExitCode === 0 &&
      afterVerifyExitCode === 0 &&
      afterVerify &&
      afterVerify.persistedAttempts === expectedAttempts &&
      afterVerify.postgres === fixtureUsers &&
      afterVerify.historyEvents === expectedAttempts * 2 &&
      afterVerify.auditLogs === expectedAttempts * 2 &&
      afterVerify.integrityChecks === expectedAttempts &&
      afterVerify.duplicateRecords === 0 &&
      afterVerify.queuedAttempts === 0 &&
      afterVerify.pendingAttempts === 0 &&
      afterVerify.checkInDatabaseReads === 0 &&
      tooManyClientsErrors === 0,
    );
    const result = {
      caseId,
      profile,
      iteration,
      rate,
      durationSeconds,
      p95ThresholdMs,
      useNetworkShaping,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      fixtureUsers,
      postgresPool: {
        apiMax: Number(
          process.env.PERF_DB_POOL_API_MAX ??
            process.env.PERF_DB_POOL_MAX ??
            2,
        ),
        workerMax: Number(
          process.env.PERF_DB_POOL_WORKER_MAX ??
            process.env.PERF_DB_POOL_MAX ??
            3,
        ),
        toolMax: Number(process.env.PERF_DB_POOL_TOOL_MAX ?? 1),
        poolsPerProcess: 2,
        totalApplicationConnections:
          (config.apiReplicas *
            Number(
              process.env.PERF_DB_POOL_API_MAX ??
                process.env.PERF_DB_POOL_MAX ??
                2,
            ) +
            config.workerReplicas *
              Number(
                process.env.PERF_DB_POOL_WORKER_MAX ??
                  process.env.PERF_DB_POOL_MAX ??
                  3,
              )) *
          2,
      },
      tooManyClientsErrors,
      resourceSummary,
      k6ExitCode,
      beforeVerifyExitCode,
      scheduleFlushExitCode,
      afterVerifyExitCode,
      safeToContinue,
      infrastructureFailures: runInfrastructureFailures,
      k6: summary
        ? {
            sent: readMetric(summary, 'check_in_sent', 'count'),
            completed: readMetric(summary, 'check_in_completed', 'count'),
            accepted: readCounterMetric(summary, 'check_in_accepted'),
            applicationHttpFailures: readMetricCount(
              summary,
              'check_in_application_http_failures',
            ),
            backpressure503: readMetricCount(
              summary,
              'check_in_backpressure_503',
            ),
            infrastructureFailures: readMetricCount(
              summary,
              'check_in_infrastructure_failures',
            ),
            infrastructureHttp502: readMetricCount(
              summary,
              'check_in_infrastructure_http_502',
            ),
            infrastructureTransportFailures: readMetricCount(
              summary,
              'check_in_infrastructure_transport_failures',
            ),
            infrastructureEof: readMetricCount(
              summary,
              'check_in_infrastructure_eof',
            ),
            infrastructureConnectionReset: readMetricCount(
              summary,
              'check_in_infrastructure_connection_reset',
            ),
            infrastructureDnsLookup: readMetricCount(
              summary,
              'check_in_infrastructure_dns_lookup',
            ),
            infrastructureTimeout: readMetricCount(
              summary,
              'check_in_infrastructure_timeout',
            ),
            p95Ms: readMetric(
              summary,
              'http_req_duration{endpoint:check-in}',
              'p(95)',
            ),
            p99Ms: readMetric(
              summary,
              'http_req_duration{endpoint:check-in}',
              'p(99)',
            ),
            httpFailureRate: readMetric(
              summary,
              'http_req_failed{endpoint:check-in}',
              'rate',
            ),
            droppedIterations: readMetric(
              summary,
              'dropped_iterations',
              'count',
            ),
            checksRate: readMetric(summary, 'checks', 'rate'),
          }
        : null,
      reconciliation: afterVerify
        ? {
            attempts: afterVerify.persistedAttempts,
            attendanceRecords: afterVerify.postgres,
            attendancePresent: afterVerify.postgresPresent,
            attendanceAbsent: afterVerify.postgresAbsent,
            history: afterVerify.historyEvents,
            audit: afterVerify.auditLogs,
            integrity: afterVerify.integrityChecks,
            duplicates: afterVerify.duplicateRecords,
            backlog: afterVerify.queuedAttempts,
            pending: afterVerify.pendingAttempts,
            databaseFallbackReads: afterVerify.checkInDatabaseReads,
          }
        : null,
      ok:
        k6ExitCode === 0 &&
        beforeVerifyExitCode === 0 &&
        scheduleFlushExitCode === 0 &&
        afterVerifyExitCode === 0 &&
        Boolean(afterVerify) &&
        sentCountFor(summary) >= expectedRequests &&
        acceptedCountFor(summary) === sentCountFor(summary) &&
        readMetricCount(summary, 'check_in_application_http_failures') === 0 &&
        readMetricCount(summary, 'check_in_backpressure_503') === 0 &&
        readMetricCount(summary, 'check_in_infrastructure_failures') === 0 &&
        readMetricCount(summary, 'check_in_infrastructure_http_502') === 0 &&
        readMetricCount(
          summary,
          'check_in_infrastructure_transport_failures',
        ) === 0 &&
        readMetric(summary, 'http_req_failed{endpoint:check-in}', 'rate') ===
          0 &&
        readMetric(summary, 'dropped_iterations', 'count') === 0 &&
        readMetric(summary, 'checks', 'rate') === 1 &&
        readMetric(summary, 'http_req_duration{endpoint:check-in}', 'p(95)') <
          p95ThresholdMs &&
        afterVerify?.persistedAttempts === sentCountFor(summary) &&
        afterVerify?.postgres === fixtureUsers &&
        afterVerify?.postgresPresent === acceptedCountFor(summary) &&
        afterVerify?.postgresAbsent ===
          fixtureUsers - acceptedCountFor(summary) &&
        afterVerify?.historyEvents === sentCountFor(summary) * 2 &&
        afterVerify?.auditLogs === sentCountFor(summary) * 2 &&
        afterVerify?.integrityChecks === sentCountFor(summary) &&
        afterVerify?.webhookRecordCount === fixtureUsers &&
        afterVerify?.queuedAttempts === 0 &&
        afterVerify?.pendingAttempts === 0 &&
        afterVerify?.duplicateRecords === 0 &&
        tooManyClientsErrors === 0 &&
        (!laptopSoak ||
          ['backend-api', 'backend-worker', 'postgres', 'redis'].every(
            (service) =>
              (resourceSummary?.services?.[service]?.sampleCount ?? 0) > 0,
          )),
    };
    await writeJson(path.join(outputDirectory, 'run-summary.json'), result);
    repetitions.push(result);
    if (!result.ok && runInfrastructureFailures.length === 0) {
      failures.push(`${caseId}: one or more run checks failed`);
    }
    console.log(
      `[${caseId}] ${result.ok ? 'PASS' : runInfrastructureFailures.length > 0 ? 'INVALID_INFRA_INTERRUPTED' : 'FAIL'}${result.k6 ? ` p95=${result.k6.p95Ms}ms accepted=${result.k6.accepted}` : ''}`,
    );
    await persistRunProgress();
    console.log(`[${caseId}] Cooldown ${config.cooldownSeconds}s after flush`);
    await delay(config.cooldownSeconds * 1000);
    return result;
  }
}

function sentCountFor(summary) {
  return readMetric(summary, 'check_in_sent', 'count');
}

function acceptedCountFor(summary) {
  return readCounterMetric(summary, 'check_in_accepted');
}

function summaryMarkdown(complete = false) {
  const rows = repetitions.map((result) => {
    const k6 = result.k6 ?? {};
    const reconciliation = result.reconciliation ?? {};
    const status = result.infrastructureFailures?.length
      ? 'INVALID_INFRA_INTERRUPTED'
      : result.ok
        ? 'PASS'
        : 'FAIL';
    return `| ${result.profile} | ${result.iteration} | ${result.rate} | ${result.durationSeconds}s | ${k6.sent ?? '-'} | ${k6.completed ?? '-'} | ${k6.accepted ?? '-'} | ${k6.p95Ms ?? '-'} | ${k6.httpFailureRate ?? '-'} | ${k6.applicationHttpFailures ?? '-'} | ${k6.backpressure503 ?? '-'} | ${k6.infrastructureFailures ?? '-'} | ${k6.infrastructureHttp502 ?? '-'} | ${k6.infrastructureTransportFailures ?? '-'} | ${k6.droppedIterations ?? '-'} | ${reconciliation.attempts ?? '-'} | ${reconciliation.attendanceRecords ?? '-'} | ${reconciliation.history ?? '-'} | ${reconciliation.audit ?? '-'} | ${reconciliation.duplicates ?? '-'} | ${reconciliation.backlog ?? '-'} | ${status} |`;
  });
  const stability = calculateStability();
  const status = getRunStatus(complete);
  const gateCheck = calculateGateCheck(complete);
  const laptopSoakResult = repetitions.find(
    (result) => result.profile === 'laptop-soak',
  );
  const laptopSoakChecks = gateCheck.laptopSoakChecks
    ? [
        '',
        '## Laptop Soak acceptance checks',
        '',
        `- Overall Laptop Soak checks: **${gateCheck.laptopSoakPassed ? 'PASS' : complete ? 'FAIL' : 'PENDING'}**`,
        `- Zero application HTTP errors / Backpressure 503: **${gateCheck.laptopSoakChecks.noApplicationHttpErrors ? 'PASS' : 'FAIL'}**`,
        `- Zero HTTP 502 / transport errors: **${gateCheck.laptopSoakChecks.no502OrTransportErrors ? 'PASS' : 'FAIL'}**`,
        `- Zero duplicates: **${gateCheck.laptopSoakChecks.noDuplicates ? 'PASS' : 'FAIL'}**`,
        `- Backlog after flush is zero: **${gateCheck.laptopSoakChecks.noBacklogAfterFlush ? 'PASS' : 'FAIL'}**`,
        `- Zero too-many-clients errors: **${gateCheck.laptopSoakChecks.noTooManyClients ? 'PASS' : 'FAIL'}**`,
        `- CPU/RAM telemetry for API, Worker, PostgreSQL and Redis: **${gateCheck.laptopSoakChecks.resourceTelemetryCaptured ? 'PASS' : 'FAIL'}**`,
        '- P95 repeatability: **NOT ASSESSED** (single 30-minute soak; repeatability requires separate runs).',
        ...(laptopSoakResult?.resourceSummary
          ? [
              '',
              '| Service | Peak CPU (%) | Peak RAM (MiB) |',
              '|---|---:|---:|',
              ...['backend-api', 'backend-worker', 'postgres', 'redis'].map(
                (service) => {
                  const peak =
                    laptopSoakResult.resourceSummary.services[service];
                  return `| ${service} | ${peak.peakCpuPercent ?? '-'} | ${peak.peakMemoryMiB ?? '-'} |`;
                },
              ),
              '',
              `Resource graph: [resource-usage.svg](./${laptopSoakResult.caseId}/resource-usage.svg); raw 10-second samples: [docker-stats.csv](./${laptopSoakResult.caseId}/docker-stats.csv).`,
            ]
          : []),
      ]
    : [];
  return [
    '# Performance baseline summary',
    '',
    `- Status: **${status}**`,
    `- Run ID: \`${runId}\``,
    `- Compose: \`${composeFile}\``,
    `- API replicas / workers: ${config.apiReplicas} / ${config.workerReplicas}`,
    `- Profile scope: ${profileScope}`,
    `- Repetitions per profile: ${config.repetitions}`,
    `- k6 scenario script: \`${k6Script}\``,
    ...(k6Script === 'mixed-read-write.js'
      ? [`- Mixed read group: \`${mixedReadGroup}\``]
      : []),
    `- PostgreSQL pool maxima per Prisma client: API=${process.env.PERF_DB_POOL_API_MAX ?? process.env.PERF_DB_POOL_MAX ?? 2}, Worker=${process.env.PERF_DB_POOL_WORKER_MAX ?? process.env.PERF_DB_POOL_MAX ?? 3}, tool=${process.env.PERF_DB_POOL_TOOL_MAX ?? 1}`,
    `- k6: Grafana k6 2.3.0`,
    `- PostgreSQL: PostgreSQL 16 with \`pg_stat_statements\` enabled`,
    `- Network profile: ${config.networkDelayMs} ms delay + ${config.networkJitterMs} ms jitter + ${config.networkLossPercent}% loss per direction`,
    `- Cooldown after flush: ${config.cooldownSeconds}s`,
    ...(continuation
      ? [
          `- Continued from run: \`${continuation.sourceRunId}\``,
          `- Reused passing cases: ${continuation.reusedCaseIds.join(', ')}`,
          '- The failed source soak case was excluded; its artifacts and interruption remain in the source run.',
        ]
      : []),
    '',
    '| Profile | Repeat | Target req/s | Duration | Sent | Completed | Accepted | HTTP p95 ms | HTTP failure rate | App HTTP errors | Backpressure 503 | Infra failures | HTTP 502 | Transport errors | Dropped | Attempts | Attendance rows | History | Audit | Duplicates | Queue backlog | Result |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|',
    ...rows,
    '',
    '## Repeatability check',
    '',
    `P95 stability passes when relative drift is <= ${config.stabilityMaxDriftPercent}% OR absolute spread is <= ${config.stabilityMaxDriftAbsoluteMs} ms.`,
    '',
    '| Profile | Repeats | P95 values (ms) | Absolute spread (ms) | Max/min drift | Monotonic increase | Gate |',
    '|---|---:|---|---:|---:|---|---|',
    ...stability.map(
      (entry) =>
        `| ${entry.profile} | ${entry.repeats} | ${entry.p95Ms.join(', ') || '-'} | ${entry.absoluteSpreadMs === null ? '-' : entry.absoluteSpreadMs.toFixed(2)} | ${entry.maxToMinDriftPercent === null ? '-' : `${entry.maxToMinDriftPercent.toFixed(2)}%`} | ${entry.monotonicIncrease ? 'yes' : 'no'} | ${entry.assessed === false ? 'NOT ASSESSED' : entry.stable ? 'PASS' : entry.repeats === config.repetitions ? 'FAIL' : 'PENDING'} |`,
    ),
    ...laptopSoakChecks,
    '',
    'Every repetition uses a newly prepared attendance session and fixture. The runner preserves the perf database and writes per-run summaries, verifier reports, Prometheus range queries, PostgreSQL query statistics, Docker resource samples, and Compose logs under this run directory.',
    ...(infrastructureFailures.length > 0
      ? [
          '',
          '## Infrastructure interruptions',
          '',
          ...infrastructureFailures.map(
            (failure) =>
              `- ${failure.caseId}: \`${failure.category}\` — ${failure.detail}`,
          ),
        ]
      : []),
    ...(warnings.length > 0
      ? [
          '',
          '## Telemetry warnings',
          '',
          ...warnings.map((warning) => `- ${warning}`),
        ]
      : []),
    '',
  ].join('\n');
}

async function persistRunProgress(complete = false) {
  if (!activePlan) return;
  const outputDirectory = path.resolve(root, resultRoot);
  const status = getRunStatus(complete);
  const rows = repetitions.map((result) => {
    const k6 = result.k6 ?? {};
    const reconciliation = result.reconciliation ?? {};
    const resultStatus = result.infrastructureFailures?.length
      ? 'INVALID_INFRA_INTERRUPTED'
      : result.ok
        ? 'PASS'
        : 'FAIL';
    return [
      result.profile,
      result.iteration,
      result.rate,
      result.durationSeconds,
      k6.sent ?? '',
      k6.completed ?? '',
      k6.accepted ?? '',
      k6.p95Ms ?? '',
      k6.httpFailureRate ?? '',
      k6.applicationHttpFailures ?? '',
      k6.backpressure503 ?? '',
      k6.infrastructureFailures ?? '',
      k6.infrastructureHttp502 ?? '',
      k6.infrastructureTransportFailures ?? '',
      k6.droppedIterations ?? '',
      reconciliation.attempts ?? '',
      reconciliation.attendanceRecords ?? '',
      reconciliation.history ?? '',
      reconciliation.audit ?? '',
      reconciliation.duplicates ?? '',
      reconciliation.backlog ?? '',
      resultStatus,
    ].join(',');
  });
  await writeFile(
    path.join(outputDirectory, 'baseline-summary.md'),
    summaryMarkdown(complete),
  );
  await writeFile(
    path.join(outputDirectory, 'baseline-summary.csv'),
    [
      'profile,iteration,target_rps,duration_seconds,sent,completed,accepted,http_p95_ms,http_failure_rate,application_http_failures,backpressure_503,infrastructure_failures,infrastructure_http_502,infrastructure_transport_failures,dropped,attempts,attendance_rows,history,audit,duplicates,queue_backlog,result',
      ...rows,
    ].join('\n') + '\n',
  );
  const result = {
    ...activePlan,
    status,
    updatedAt: new Date().toISOString(),
    ...(complete ? { completedAt: new Date().toISOString() } : {}),
    repetitions,
    failures,
    infrastructureFailures,
    warnings,
    stability: calculateStability(),
    gateCheck: calculateGateCheck(complete),
  };
  await writeJson(path.join(outputDirectory, 'baseline-result.json'), result);
  await writeJson(
    path.join(outputDirectory, 'gate-check.json'),
    result.gateCheck,
  );
  await writeJson(path.join(outputDirectory, 'run-status.json'), {
    runId,
    status,
    updatedAt: result.updatedAt,
    completedRepetitions: repetitions.length,
    expectedRepetitions: expectedRunCount(config.repetitions),
    infrastructureFailures,
    gateCheck: result.gateCheck,
  });
  await assembleBaselineArtifacts();
}

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(cell);
      cell = '';
    } else if (character === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.length > 0));
}

function formatRatePercent(rate) {
  return Number.isFinite(rate) ? `${(rate * 100).toFixed(2)}%` : '';
}

function savedResultLabel(result) {
  if (result.infrastructureFailures?.length) return 'INVALID_INFRA_INTERRUPTED';
  return result.ok ? 'PASS' : 'FAIL';
}

function buildAssembledSummary(runData, gateCheck) {
  const rows = (runData.repetitions ?? []).map((result) => {
    const k6 = result.k6 ?? {};
    const database = result.reconciliation ?? {};
    return [
      result.profile,
      result.iteration,
      result.rate,
      `${result.durationSeconds}s`,
      k6.sent ?? '',
      k6.completed ?? '',
      k6.accepted ?? '',
      k6.p95Ms ?? '',
      formatRatePercent(k6.httpFailureRate),
      k6.applicationHttpFailures ?? '',
      k6.backpressure503 ?? '',
      k6.infrastructureFailures ?? '',
      k6.droppedIterations ?? '',
      database.attempts ?? '',
      database.attendanceRecords ?? '',
      database.history ?? '',
      database.audit ?? '',
      database.duplicates ?? '',
      database.backlog ?? '',
      savedResultLabel(result),
    ];
  });
  const csvHeader = [
    'Profile',
    'Repeat',
    'Target req/s',
    'Duration',
    'Sent',
    'Completed',
    'Accepted',
    'HTTP p95 ms',
    'HTTP failure rate',
    'App HTTP errors',
    'Backpressure 503',
    'Infrastructure errors',
    'Dropped',
    'Attempts',
    'Attendance rows',
    'History',
    'Audit',
    'Duplicates',
    'Queue backlog',
    'Result',
  ];
  const csv =
    [
      csvHeader.map(csvEscape).join(','),
      ...rows.map((row) => row.map(csvEscape).join(',')),
    ].join('\n') + '\n';
  const stability = gateCheck.stability ?? [];
  const status =
    runData.status ??
    (gateCheck.allRunsRecorded
      ? 'COMPLETED_WITH_THRESHOLD_FAILURES'
      : 'INCOMPLETE');
  const laptopSoakResult = (runData.repetitions ?? []).find(
    (result) => result.profile === 'laptop-soak',
  );
  const laptopSoakSummary = gateCheck.laptopSoakChecks
    ? [
        '',
        '## Laptop Soak checks',
        '',
        `- Overall Laptop Soak checks: **${gateCheck.laptopSoakPassed ? 'PASS' : status === 'IN_PROGRESS' ? 'PENDING' : 'FAIL'}**`,
        ...Object.entries(gateCheck.laptopSoakChecks).map(
          ([name, passed]) => `- ${name}: **${passed ? 'PASS' : 'FAIL'}**`,
        ),
        '- P95 repeatability: **NOT ASSESSED** (single 30-minute soak).',
        ...(laptopSoakResult?.resourceSummary
          ? [
              '',
              '| Service | Peak CPU (%) | Peak RAM (MiB) |',
              '|---|---:|---:|',
              ...['backend-api', 'backend-worker', 'postgres', 'redis'].map(
                (service) => {
                  const peak =
                    laptopSoakResult.resourceSummary.services[service];
                  return `| ${service} | ${peak.peakCpuPercent ?? '-'} | ${peak.peakMemoryMiB ?? '-'} |`;
                },
              ),
              '',
              'Resource graph: `metrics/resource-usage-laptop-soak-r01.svg`; raw samples: `metrics/docker-stats.csv`.',
            ]
          : []),
      ]
    : [];
  const markdown = [
    '# Performance baseline summary',
    '',
    `- Status: **${status}**`,
    `- Ready for Phase 1: **${gateCheck.readyForPhase1 ? 'YES' : 'NO'}**`,
    `- Run ID: \`${runData.runId}\``,
    `- Compose: \`${runData.composeFile}\``,
    `- API replicas / workers: ${runData.config?.apiReplicas ?? '-'} / ${runData.config?.workerReplicas ?? '-'}`,
    `- Cooldown after flush: ${runData.config?.cooldownSeconds ?? 20}s`,
    `- P95 repeatability threshold: ${gateCheck.stabilityPassed === null ? 'not assessed for a single continuous soak' : `relative <=${gateCheck.stabilityThresholdPercent}% OR absolute <=${gateCheck.stabilityThresholdAbsoluteMs} ms`}`,
    ...(runData.continuation
      ? [
          `- Continued from run: \`${runData.continuation.sourceRunId}\``,
          `- Reused passing cases: ${runData.continuation.reusedCaseIds.join(', ')}`,
          '- The failed source soak case was excluded; its artifacts and interruption remain in the source run.',
        ]
      : []),
    '',
    '| Profile | Repeat | Target req/s | Duration | Sent | Completed | Accepted | HTTP p95 ms | HTTP failure rate | App HTTP errors | Backpressure 503 | Infrastructure errors | Dropped | Attempts | Attendance rows | History | Audit | Duplicates | Queue backlog | Result |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|',
    ...rows.map((row) => `| ${row.join(' | ')} |`),
    '',
    '## Repeatability check',
    '',
    '| Profile | Repeats | P95 values (ms) | Absolute spread (ms) | Max/min drift | Gate |',
    '|---|---:|---|---:|---:|---|',
    ...stability.map(
      (entry) =>
        `| ${entry.profile} | ${entry.repeats} | ${entry.p95Ms.join(', ') || '-'} | ${entry.absoluteSpreadMs === null ? '-' : entry.absoluteSpreadMs.toFixed(2)} | ${entry.maxToMinDriftPercent === null ? '-' : `${entry.maxToMinDriftPercent.toFixed(2)}%`} | ${entry.assessed === false ? 'NOT ASSESSED' : entry.stable ? 'PASS' : entry.repeats === (runData.config?.repetitions ?? 3) ? 'FAIL' : 'PENDING'} |`,
    ),
    '',
    '## Gate check',
    '',
    `- All requested k6 summaries: **${gateCheck.allRunsRecorded ? 'PASS' : 'FAIL'}**`,
    `- No infrastructure interruptions: **${gateCheck.noInfrastructureInterruptions ? 'PASS' : 'FAIL'}**`,
    `- Post-flush integrity reconciliation: **${gateCheck.integrityReconciled ? 'PASS' : 'FAIL'}**`,
    `- Repeatability threshold: **${gateCheck.stabilityPassed === null ? 'NOT ASSESSED' : gateCheck.stabilityPassed ? 'PASS' : 'FAIL'}**`,
    `- Performance thresholds: **${gateCheck.performancePassed ? 'PASS' : 'FAIL'}**`,
    `- Diagnostic artifacts complete: **${gateCheck.diagnosticsComplete ? 'PASS' : 'FAIL'}**`,
    ...laptopSoakSummary,
    '',
    'Prometheus time-series and per-container resource samples are in `metrics/`; PostgreSQL query and activity snapshots are in `postgres/`; after-flush verifier JSON is in `verify/`; compose and test logs are in `logs/`; configuration and redacted environment snapshots are in `config/`.',
    '',
  ].join('\n');
  return { csv, markdown };
}

async function copyIfPresent(sourcePath, destinationPath) {
  try {
    await copyFile(sourcePath, destinationPath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

function evaluateSavedGate(runData) {
  const savedConfig = runData.config ?? config;
  const savedRuns = runData.repetitions ?? [];
  const savedProfileScope = runData.profileScope ?? 'full';
  const expectedCount = expectedRunCount(
    savedConfig.repetitions,
    savedProfileScope,
  );
  const allRunsRecorded =
    savedRuns.length === expectedCount &&
    savedRuns.every((result) => result.k6);
  const noInfrastructureInterruptions =
    (runData.infrastructureFailures ?? []).length === 0;
  const integrityReconciled = savedRuns.every((result) => {
    const reconciliation = result.reconciliation;
    return Boolean(
      reconciliation &&
      reconciliation.attempts === result.k6?.accepted &&
      result.k6?.sent === result.k6?.accepted &&
      result.k6?.completed === result.k6?.accepted &&
      reconciliation.integrity === reconciliation.attempts &&
      reconciliation.attendancePresent === reconciliation.attempts &&
      reconciliation.attendanceRecords === result.fixtureUsers &&
      reconciliation.attendancePresent + reconciliation.attendanceAbsent ===
        reconciliation.attendanceRecords &&
      reconciliation.history === reconciliation.attempts * 2 &&
      reconciliation.audit === reconciliation.attempts * 2 &&
      reconciliation.duplicates === 0 &&
      reconciliation.backlog === 0 &&
      reconciliation.pending === 0,
    );
  });
  const profileNames =
    savedProfileScope === 'internal-only'
      ? ['internal']
      : savedProfileScope === 'laptop-soak'
        ? ['laptop-soak']
        : ['internal', 'network-rtt100', 'soak'];
  const stability = profileNames.map((profile) => {
    const profileRuns = savedRuns
      .filter((result) => result.profile === profile && result.k6)
      .sort((left, right) => left.iteration - right.iteration);
    const values = profileRuns
      .map((result) => result.k6.p95Ms)
      .filter((value) => Number.isFinite(value));
    const complete = values.length === savedConfig.repetitions;
    const minimum = complete ? Math.min(...values) : null;
    const maximum = complete ? Math.max(...values) : null;
    const absoluteSpread =
      complete && minimum !== null && maximum !== null
        ? maximum - minimum
        : null;
    const drift =
      complete && minimum > 0 ? ((maximum - minimum) / minimum) * 100 : null;
    return {
      profile,
      repeats: values.length,
      p95Ms: values,
      minimumP95Ms: minimum,
      maximumP95Ms: maximum,
      absoluteSpreadMs: absoluteSpread,
      maxToMinDriftPercent: drift,
      thresholdPercent: savedConfig.stabilityMaxDriftPercent ?? 20,
      thresholdAbsoluteMs: savedConfig.stabilityMaxDriftAbsoluteMs ?? 5,
      assessed: savedProfileScope !== 'laptop-soak',
      stable:
        savedProfileScope !== 'laptop-soak' &&
        complete &&
        ((drift !== null &&
          drift <= (savedConfig.stabilityMaxDriftPercent ?? 20)) ||
          (absoluteSpread !== null &&
            absoluteSpread <= (savedConfig.stabilityMaxDriftAbsoluteMs ?? 5))),
    };
  });
  const stabilityPassed =
    savedProfileScope === 'laptop-soak'
      ? null
      : allRunsRecorded && stability.every((result) => result.stable);
  const performancePassed =
    allRunsRecorded && savedRuns.every((result) => result.ok);
  const complete = Boolean(runData.completedAt) && allRunsRecorded;
  const laptopSoakChecks =
    savedProfileScope === 'laptop-soak'
      ? {
          noApplicationHttpErrors:
            allRunsRecorded &&
            savedRuns.every(
              (result) =>
                result.k6.applicationHttpFailures === 0 &&
                result.k6.backpressure503 === 0,
            ),
          no502OrTransportErrors:
            allRunsRecorded &&
            savedRuns.every(
              (result) =>
                result.k6.infrastructureHttp502 === 0 &&
                result.k6.infrastructureTransportFailures === 0,
            ),
          noDuplicates:
            allRunsRecorded &&
            savedRuns.every(
              (result) => result.reconciliation?.duplicates === 0,
            ),
          noBacklogAfterFlush:
            allRunsRecorded &&
            savedRuns.every(
              (result) => result.reconciliation?.backlog === 0,
            ),
          noTooManyClients:
            allRunsRecorded &&
            savedRuns.every((result) => result.tooManyClientsErrors === 0),
          resourceTelemetryCaptured:
            allRunsRecorded &&
            savedRuns.every((result) =>
              ['backend-api', 'backend-worker', 'postgres', 'redis'].every(
                (service) =>
                  (result.resourceSummary?.services?.[service]?.sampleCount ??
                    0) > 0,
              ),
            ),
        }
      : null;
  const laptopSoakPassed =
    laptopSoakChecks !== null &&
    complete &&
    noInfrastructureInterruptions &&
    integrityReconciled &&
    performancePassed &&
    Object.values(laptopSoakChecks).every(Boolean);
  return {
    allRunsRecorded,
    noInfrastructureInterruptions,
    integrityReconciled,
    stabilityThresholdPercent: savedConfig.stabilityMaxDriftPercent ?? 20,
    stabilityThresholdAbsoluteMs: savedConfig.stabilityMaxDriftAbsoluteMs ?? 5,
    stability,
    stabilityPassed,
    performancePassed,
    laptopSoakChecks,
    laptopSoakPassed,
    readyForPhase1:
      savedProfileScope === 'full' &&
      complete &&
      noInfrastructureInterruptions &&
      integrityReconciled &&
      stabilityPassed &&
      performancePassed,
  };
}

async function assembleBaselineArtifacts() {
  const sourceRoot = path.resolve(root, '.perf-results', runId);
  const destinationRoot = path.resolve(root, 'runs', runId);
  const directories = [
    'k6',
    'metrics',
    'postgres',
    'redis',
    'verify',
    'logs',
    'config',
  ];
  await Promise.all(
    directories.map((directory) =>
      mkdir(path.join(destinationRoot, directory), { recursive: true }),
    ),
  );
  const sourceData = JSON.parse(
    await readFile(path.join(sourceRoot, 'baseline-result.json'), 'utf8'),
  );
  const runResults = sourceData.repetitions ?? [];
  const postgresRows = [];
  const dockerStatFiles = [];
  const inventory = {
    runId,
    generatedAt: new Date().toISOString(),
    expectedRuns: expectedRunCount(
      sourceData.config?.repetitions ?? config.repetitions,
      sourceData.profileScope ?? 'full',
    ),
    expectedPrometheusRangeFiles:
      expectedRunCount(
        sourceData.config?.repetitions ?? config.repetitions,
        sourceData.profileScope ?? 'full',
      ) * (sourceData.prometheusRangeQueryCount ?? 8),
    k6Summaries: 0,
    k6SummariesWithPercentiles: 0,
    verifierReports: 0,
    prometheusRangeFiles: 0,
    postgresQueryFiles: 0,
    postgresActivitySnapshots: 0,
    dockerStatSamples: 0,
    dockerStatsCases: 0,
    resourceSummaryFiles: 0,
    resourceGraphFiles: 0,
    missingArtifacts: [],
  };

  for (const result of runResults) {
    const caseId = result.caseId;
    const sourceCase = path.join(sourceRoot, caseId);
    const k6Path = path.join(sourceCase, 'k6-summary.json');
    const k6Destination = path.join(
      destinationRoot,
      'k6',
      `k6-summary-${result.profile}-iter${result.iteration}.json`,
    );
    if (await copyIfPresent(k6Path, k6Destination)) {
      inventory.k6Summaries += 1;
      const k6Summary = JSON.parse(await readFile(k6Destination, 'utf8'));
      const durationValues =
        k6Summary.metrics?.['http_req_duration{endpoint:check-in}']?.values;
      if (
        ['p(50)', 'p(90)', 'p(95)', 'p(99)'].every((key) =>
          Number.isFinite(durationValues?.[key]),
        )
      ) {
        inventory.k6SummariesWithPercentiles += 1;
      } else {
        inventory.missingArtifacts.push(
          `${caseId}: k6 duration percentiles p50/p90/p95/p99`,
        );
      }
    } else {
      inventory.missingArtifacts.push(`${caseId}: k6 summary`);
    }

    const verifyPath = path.join(sourceCase, 'verify-after-flush.json');
    const verifyDestination = path.join(
      destinationRoot,
      'verify',
      `verifier-${result.profile}-iter${result.iteration}.json`,
    );
    if (await copyIfPresent(verifyPath, verifyDestination)) {
      inventory.verifierReports += 1;
    } else {
      inventory.missingArtifacts.push(`${caseId}: after-flush verifier`);
    }
    await copyIfPresent(
      path.join(sourceCase, 'verify-before-flush.json'),
      path.join(
        destinationRoot,
        'verify',
        `verifier-before-flush-${result.profile}-iter${result.iteration}.json`,
      ),
    );

    const caseFiles = await readdir(sourceCase).catch((error) => {
      if (error?.code === 'ENOENT') return [];
      throw error;
    });
    for (const fileName of caseFiles) {
      if (fileName.startsWith('prometheus-') && fileName.endsWith('.json')) {
        const metricName = fileName.slice(
          'prometheus-'.length,
          -'.json'.length,
        );
        await copyIfPresent(
          path.join(sourceCase, fileName),
          path.join(
            destinationRoot,
            'metrics',
            `prometheus-range-${metricName}-${caseId}.json`,
          ),
        );
        if (metricName !== 'targets') inventory.prometheusRangeFiles += 1;
      } else if (fileName === 'docker-stats.csv') {
        dockerStatFiles.push(path.join(sourceCase, fileName));
        inventory.dockerStatsCases += 1;
      } else if (fileName === 'resource-peaks.json') {
        if (await copyIfPresent(
          path.join(sourceCase, fileName),
          path.join(destinationRoot, 'metrics', `resource-peaks-${caseId}.json`),
        )) {
          inventory.resourceSummaryFiles += 1;
        } else {
          inventory.missingArtifacts.push(`${caseId}: resource peaks`);
        }
      } else if (fileName === 'resource-usage.svg') {
        if (await copyIfPresent(
          path.join(sourceCase, fileName),
          path.join(destinationRoot, 'metrics', `resource-usage-${caseId}.svg`),
        )) {
          inventory.resourceGraphFiles += 1;
        } else {
          inventory.missingArtifacts.push(`${caseId}: resource graph`);
        }
      } else if (fileName === 'pg_stat_statements.csv') {
        const csvText = await readFile(path.join(sourceCase, fileName), 'utf8');
        const rows = parseCsv(csvText);
        if (rows.length > 0) {
          if (postgresRows.length === 0) {
            postgresRows.push(['case_id', ...rows[0]]);
          }
          postgresRows.push(...rows.slice(1).map((row) => [caseId, ...row]));
          await copyIfPresent(
            path.join(sourceCase, fileName),
            path.join(
              destinationRoot,
              'postgres',
              `pg_stat_statements-${caseId}.csv`,
            ),
          );
          inventory.postgresQueryFiles += 1;
        }
      } else if (fileName === 'pg-stat-statements.tsv') {
        const lines = (await readFile(path.join(sourceCase, fileName), 'utf8'))
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => line.split('\t'));
        if (lines.length > 0) {
          if (postgresRows.length === 0) {
            postgresRows.push(['case_id', ...lines[0]]);
          }
          postgresRows.push(...lines.slice(1).map((row) => [caseId, ...row]));
          inventory.postgresQueryFiles += 1;
        }
      } else if (fileName === 'pg_stat_activity.json') {
        await copyIfPresent(
          path.join(sourceCase, fileName),
          path.join(
            destinationRoot,
            'postgres',
            `pg_stat_activity-${caseId}.json`,
          ),
        );
        inventory.postgresActivitySnapshots += 1;
      } else if (fileName === 'pg_stat_activity_timeseries.jsonl') {
        await copyIfPresent(
          path.join(sourceCase, fileName),
          path.join(
            destinationRoot,
            'postgres',
            `pg_stat_activity_timeseries-${caseId}.jsonl`,
          ),
        );
      } else if (fileName === 'redis-activity-timeseries.jsonl') {
        await copyIfPresent(
          path.join(sourceCase, fileName),
          path.join(
            destinationRoot,
            'redis',
            `redis-activity-timeseries-${caseId}.jsonl`,
          ),
        );
      } else if (fileName.endsWith('.log')) {
        await copyIfPresent(
          path.join(sourceCase, fileName),
          path.join(destinationRoot, 'logs', `${caseId}-${fileName}`),
        );
      }
    }
  }

  for (const fileName of [
    'baseline-plan.json',
    'baseline-result.json',
    'baseline-summary.md',
    'baseline-summary.csv',
    'run-status.json',
    'gate-check.json',
  ]) {
    await copyIfPresent(
      path.join(sourceRoot, fileName),
      path.join(destinationRoot, fileName),
    );
  }
  for (const fileName of [
    'compose-down.log',
    'compose-up.log',
    'build-api.log',
    'build-k6-netem.log',
  ]) {
    await copyIfPresent(
      path.join(sourceRoot, fileName),
      path.join(destinationRoot, 'logs', fileName),
    );
  }
  for (const fileName of [
    'prometheus.yml',
    'container-manifest.json',
    'host-manifest.json',
    'docker-compose-ps.txt',
    'postgres-baseline.json',
    'prometheus-metric-replica-check.json',
  ]) {
    await copyIfPresent(
      path.join(sourceRoot, fileName),
      path.join(destinationRoot, 'config', fileName),
    );
  }
  await copyFile(
    path.join(root, composeFile),
    path.join(destinationRoot, 'config', composeFile),
  );

  const environmentOutput = await compose(['config', '--environment']);
  const redactedEnvironment = {};
  for (const line of environmentOutput.stdout.split(/\r?\n/)) {
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const name = line.slice(0, separator);
    const value = line.slice(separator + 1);
    redactedEnvironment[name] =
      /(SECRET|PASSWORD|TOKEN|CREDENTIAL|DATABASE_URL|REDIS_URL|API_KEY|PRIVATE_KEY)/i.test(
        name,
      )
        ? '[REDACTED]'
        : value;
  }
  await writeJson(
    path.join(destinationRoot, 'config', 'environment.redacted.json'),
    redactedEnvironment,
  );

  const dockerStatsRows = [
    'timestamp,container,cpu,memory,memory_percent,network_io,block_io',
  ];
  for (const filePath of dockerStatFiles) {
    const lines = (await readFile(filePath, 'utf8'))
      .split(/\r?\n/)
      .filter(Boolean);
    dockerStatsRows.push(...lines.slice(1));
  }
  inventory.dockerStatSamples = Math.max(0, dockerStatsRows.length - 1);
  await writeFile(
    path.join(destinationRoot, 'metrics', 'docker-stats.csv'),
    `${dockerStatsRows.join('\n')}\n`,
  );

  const pgStatsHeader = postgresRows[0];
  if (pgStatsHeader) {
    await writeFile(
      path.join(destinationRoot, 'postgres', 'pg_stat_statements.csv'),
      `${postgresRows.map((row) => row.map(csvEscape).join(',')).join('\n')}\n`,
    );
  }
  if (
    !(await copyIfPresent(
      path.join(sourceRoot, 'postgres-baseline.json'),
      path.join(destinationRoot, 'postgres', 'postgres-baseline.json'),
    ))
  ) {
    await copyIfPresent(
      path.join(sourceRoot, 'postgres-baseline.json'),
      path.join(destinationRoot, 'config', 'postgres-baseline.json'),
    );
  }
  if (runResults.length > 0 && inventory.postgresActivitySnapshots === 0) {
    try {
      await capturePostgresActivity(path.join(destinationRoot, 'postgres'));
      inventory.postgresActivitySnapshots = 1;
    } catch (error) {
      inventory.missingArtifacts.push(
        `pg_stat_activity snapshot: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  if (runResults.length > 0 && inventory.postgresActivitySnapshots === 0) {
    inventory.missingArtifacts.push('pg_stat_activity snapshot');
  }
  inventory.missingArtifacts = [...new Set(inventory.missingArtifacts)];
  inventory.gateCheck = evaluateSavedGate(sourceData);
  inventory.gateCheck.diagnosticsComplete =
    inventory.k6Summaries === inventory.expectedRuns &&
    inventory.k6SummariesWithPercentiles === inventory.expectedRuns &&
    inventory.verifierReports === inventory.expectedRuns &&
    inventory.prometheusRangeFiles >= inventory.expectedPrometheusRangeFiles &&
    inventory.postgresQueryFiles === inventory.expectedRuns &&
    inventory.postgresActivitySnapshots > 0 &&
    inventory.dockerStatsCases === inventory.expectedRuns &&
    inventory.dockerStatSamples > 0 &&
    (sourceData.profileScope !== 'laptop-soak' ||
      (inventory.resourceSummaryFiles === inventory.expectedRuns &&
        inventory.resourceGraphFiles === inventory.expectedRuns)) &&
    inventory.missingArtifacts.length === 0;
  inventory.gateCheck.resourceTelemetryComplete =
    sourceData.profileScope !== 'laptop-soak' ||
    (inventory.resourceSummaryFiles === inventory.expectedRuns &&
      inventory.resourceGraphFiles === inventory.expectedRuns);
  if (sourceData.profileScope === 'laptop-soak') {
    inventory.gateCheck.laptopSoakPassed =
      inventory.gateCheck.laptopSoakPassed &&
      inventory.gateCheck.resourceTelemetryComplete &&
      inventory.gateCheck.diagnosticsComplete;
  }
  inventory.gateCheck.readyForPhase1 =
    inventory.gateCheck.readyForPhase1 &&
    inventory.gateCheck.diagnosticsComplete;
  const assembledSummary = buildAssembledSummary(
    sourceData,
    inventory.gateCheck,
  );
  await writeFile(
    path.join(destinationRoot, 'baseline-summary.md'),
    assembledSummary.markdown,
  );
  await writeFile(
    path.join(destinationRoot, 'baseline-summary.csv'),
    assembledSummary.csv,
  );
  await writeJson(path.join(destinationRoot, 'baseline-result.json'), {
    ...sourceData,
    stability: inventory.gateCheck.stability,
    gateCheck: inventory.gateCheck,
  });
  await writeJson(
    path.join(destinationRoot, 'artifact-inventory.json'),
    inventory,
  );
  await writeJson(
    path.join(destinationRoot, 'gate-check.json'),
    inventory.gateCheck,
  );
  const savedRunStatus = await readFile(
    path.join(sourceRoot, 'run-status.json'),
    'utf8',
  )
    .then((contents) => JSON.parse(contents))
    .catch((error) => {
      if (error?.code === 'ENOENT') return {};
      throw error;
    });
  await writeJson(path.join(destinationRoot, 'run-status.json'), {
    ...savedRunStatus,
    ...(sourceData.status ? { status: sourceData.status } : {}),
    runId,
    sourceResultsDirectory: `.perf-results/${runId}`,
    generatedAt: inventory.generatedAt,
    gateCheck: inventory.gateCheck,
  });
}

async function main() {
  let reusedRepetitions = [];
  if (continueFromRunId) {
    if (!/^[A-Za-z0-9._-]+$/.test(continueFromRunId)) {
      throw new Error('--continue-from contains an invalid run ID');
    }
    const sourceRoot = path.resolve(root, '.perf-results', continueFromRunId);
    const sourceData = JSON.parse(
      await readFile(path.join(sourceRoot, 'baseline-result.json'), 'utf8'),
    );
    if (sourceData.runId !== continueFromRunId) {
      throw new Error('Continuation source run ID does not match its results');
    }
    const sourceConfig = sourceData.config ?? {};
    for (const [name, value] of Object.entries(config)) {
      if (
        name === 'cooldownSeconds' &&
        Number.isSafeInteger(sourceConfig[name])
      ) {
        config[name] = sourceConfig[name];
        continue;
      }
      if (sourceConfig[name] !== value) {
        throw new Error(
          `Continuation config mismatch for ${name}: source=${sourceConfig[name]}, current=${value}`,
        );
      }
    }
    const validRepetitions = (sourceData.repetitions ?? []).filter(
      (result) =>
        result.ok === true &&
        result.safeToContinue === true &&
        result.k6 &&
        result.reconciliation &&
        (!result.infrastructureFailures ||
          result.infrastructureFailures.length === 0),
    );
    const expectedReusable = [
      { profile: 'warmup', count: 1 },
      { profile: 'internal', count: config.repetitions },
      { profile: 'network-rtt100', count: config.repetitions },
    ];
    for (const expected of expectedReusable) {
      const actual = validRepetitions.filter(
        (result) => result.profile === expected.profile,
      );
      if (actual.length !== expected.count) {
        throw new Error(
          `Continuation source needs ${expected.count} valid ${expected.profile} runs; found ${actual.length}`,
        );
      }
    }
    reusedRepetitions = validRepetitions.filter(
      (result) => result.profile !== 'soak',
    );
    if (reusedRepetitions.length !== 1 + config.repetitions * 2) {
      throw new Error(
        'Continuation source contains unexpected valid repetitions',
      );
    }
    continuation = {
      sourceRunId: continueFromRunId,
      reusedCaseIds: reusedRepetitions.map((result) => result.caseId),
      excludedSourceCases: (sourceData.repetitions ?? [])
        .filter((result) => !reusedRepetitions.includes(result))
        .map((result) => ({
          caseId: result.caseId,
          reason: result.ok
            ? 'Not part of the warm-up/internal/network profiles being reused'
            : 'Source case did not pass and was excluded',
        })),
      historicalInfrastructureFailures: sourceData.infrastructureFailures ?? [],
    };
  }
  const plan = {
    runId,
    profileScope,
    k6Script,
    ...(k6Script === 'mixed-read-write.js' ? { mixedReadGroup } : {}),
    prometheusRangeQueryCount: 10,
    composeFile,
    resultsDirectory: resultRoot,
    prometheusRunLabel: 'run_id',
    prometheusConfig: prometheusConfigRelativePath,
    prometheusUrl,
    config,
    laptopRuntime: laptopSoak
      ? {
          apiReplicas: 3,
          workerReplicas: 1,
          apiPoolMax: 2,
          workerPoolMax: 3,
          workerShards: 2,
          backpressureThreshold: 2000,
        }
      : undefined,
    sequence: laptopSoak
      ? [
          'Warm-up: 40 req/s x 20s',
          'Laptop Continuous Soak: 100 req/s x 1800s x 1',
          'Flush and reconcile; then cooldown: 20s',
        ]
      : [
          `Warm-up: ${config.warmupRate} req/s x ${config.warmupSeconds}s`,
          `Internal: ${config.internalRate} req/s x ${config.internalSeconds}s x ${config.repetitions}`,
          ...(internalOnly
            ? []
            : [
                `Network emulation: ${config.networkRate} req/s x ${config.networkSeconds}s x ${config.repetitions}`,
                `Soak: ${config.soakRate} req/s x ${config.soakSeconds}s x ${config.repetitions}`,
              ]),
        ],
    ...(continuation ? { continuation } : {}),
  };
  activePlan = plan;
  if (assembleRunId) {
    await assembleBaselineArtifacts();
    console.log(`Baseline artifacts assembled at runs/${runId}`);
    return;
  }
  if (dryRun) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const outputDirectory = path.resolve(root, resultRoot);
  await mkdir(path.dirname(outputDirectory), { recursive: true });
  await mkdir(outputDirectory);
  await writeRunPrometheusConfig(outputDirectory);
  for (const result of reusedRepetitions) {
    await cp(
      path.resolve(root, '.perf-results', continueFromRunId, result.caseId),
      path.join(outputDirectory, result.caseId),
      { recursive: true, errorOnExist: true },
    );
    repetitions.push({ ...result, reusedFromRunId: continueFromRunId });
  }
  if (continuation) {
    await copyIfPresent(
      path.resolve(
        root,
        '.perf-results',
        continueFromRunId,
        'prometheus-metric-replica-check.json',
      ),
      path.join(outputDirectory, 'prometheus-metric-replica-check.json'),
    );
  }
  await writeJson(path.join(outputDirectory, 'baseline-plan.json'), plan);
  await persistRunProgress();
  console.log(`Baseline run ${runId}; results: ${resultRoot}`);

  if (!skipBuild) {
    console.log('Building API and network-emulation images from this checkout');
    await compose(
      ['build', 'backend-api', 'backend-worker', 'schedule-flush'],
      { logPath: path.join(outputDirectory, 'build-api.log'), echo: true },
    );
    await compose(['build', 'load-mobile-network'], {
      logPath: path.join(outputDirectory, 'build-k6-netem.log'),
      echo: true,
    });
  }

  console.log(
    'Stopping any existing performance stack without deleting volumes',
  );
  await compose(['down', '--remove-orphans'], {
    logPath: path.join(outputDirectory, 'compose-down.log'),
    echo: true,
  });

  console.log('Starting isolated performance stack');
  await compose(
    [
      'up',
      '-d',
      '--wait',
      '--wait-timeout',
      '180',
      '--scale',
      `backend-api=${config.apiReplicas}`,
      '--scale',
      `backend-worker=${config.workerReplicas}`,
      'backend-api',
      'backend-worker',
      'load-balancer',
      'prometheus',
      'grafana',
    ],
    { logPath: path.join(outputDirectory, 'compose-up.log'), echo: true },
  );
  await assertComposeHealthy();
  await validatePostgres(outputDirectory);
  await captureContainerManifest(outputDirectory);
  await captureHostManifest(outputDirectory);
  const activeTargets = await assertScrapeTargets();
  console.log('PostgreSQL and Prometheus replica checks passed');

  const warmupResult = continuation
    ? { safeToContinue: true }
    : await runCase({
        profile: 'warmup',
        iteration: 1,
        rate: config.warmupRate,
        durationSeconds: config.warmupSeconds,
        useNetworkShaping: false,
      });
  if (warmupResult.safeToContinue && !continuation) {
    const metrics = await assertMetricReplicas(activeTargets);
    await writeJson(
      path.join(outputDirectory, 'prometheus-metric-replica-check.json'),
      metrics,
    );
    console.log('Prometheus exposes required metrics from every replica');
  }

  const profiles = laptopSoak
    ? [
        {
          profile: 'laptop-soak',
          rate: config.soakRate,
          durationSeconds: config.soakSeconds,
          useNetworkShaping: false,
        },
      ]
    : [
        {
          profile: 'internal',
          rate: config.internalRate,
          durationSeconds: config.internalSeconds,
          useNetworkShaping: false,
        },
        {
          profile: 'network-rtt100',
          rate: config.networkRate,
          durationSeconds: config.networkSeconds,
          useNetworkShaping: true,
        },
        {
          profile: 'soak',
          rate: config.soakRate,
          durationSeconds: config.soakSeconds,
          useNetworkShaping: false,
        },
      ];
  const selectedProfiles = laptopSoak
    ? profiles
    : internalOnly
      ? profiles.slice(0, 1)
      : profiles;
  if (warmupResult.safeToContinue) {
    for (const profile of selectedProfiles) {
      const completedIterations = repetitions.filter(
        (result) =>
          result.profile === profile.profile && result.k6 && result.ok === true,
      ).length;
      for (
        let iteration = completedIterations + 1;
        iteration <= config.repetitions;
        iteration += 1
      ) {
        const result = await runCase({ ...profile, iteration });
        if (!result.safeToContinue) break;
      }
      if (!repetitions[repetitions.length - 1]?.safeToContinue) break;
    }
  }

  for (const analysis of calculateStability()) {
    if (
      analysis.assessed &&
      analysis.repeats === config.repetitions &&
      !analysis.stable
    ) {
      failures.push(
        `${analysis.profile}: P95 spread ${analysis.absoluteSpreadMs?.toFixed(2) ?? '-'} ms and relative drift ${analysis.maxToMinDriftPercent?.toFixed(2) ?? '-'}% exceed the ${config.stabilityMaxDriftAbsoluteMs} ms / ${config.stabilityMaxDriftPercent}% stability tolerance`,
      );
    }
  }
  runFinished = true;
  await persistRunProgress(true);
  console.log(summaryMarkdown(true));
  if (failures.length > 0 || infrastructureFailures.length > 0) {
    const reasons = [
      ...failures,
      ...infrastructureFailures.map(
        (failure) =>
          `${failure.caseId}: ${failure.category} — ${failure.detail}`,
      ),
    ];
    throw new Error(`Baseline checks failed:\n- ${reasons.join('\n- ')}`);
  }
}

main().catch(async (error) => {
  const detail = error instanceof Error ? error.message : String(error);
  if (!failures.includes(`Runner: ${detail}`)) {
    failures.push(`Runner: ${detail}`);
  }
  for (const category of classifyInfrastructureErrors(detail)) {
    recordInfrastructureFailure(runId, category, detail);
  }
  if (!runFinished && infrastructureFailures.length === 0) {
    recordInfrastructureFailure(runId, 'runner_startup_failure', detail);
  }
  try {
    await persistRunProgress(runFinished);
  } catch (writeError) {
    console.error('Unable to persist partial baseline results:', writeError);
  }
  console.error(error);
  process.exitCode = 1;
});
