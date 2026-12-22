// Read-only preflight entry point. The actual scan (and every safety check) runs
// in lib/preflight-worker.js on a worker thread: the DSH host thread only
// validates options, keeps at most one scan worker active, enforces a timeout
// and releases the worker on completion, failure, timeout or plugin unload.
import { Worker } from 'node:worker_threads';
import { preflightFailure, runPreflightCore } from './preflight-core.js';

export { runPreflightCore };

const DEFAULT_TIMEOUT_MS = 300000;
const OPTION_FIELDS = ['homeDir', 'profileDir', 'target', 'workspaceRoot', 'agentsDir', 'clientPreferences'];

// At most one scan worker runs at a time; identical concurrent requests share
// the same result instead of piling up background scans.
const activeJobs = new Set();
const pendingByKey = new Map();
let chain = Promise.resolve();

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

function spawnWorker(payload, timeoutMs, original) {
  return new Promise(resolve => {
    let worker;
    try {
      worker = new Worker(new URL('./preflight-worker.js', import.meta.url), { workerData: payload });
    } catch {
      resolve(preflightFailure(original, 'SOURCE_SCAN_FAILED'));
      return;
    }
    let settled = false;
    let timer = null;
    const job = {
      worker,
      cancel: () => finish(preflightFailure(original, 'PREFLIGHT_CANCELLED')),
    };
    const onExit = () => { try { worker.terminate(); } catch { /* process is exiting */ } };
    const finish = result => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      process.removeListener('exit', onExit);
      activeJobs.delete(job);
      try { worker.removeAllListeners(); } catch { /* already gone */ }
      worker.terminate().catch(() => {});
      resolve(result);
    };
    activeJobs.add(job);
    process.once('exit', onExit);
    timer = setTimeout(() => finish(preflightFailure(original, 'PREFLIGHT_TIMEOUT')), timeoutMs);
    worker.once('message', message => {
      if (message && message.ok === true && message.result) finish(message.result);
      else finish(preflightFailure(original, message?.error?.code || 'SOURCE_SCAN_FAILED'));
    });
    worker.once('error', () => finish(preflightFailure(original, 'SOURCE_SCAN_FAILED')));
    worker.once('exit', () => { if (!settled) finish(preflightFailure(original, 'SOURCE_SCAN_FAILED')); });
  });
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
  const key = JSON.stringify(payload);
  const pending = pendingByKey.get(key);
  if (pending) return pending;
  const timeoutMs = timeoutOf(options);
  const run = () => spawnWorker(payload, timeoutMs, options);
  const scheduled = chain.then(run, run);
  chain = scheduled.then(() => {}, () => {});
  pendingByKey.set(key, scheduled);
  try {
    return await scheduled;
  } finally {
    pendingByKey.delete(key);
  }
}

/** Terminate any running scan worker (plugin unload / host teardown). */
export function disposePreflight() {
  for (const job of [...activeJobs]) {
    try { job.cancel(); } catch { /* best effort */ }
  }
}

export const __internals = {
  activeWorkerCount: () => activeJobs.size,
  pendingCount: () => pendingByKey.size,
};
