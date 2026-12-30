// Lightweight read-only preflight entry point (v0.8.4). Preflight only performs
// cheap path/safety/space checks and directory-name counting, so it runs directly
// in a few milliseconds without a worker thread, queue or background scan.
// Identical concurrent calls share one in-flight Promise; nothing is cached after
// completion, so repeated page opens always get fresh checks with no backlog.
import { preflightFailure, runPreflightCore } from './preflight-core.js';

export { runPreflightCore };

const OPTION_FIELDS = ['homeDir', 'profileDir', 'target'];
const inFlight = new Map();

export async function runPreflight(options = {}) {
  let payload;
  try {
    payload = {};
    if (options && typeof options === 'object') {
      for (const field of OPTION_FIELDS) {
        if (options[field] !== undefined) payload[field] = options[field];
      }
    }
    payload = JSON.parse(JSON.stringify(payload));
  } catch {
    return preflightFailure(options, 'SOURCE_SCAN_FAILED');
  }
  const key = JSON.stringify(payload);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const job = Promise.resolve()
    .then(() => runPreflightCore(payload))
    .catch(() => preflightFailure(options, 'SOURCE_SCAN_FAILED'))
    .finally(() => { if (inFlight.get(key) === job) inFlight.delete(key); });
  inFlight.set(key, job);
  return job;
}

export function disposePreflight() {
  inFlight.clear();
}

export const __internals = {
  pendingCount: () => inFlight.size,
};
