// Background preflight scan. Runs the read-only inventory in a worker thread so
// the DSH host event loop keeps serving other requests while the filesystem is
// walked. All checks stay in lib/preflight-core.js; nothing here weakens them.
import { parentPort, workerData } from 'node:worker_threads';
import { runPreflightCore } from './preflight-core.js';

try {
  const result = await runPreflightCore(workerData && typeof workerData === 'object' ? workerData : {});
  parentPort.postMessage({ ok: true, result });
} catch (error) {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code) ? error.code : 'SOURCE_SCAN_FAILED';
  parentPort.postMessage({ ok: false, error: { code } });
}
