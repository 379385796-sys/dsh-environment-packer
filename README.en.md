# DSH Environment Packer

**Environment Backup · Save the current DSH environment as a folder and restore it in a new environment; v0.7.7 also ships a safe restore CLI.**

[![Version 0.7.7](https://img.shields.io/badge/version-0.7.7-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[Download v0.7.7](#download-and-install) · [Get started](#back-up-and-restore) · [Documentation](#documentation-and-feedback) · [简体中文](README.md)

Packer stores the current DSH environment as a structured folder (Profile, user data, session history, workspace associations, plugins and dependencies, memory and skills) that any Agent can read directly. v0.7.7 targets **DSH 0.3.0-rc.4** and adds a **safe restore CLI run while DSH is closed**: pre-restore snapshot, conflict-preserving merge into non-empty targets, incompatible-plugin isolation, and automatic rollback/recovery on failure or interruption. It also safely reads and restores historical v0.7.6 backups created on DSH 0.2.x.

## What the backup keeps

- **Full environment backup**: current Profile, user data, session history, workspace associations, Agent instructions, plugins and dependencies, local packages, memory and skills.
- **Agent-readable**: one entry document + structured index + raw files; the backup folder stays read-only.
- **Coverage audit**: declared plugins missing a runtime entry/export file produce a critical gap, so byte verification can no longer be mistaken for complete coverage.
- **Precise credential filtering**: credential stores in user/config areas are excluded and JSON/YAML secret fields are cleared; `node_modules` program files and `.md` memory documents are no longer removed by filename keywords. API keys are never stored.
- **Safe restore CLI**: `node bin/restore.mjs` is a read-only dry run by default; writes are snapshotted and journaled; failures or crashes can be rolled back or recovered automatically.
- **Cross-version plugin compatibility**: checks `engines.dsh` / DSH peer ranges against the target DSH version; incompatible plugins keep their files, dependencies and config but are not enabled, with upgrade guidance in the report.
- **Session/workspace associations**: merges DSH 0.3 `workspace.json` (WorkspaceId keys) and sessions; explicit path mapping rewrites session header `cwd`, directory-change events and projectKey directories.
- **Proven mechanisms retained**: standalone cold-backup assistant, installation/target-scoped process detection, task lock, read leases, interruption handling and per-file SHA-256 checks.

## Screenshot

<img src="docs/images/packer-assistant-v0.7.6.jpg" width="800" alt="Packer standalone cold-backup assistant success page (v0.7.6 UI; v0.7.7 keeps the same layout and interaction)">

The screenshot is from the v0.7.6 isolated test environment; v0.7.7 keeps the same settings page and assistant layout and only updates the version, restore help and coverage warning.

## Download and install

Download from the [v0.7.7 release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7) and verify SHA-256 against the same page:

| Download | Purpose |
| --- | --- |
| [Plugin TGZ](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.7/dsh-environment-packer-0.7.7.tgz) | Install into DSH |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.7/SHA256SUMS.txt) | Verify downloads |

Save your work, fully quit all DSH instances, then install the TGZ through the Desktop plugin manager. With the CLI configured:

```text
dsh plugin --profile desktop add "<TGZ absolute path>" --offline --ignore-scripts
```

Restart and confirm **Settings → Environment Backup** shows 0.7.7. The target host is DSH `0.3.0-rc.4` (`engines.dsh: >=0.3.0-rc.4 <0.4.0-0`).

Market entry: [DSH Market directory](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml).

## Back up and restore

### Back up the current environment

1. In **Settings → Environment Backup → Backup**, click “Create full environment backup (offline)”, choose the destination and confirm the private-data notice.
2. Let the standalone assistant take over, save work and normally quit all DSH instances (including the tray), then confirm in the assistant.
3. Wait for copying and verification to finish. You get a `DSH-Backup-YYYYMMDD-HHMMSS` folder; the result page can open it or copy the recovery instruction.

### Restore in a new environment

**Option 1: Packer safe restore CLI (recommended, new in v0.7.7)**

Fully quit the target DSH, preview read-only with Packer's CLI (needs a Node.js 22+ runtime), then apply:

```text
node bin/restore.mjs --backup "<backup folder>" --home "<target DSH_HOME>" --app-root "<DSH install root>"
node bin/restore.mjs --backup "<backup folder>" --home "<target DSH_HOME>" --app-root "<DSH install root>" --apply
```

- The preview writes nothing; `--apply` refuses to run while a DSH instance for that environment is active.
- Differing existing target files are never overwritten: the target copy stays and the backup copy is stored under `<DSH_HOME>/.packer-restore/<run>/conflicts/` and reported.
- `package.json`, `cordis.patch.yml` and `workspace.json` are merged structurally with target values winning; empty redacted secret fields never overwrite existing target secrets.
- Plugins incompatible with the target DSH version are not added to `dsh.profile.bundles`; their files, dependencies and patch entries are preserved and reported in `disabled-plugins.json` / `disabled-plugins.yml`.
- Every write is snapshotted in `snapshot/` and journaled; failure rolls back automatically and the next run rolls back an interrupted transaction.
- For path changes use `--workspace-map "old=new"` (repeatable); the report is `<DSH_HOME>/.packer-restore/<run>/restore-report.json`.
- `data/inbox/` is not restored by default; `--include-inbox` only writes it to an inert area.

**Option 2: Ask the Agent in the target DSH**

Point the Agent at the backup folder and send:

> Read this DSH environment backup folder and restore it for this machine's actual environment. Pause and ask me when something cannot be determined.

The Agent inspects backup and target read-only first, asks the few questions that change the outcome (workspace mapping, same-name data, plugin reinstall method), then restores and verifies. API keys must be entered again.

See [Agent recovery guide](docs/AGENT-RECOVERY.md) and [Backup format](docs/BACKUP-FORMAT.md).

## Scope and important notes

Windows x64 DSH Desktop, target DSH `0.3.0-rc.4`.

- **Backup scope**: current Profile tree (without `.pnpm` virtual store), `DSH_HOME` user data, workspace instructions/skills, plugin files, local `file:` packages and native Mnemon runtime (prefers the Profile's configured `cliPath`). Project source code is not included.
- **Prepare separately**: DSH installer, workspace project files, external model resources.
- **Not stored**: API keys and recognized credentials. Session bodies, third-party plugin databases and attachments may contain sensitive content users pasted earlier; keep backups private.
- **Restore limits**: data that cannot be merged safely keeps both originals and is reported as a conflict; incompatible plugins are never forced by rewriting engines; third-party API incompatibilities require upgrading the plugin; API keys must be re-entered.

> **A backup may contain private sessions, user data and plugin data. Do not share it publicly.**

Per-file SHA-256 proves “written bytes match generation time”; the coverage audit proves “required runtime files in the declared scope were not omitted”. Neither proves the source is trustworthy nor that business data is parseable on a different DSH version. See [Compatibility and acceptance boundaries](docs/COMPATIBILITY.md).

## Documentation and feedback

- **Usage**: [Agent recovery guide](docs/AGENT-RECOVERY.md) · [Backup format](docs/BACKUP-FORMAT.md) · [UI notes](docs/ui-design.md)
- **Maintenance**: [Compatibility](docs/COMPATIBILITY.md) · [Upgrade and rollback](docs/UPGRADE-ROLLBACK.md) · [Uninstall and cleanup](docs/CLEANUP.md) · [Build and test](docs/BUILD-TEST.md)
- **Releases**: [CHANGELOG](CHANGELOG.md) · [v0.7.7 notes](docs/RELEASE-0.7.7.md) · [All releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **Issues**: [Open an issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

[MIT License](LICENSE). Do not attach backup contents, credentials or unredacted logs to issues.
