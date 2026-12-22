// Read-only preflight entry point. The actual scan (and every safety check) runs
// in lib/preflight-worker.js on a worker thread: the DSH host thread only
// validates options, keeps at most one scan worker active, queues different
// requests, enforces a timeout and releases workers on completion, failure,
// timeout or plugin unload. disposePreflight() also cancels every queued job of
// the old lifecycle so it can never start a worker after unload.
import { Worker } from 'node:worker_threads';
import { preflightFailure, runPreflightCore } from './preflight-core.js';

export { runPreflightCore };

const DEFAULT_TIMEOUT_MS = 300000;
const OPTION_FIELDS = ['homeDir', 'profileDir', 'target', 'workspaceRoot', 'agentsDir', 'clientPreferences'];

// At most one scan worker runs at a time; identical concurrent requests share
// the same pending job instead of piling up background scans. The queue and
// pending map belong to the current lifecycle (generation).
let generation = 0;
let activeJob = null;
let disposing = false;
let pumping = false;
let startedWorkers = 0;
const queue = [];
const pendingByKey = new Map();

function scanPayload(options) {
  const payload = {};
  if (!options || typeof options !== 'object') return payload;
  for (const field of OPTION_FIELDS) {
    if (options[field] !== undefined) payload[field] = options[field];
  }
  // Structured clone requires plain data; the HTTP route only supplies JSON values.
  return JSON.parse(JSON.stringify(payload));
}

function timeoutOf(options) {
  const value = Number(options?.timeoutMs);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS;
}

function releaseWorker(job) {
  const { worker, timer, onExit } = job;
  if (!worker) return;
  job.worker = null;
  job.timer = null;
  job.onExit = null;
  if (timer) clearTimeout(timer);
  if (onExit) process.removeListener('exit', onExit);
  try { worker.removeAllListeners(); } catch { /* already gone */ }
  worker.terminate().catch(() => {});
}

function settleJob(job, result) {
  if (job.settled) return;
  job.settled = true;
  if (job.state === 'queued') {
    const index = queue.indexOf(job);
    if (index >= 0) queue.splice(index, 1);
  }
  releaseWorker(job);
  if (pendingByKey.get(job.key) === job) pendingByKey.delete(job.key);
  if (activeJob === job) activeJob = null;
  job.resolve(result);
  if (!disposing) pump();
}

function startJob(job) {
  job.state = 'running';
  activeJob = job;
  startedWorkers += 1;
  let worker;
  try {
    worker = new Worker(new URL('./preflight-worker.js', import.meta.url), { workerData: job.payload });
  } catch {
    settleJob(job, preflightFailure(job.options, 'SOURCE_SCAN_FAILED'));
    return;
  }
  job.worker = worker;
  job.onExit = () => { try { worker.terminate(); } catch { /* process is exiting */ } };
  process.once('exit', job.onExit);
  job.timer = setTimeout(() => settleJob(job, preflightFailure(job.options, 'PREFLIGHT_TIMEOUT')), job.timeoutMs);
  worker.once('message', message => {
    if (message && message.ok === true && message.result) settleJob(job, message.result);
    else settleJob(job, preflightFailure(job.options, message?.error?.code || 'SOURCE_SCAN_FAILED'));
  });
  worker.once('error', () => settleJob(job, preflightFailure(job.options, 'SOURCE_SCAN_FAILED')));
  worker.once('exit', () => { if (!job.settled) settleJob(job, preflightFailure(job.options, 'SOURCE_SCAN_FAILED')); });
}

function pump() {
  if (pumping || disposing || activeJob) return;
  pumping = true;
  try {
    while (!activeJob && queue.length > 0) {
      const job = queue.shift();
      if (job.settled) continue;
      if (job.generation !== generation) {
        settleJob(job, preflightFailure(job.options, 'PREFLIGHT_CANCELLED'));
        continue;
      }
      startJob(job);
    }
  } finally {
    pumping = false;
  }
}

/**
 * Read-only preflight for the cold backup. Same options and result contract as
 * before; the scan itself runs off the host event loop.
 */
export async function runPreflight(options = {}) {
  let payload;
  try {
    payload = scanPayload(options);
  } catch {
    return preflightFailure(options, 'SOURCE_SCAN_FAILED');
  }
  const key = `${generation}:${JSON.stringify(payload)}`;
  const existing = pendingByKey.get(key);
  if (existing && !existing.settled) return existing.promise;
  let resolveJob;
  const promise = new Promise(resolve => { resolveJob = resolve; });
  const job = {
    key,
    generation,
    state: 'queued',
    payload,
    options,
    timeoutMs: timeoutOf(options),
    promise,
    resolve: resolveJob,
    settled: false,
    worker: null,
    timer: null,
    onExit: null,
  };
  pendingByKey.set(key, job);
  queue.push(job);
  pump();
  return await promise;
}

/**
 * Plugin unload / host teardown: cancel the running scan and every queued job
 * of the current lifecycle. Queued jobs resolve with PREFLIGHT_CANCELLED and
 * never create a worker; a later lifecycle starts clean.
 */
export function disposePreflight() {
  generation += 1;
  disposing = true;
  try {
    if (activeJob && !activeJob.settled) {
      settleJob(activeJob, preflightFailure(activeJob.options, 'PREFLIGHT_CANCELLED'));
    }
    while (queue.length > 0) {
      const job = queue.shift();
      if (!job.settled) settleJob(job, preflightFailure(job.options, 'PREFLIGHT_CANCELLED'));
    }
    for (const [key, job] of [...pendingByKey]) {
      if (job.generation !== generation) {
        if (!job.settled) settleJob(job, preflightFailure(job.options, 'PREFLIGHT_CANCELLED'));
        else if (pendingByKey.get(key) === job) pendingByKey.delete(key);
      }
    }
  } finally {
    disposing = false;
  }
  pump();
}

export const __internals = {
  activeWorkerCount: () => (activeJob && activeJob.worker ? 1 : 0),
  pendingCount: () => pendingByKey.size,
  queuedCount: () => queue.length,
  workerStarts: () => startedWorkers,
};
