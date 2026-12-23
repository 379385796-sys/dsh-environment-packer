# DSH Environment Packer

**Back up as completely as possible. Restore on your own terms.**

[![Version 0.8.2](https://img.shields.io/badge/version-0.8.2-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[Download](#download-and-install) · [How it works](#backup-and-restore) · [Documentation](#documentation-and-feedback) · [简体中文](README.md)

Environment Packer is an environment backup plugin for DSH (DeepSeek Harness).

It does one thing: in the environment you already know, it saves your current DSH environment as completely as possible into a **readable, verifiable structured folder** — the selected Profile, user data, session history, workspace associations, Agent instructions, plugins and configuration, local packages, memory and Skills.

Restore is left to an AI Agent in the target environment: give it the backup folder and describe what you want in natural language. It reads the backup, manifest and recovery guides, then restores the environment according to your intent and the actual target environment.

## Design philosophy: separate backup from restore

**Packer backs up; an Agent restores through natural-language instructions.**

Why not have the backup tool restore the environment too? Because every restore faces a different situation:

- Paths, drive letters and existing workspaces differ between machines;
- Source and target may run different DSH versions, plugin versions and config formats;
- The target often already has its own sessions, memory, model configuration and credentials that must not be overwritten mechanically;
- What users actually want is specific: "restore only these sessions", "keep my current model configuration", "disable old incompatible plugins for now" — not a fixed procedure.

A capable AI Agent can inspect the environment, compare differences, ask the few questions that matter and act within your authorization. That is more reliable than hard-coding restore logic into a backup tool. So Packer focuses on making the backup complete, readable and verifiable, and ships clear recovery guides and indexes. **You never need to learn or run a Packer-specific restore command.**

## How it works

```text
Current DSH environment
  Profile · user data · sessions · workspaces · plugins · config · memory
        │
        │  Packer offline cold backup: collect → credential handling → guides/indexes → per-file verification
        ▼
DSH-Backup-YYYYMMDD-HHMMSS/
  README.md · manifest.json · checksums.sha256 · docs/ · index/ · data/ · meta/
        │
        │  Copy to the target machine; hand it to an AI Agent with your natural-language request
        ▼
AI Agent
  verify backup integrity → understand target environment and version differences
  → confirm key decisions → restore/merge data → handle incompatible plugins and missing runtimes
  → start DSH and verify
        ▼
Target DSH environment (usable on your terms)
```

## What it does

- **Unified backup experience (v0.8.1)**: a redesigned plugin page and standalone backup assistant with pre-backup environment preflight, estimated scope and size, live task progress, backup history, and light/dark themes — making backup more intuitive and fluid.
- **Bounded backup history (v0.8.2)**: keeps only the five most recent backup records (success, failed and cancelled alike), safely evicting the oldest beyond that limit; "Records & Help" shows the same five recent records, and actual backup folders are never touched.
- **Full environment backup**: saves the selected Profile's plugins and configuration, `DSH_HOME` user data, session history, workspace instructions and Skills, external memory/skill/Agent data, local `file:` packages and the native Mnemon runtime. Files keep their original formats, so both Agents and people can read the folder directly.
- **Data-specific entry and enriched indexes (v0.8.0)**: the root `README.md` of every backup is generated from the scan and gives version, counting rules, gap severity, a plugin compatibility table and restore points on one page; `index/plugins.json` records declaration-level compatibility, source activation (`inSourceBundles` / `sourceActivation`) and runtime gaps; `index/sessions.json` adds the session title (only the title DSH itself stored), workspace, archived/pinned state and event count; `index/workspaces.json` fixes the UUID-key false mismatch and exposes archived/pinned IDs; new `index/relationships.json` (related scope: counts/dirs/samples) and `index/verification.json` (post-restore assertions, including `not-bundled-not-enabled`) complement `docs/01-restore.md` through `05-limits.md`.
- **Per-file integrity verification**: every file gets a SHA-256 record; after writing, files are re-read and compared one by one. Missing, altered or incomplete output fails loudly.
- **Coverage audit**: distinguishes "bytes of included files are intact" from "everything that should be backed up is included". A declared plugin missing a runtime entry/export file becomes a critical gap (`manifest.coverage.complete=false`), so a passing checksum is never reported as complete coverage; exclusions, skips, read failures and missing runtimes are recorded and surfaced.
- **Precise credential protection**: real credential stores (`.credentials.*`, `.env*`, `auth.json`, private key/key-store files, etc., including `.bak`, `.bak-*` and `.bak.*` copies) are excluded and JSON/YAML secret fields are structurally cleared. Program files under `node_modules` and Markdown memory documents are not dropped just because their names contain `token` or `secret`. Path-style field names (such as `auth/token`, `env/OPENAI_API_KEY`) are matched per segment; `@scope/name` package keys are preserved only in a confirmed lockfile (`pnpm-lock.yaml`, `package-lock.json`, etc., including `.bak` copies) or a `package.json` dependency declaration, and only when the value is a dependency version/specifier or nested dependency mapping; the same key in general configuration is still cleared. Parseable configs up to 64 MiB are redacted, larger ones are stream-scanned then excluded or recorded opaque. **API keys are not stored** and must be re-entered on the target.
- **Session and workspace associations**: the index records the on-disk `projectKey`, header `cwd` and expected directory name, and understands the DSH 0.3 WorkspaceId registry shape, so sessions lost after path changes become visible and manageable.
- **Cold-backup safety boundaries**: the standalone cold-backup assistant, process detection, task lock, read leases, interruption handling and per-file verification remain; the legacy confirmation dialog is replaced by explicit authorization on the preparation page plus the backend `authorized` check; no restore button or restore command is added.

## Natural-language restore examples

Give the backup folder path to the Agent in the target DSH and describe what you want:

**Full restore**

> Read this DSH environment backup folder and restore the whole environment to the target DSH according to this machine's actual setup. If anything is uncertain, pause and ask me.

**Selective restore**

> Restore only session `session-abc` and my writing presets from the backup; leave other sessions and plugins alone, and restore only `writing-notes.md` from memory.

**Cross-version restore**

> This backup was created on DSH 0.2.2-rc.5 and I am now on DSH 0.3.0-rc.4. Restore user data, historical sessions, workspace registry and compatible plugins; keep files and config for incompatible old plugins but do not enable them, and tell me which ones need an upgrade.

**Preserve existing data**

> Merge the backup's historical sessions into my current workspace, but keep my existing sessions, memory documents, `.credentials.yaml` and current model configuration (including the existing API key). Do not write back the blank secrets from the backup.

The Agent verifies `checksums.sha256` first, reads `manifest.json` and coverage gaps, identifies source/target version differences, asks only the few questions that change the outcome, then restores and starts DSH to verify. See the [Agent recovery guide](docs/AGENT-RECOVERY.md) for the full flow, decision points and caveats.

## Screenshots

<img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-plugin-0.8.1.png" width="800" alt="Packer v0.8.1 plugin page: backup home">
<img src="https://raw.githubusercontent.com/379385796-sys/dsh-environment-packer/main/docs/images/packer-assistant-0.8.1.png" width="800" alt="Packer v0.8.1 standalone backup assistant: completion and restore guidance">

Screenshots are from v0.8.1 running in DSH 0.3.0-rc.4 with a demo environment and sanitized paths.

## Download and install

Official version **v0.8.2** is for Windows x64 DSH Desktop targeting **DSH 0.3.0-rc.4**. Release assets are published under the [v0.8.2 release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.2):

| Download | Purpose |
| --- | --- |
| [dsh-environment-packer-0.8.2.tgz](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.2/dsh-environment-packer-0.8.2.tgz) | Plugin package |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.8.2/SHA256SUMS.txt) | Verify downloads |

Save your work, fully quit all DSH instances, then install the TGZ through the Desktop plugin manager. With the CLI configured:

```text
dsh plugin --profile desktop add "<TGZ absolute path>" --offline --ignore-scripts
```

Restart and confirm **Settings → Environment Backup** shows `0.8.2`. The previous version remains available from the [v0.8.1 release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.8.1).

Market entry: [DSH Market directory](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml).

## Backup and restore

### Back up the current environment

1. Open **Settings → Environment Backup** and click “创建备份” (Create backup).
2. Choose a destination, review the estimated scope and preflight results, read the pre-backup notice, select the explicit authorization checkbox and click “启动备份助手” (Start backup assistant).
3. Follow the standalone backup assistant's prompts: save your work and normally quit all DSH instances (including the tray), then confirm and wait for file copying and per-file verification to finish.
4. When finished, open the backup folder directly or copy the restore instruction.

### Restore in a new environment

1. Copy the backup folder to the target machine (keep it read-only; do not edit files inside).
2. Open DeepSeek Harness on the target and give the Agent the folder path.
3. Describe your request in natural language, for example:

   > Read this DSH environment backup folder and restore it according to this machine's actual environment. If anything is uncertain, pause and ask me.

The Agent inspects the backup and target read-only first, restores within your authorization, and starts DSH to verify sessions, plugins and data. The data-specific `README.md` at the backup root, `index/relationships.json` and `index/verification.json` define related-file scope and post-restore checks; historical v0.7.6 / v0.7.7 folder backups remain readable by the Agent; old ZIP environment backups are not compatible and no converter is provided.

## Scope and important notes

Windows x64 DSH Desktop, target DSH **0.3.0-rc.4**.

- **Included**: selected Profile plugins and configuration, `DSH_HOME` user data (sessions, storages, memory, Skills, `AGENTS.md`, attachments, market records, rewind snapshots, model assets, etc.), recognized workspace instructions and Skills (including workspace `.dsh/` data), external data roots, local `file:` packages, the native Mnemon runtime, and unclassified home data (stored inert under `data/inbox/`).
- **Not included**: workspace project source code, the DSH installer/runtime, caches/logs/telemetry, other Profiles, Windows metadata such as ACLs/ownership/timestamps, recognized credential files/fields (including `.bak` copies), and `.dsh*` sibling directories next to workspace `.dsh/` (disclosed only as a non-critical gap).
- **Backups are unencrypted**: folders may contain private sessions, user data, plugin data and sensitive content pasted into conversation history earlier. Keep them safe; do not share them publicly or upload them to public repositories.
- **Coverage has limits**: “as completely as possible” is not “absolutely complete”. Custom workspace configuration, caches, unrecognized plugin data or unreadable files may be outside the backup; `manifest.json`, `meta/coverage.json` and `checksums.sha256` record the scope, exclusions, redactions/opaque entries and gaps truthfully. Passing SHA-256 checks only proves included bytes match generation time; it does not prove every expected file was included, nor that restored business data is guaranteed to work.
- **Restore results depend on the actual environment**: restore is executed by the Agent under your authorization; not every cross-version combination or third-party plugin can be guaranteed to work. Incompatible plugins need upgrading or reinstalling, API keys must be re-entered, and data that cannot be merged safely (e.g. SQLite/binary files) should keep both originals. If a historical v0.7.6 backup already lost files to the old filter, the missing bytes cannot be recreated.
- **Target DSH version**: only the actually validated `0.3.0-rc.4` is declared (`engines.dsh: "0.3.0-rc.4"`); unvalidated future hosts are not claimed.
- **Local package audit notice**: if a local TGZ installed via `file:` contains a program file named `credentials.*` (for example this plugin's own `assets/credentials.cjs`), the backup static audit may record a `tar-entry-sensitive` notice. It does not affect installation, backup writing or restore, and will be improved in a later release.
- **Known limits**: in a real 20-plugin environment, the navigation layer (data-specific README, enriched indexes, and relationships/verification indexes) measured about 67.8KB → 140.0KB (+106.6%) — an absolute increase of about 72.2KB, or roughly 0.01% of the ~732MB actual backup: a small storage cost that buys richer structured information and a more direct Agent navigation path. Existing research does not guarantee performance gains for every Agent or restore task; plugin compatibility is declaration-level only (`engines.dsh` / DSH peer ranges against the source DSH version), not a runtime API guarantee and not a prediction for the target DSH version, and `enginesNode` must be checked on the target; `relationships.json` is a heuristic scope hint, not a default restore set; credential protection covers only recognized credential files/copies and JSON/YAML config fields and does not promise that arbitrary session text, attachments, binaries or third-party private data contains no sensitive strings.

## Documentation and feedback

- **Usage**: [Agent recovery guide](docs/AGENT-RECOVERY.md) · [Backup format](docs/BACKUP-FORMAT.md) · [UI notes](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/ui-design.md)
- **Maintenance**: [Compatibility and acceptance boundaries](docs/COMPATIBILITY.md) · [Upgrade and rollback](docs/UPGRADE-ROLLBACK.md) · [Uninstall and cleanup](docs/CLEANUP.md) · [Build and test](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/BUILD-TEST.md)
- **Releases**: [Changelog](CHANGELOG.md) · [v0.8.2 release notes](docs/RELEASE-0.8.2.md) · [v0.8.1 release notes](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.1.md) · [v0.8.0 release notes](https://github.com/379385796-sys/dsh-environment-packer/blob/main/docs/RELEASE-0.8.0.md) · [All releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **Issues**: [Open an issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

[MIT License](LICENSE). Do not attach backup contents, credentials or unredacted logs to issues.
