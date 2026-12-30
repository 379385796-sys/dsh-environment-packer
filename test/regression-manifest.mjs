// One declarative regression manifest. Every formal entry, whether it needs DSH
// fully closed, and its real timeout live here; run-regressions.mjs and the
// manifest consistency test read the same table so they cannot drift apart.
export const nodeEntries = [
  { file: 'folder-backup-test.mjs' },
  // Crossing the old archive caps for real takes ~12 minutes on a hard disk:
  // 130 MiB single file, >2 GiB payload, >60,000 entries, then a full re-read.
  { file: 'folder-capacity-test.mjs', timeoutMs: 1500000 },
  { file: 'credentials-test.mjs' },
  { file: 'session-index-test.mjs' },
  { file: 'ui-overview-test.mjs' },
  { file: 'client-bundle-test.mjs' },
  { file: 'cold-retention-test.mjs' },
  { file: 'tgz-test.mjs' },
  { file: 'v074-inode-precision.cjs' },
  { file: 'v074-ps1-encoding.cjs' },
  { file: 'v075-regression-manifest.mjs' },
  { file: 'v077-compat-test.mjs' },
  { file: 'v077-backup-integrity-test.mjs' },
  { file: 'v077-release-consistency-test.mjs' },
  { file: 'v077-scope-test.mjs' },
  { file: 'v080-compat-test.mjs' },
  { file: 'v080-agent-layer-test.mjs' },
  { file: 'v080-hardening-test.mjs' },
  { file: 'preflight-test.mjs' },
  { file: 'preflight-async-test.mjs' },
  { file: 'preflight-lifecycle-test.mjs' },
  { file: 'v081-route-test.mjs' },
  { file: 'v081-coldflow-test.mjs' },
  { file: 'v085-slow-storage-test.mjs', timeoutMs: 600000 },
  { file: 'history-layout-test.mjs' }
];
export const psEntries = [
  { file: 'cold-view-test.ps1', testRoot: true },
  { file: 'appearance-controls-test.ps1', testRoot: true },
  { file: 'cold-paint-log-test.ps1', testRoot: true },
  { file: 'final-layout-test.ps1', testRoot: true },
  { file: 'result-state-test.ps1', testRoot: true },
  { file: 'assistant-minimize-test.ps1', testRoot: true },
  { file: 'v070-motion-test.ps1', testRoot: true }
];
// Deliberately not formal regression entries. The reason is part of the
// manifest so a file cannot disappear from the suite silently.
export const classifiedUtilities = {
  'regression-manifest.mjs': 'manifest table imported by run-regressions.mjs and its consistency test'
};
export const testArtifacts = names => names.filter(n => /\.(?:mjs|ps1)$/.test(n) && n !== 'run-regressions.mjs');
export const registeredFiles = [...nodeEntries, ...psEntries].map(e => e.file);
export const requiresDshClosed = [...nodeEntries, ...psEntries].filter(e => e.requiresDshClosed === true).map(e => e.file);
export function auditManifest(availableFiles) {
  const errors = [];
  const duplicates = registeredFiles.filter((name, index) => registeredFiles.indexOf(name) !== index);
  if (duplicates.length) errors.push({ code: 'DUPLICATE_TEST_ENTRY', detail: [...new Set(duplicates)] });
  const missing = registeredFiles.filter(name => !availableFiles.includes(name));
  if (missing.length) errors.push({ code: 'MISSING_TEST_ENTRY', detail: missing });
  const unclassified = testArtifacts(availableFiles).filter(name => !registeredFiles.includes(name) && !classifiedUtilities[name]);
  if (unclassified.length) errors.push({ code: 'UNCLASSIFIED_TEST_ENTRY', detail: unclassified });
  return errors;
}
