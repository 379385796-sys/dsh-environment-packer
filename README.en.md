# DSH Environment Packer

**Environment Backup · Save the current DSH environment as a folder; an Agent restores it in the new environment through natural language.**

[![Version 0.7.7](https://img.shields.io/badge/version-0.7.7-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.7)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[Download v0.7.7](#download-and-install) · [Get started](#back-up-and-restore) · [Documentation](#documentation-and-feedback) · [简体中文](README.md)

Packer does one thing: **it saves your DSH environment completely and accurately.** Restoring is left to the Agent in the target environment, which knows that machine's paths, versions and data differences better than any fixed installer — no restore program, and no need to install this plugin first.

## Permanent product specification: natural-language restore

> **Packer backs up; an Agent restores through natural-language instructions.**
>
> The user only provides the backup location to a capable Agent and describes the restore request in natural language. The Agent reads the backup assets, `manifest.json`, `checksums.sha256`, `index/`, `meta/coverage.json` and the recovery guides, then plans, executes and verifies the restore within the user's authorization.
>
> Natural-language restore is the **only officially supported** restore method for Packer — not an auxiliary feature and not one option alongside a traditional programmatic restore. A Packer-native restore CLI, built-in restore execution engine, merge/rollback execution system, one-click restore button, automatic restore service, or any other product-level restore mechanism running in parallel with natural-language restore is forbidden. Users must never be asked to learn or call a Packer-specific restore command. See [AGENTS.md](AGENTS.md).
>
> v0.7.7 briefly exceeded this boundary; the same-version release correction removed it. The correction and the resulting installer hash change are documented in the [v0.7.7 notes](docs/RELEASE-0.7.7.md).

v0.7.7 targets **DSH 0.3.0-rc.4** (`engines.dsh: "0.3.0-rc.4"` — only the version actually validated), and safely reads historical v0.7.6 backups created on DSH 0.2.x. Old ZIP environment backups remain incompatible.

## What the backup keeps

- **Full environment backup**: current Profile, user data, session history, workspace associations, Agent instructions, plugins and dependencies, local packages, memory and skills.
- **Agent-readable**: one entry document + structured index + raw files; the backup folder stays read-only.
- **Coverage audit**: declared plugins missing a runtime entry/export file produce a critical gap (`manifest.coverage.complete=false`), so byte verification can no longer be mistaken for complete coverage; exclusions, skips and incomplete backups are explicitly warned about.
- **Precise credential protection**: credential stores in user/config areas are excluded and JSON/YAML secret fields are cleared; `node_modules` program files and `.md` memory documents are no longer removed by filename keywords, while exact credential stores remain excluded even inside `node_modules`; parseable configs up to 64 MiB are redacted, larger ones are stream-scanned then excluded or recorded opaque. API keys are never stored.
- **Mnemon native runtime**: captured from the Profile's configured `cliPath` where available; otherwise an explicit reinstall gap is reported.
- **Session/workspace associations**: the index records the on-disk `projectKey`, header `cwd` and expected directory name; DSH 0.3 WorkspaceId registry shape is understood.
- **Proven mechanisms retained**: standalone cold-backup assistant, installation/target-scoped process detection, task lock, read leases, interruption handling and per-file SHA-256 checks.
- **Format unchanged**: `dsh-environment-backup/1` structured folder, same as v0.7.6; original backup UI/configuration and operation flow are preserved.

## Screenshot

<img src="docs/images/packer-assistant-v0.7.6.jpg" width="800" alt="Packer standalone cold-backup assistant success page (v0.7.6 UI; v0.7.7 keeps the same layout and interaction)">

The screenshot is from the v0.7.6 isolated test environment; v0.7.7 keeps the same settings page and assistant layout and only updates the version, restore-method help and coverage warning.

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

Restart and confirm **Settings → Environment Backup** shows 0.7.7.

Market entry: [DSH Market directory](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml).

## Back up and restore

### Back up the current environment

1. In **Settings → Environment Backup → Backup**, click “Create full environment backup (offline)”, choose the destination and confirm the private-data notice.
2. Let the standalone assistant take over, save work and normally quit all DSH instances (including the tray), then confirm in the assistant.
3. When copying and verification finish you get a `DSH-Backup-YYYYMMDD-HHMMSS` folder. The result page can open the folder or copy the restore instruction.

### Restore in a new environment (the only way: natural language + Agent)

1. Copy the backup folder to the target machine.
2. Open DeepSeek Harness and give the Agent the folder path.
3. Describe the request in natural language, for example:

   > Read this DSH environment backup folder and restore it according to this machine's actual environment. If anything is uncertain, pause and ask me.

The Agent inspects the backup and target read-only first (verify `checksums.sha256`, read `manifest.json` and coverage gaps, identify source/target DSH version differences), asks only the few questions that change the outcome, then restores and actually verifies within your authorization. Full, selective, cross-version, preserve-existing-data and other personalized requirements are all expressed in natural language; **Packer provides no restore command**.

See the [Agent recovery guide](docs/AGENT-RECOVERY.md) and [Backup format](docs/BACKUP-FORMAT.md).

## Scope and important notes

Windows x64 DSH Desktop, target DSH `0.3.0-rc.4`.

- **Backup scope**: current Profile tree (without `.pnpm` virtual store), `DSH_HOME` user data, workspace instructions/skills, plugin files, local `file:` packages and native Mnemon runtime (prefers the Profile's configured `cliPath`). Project source code is not included.
- **Prepare separately**: DSH installer, workspace project files, external model assets.
- **Not stored**: API keys and recognized credentials. Session bodies, third-party plugin databases and attachments may contain sensitive content users pasted earlier; keep backups private.
- **Restore limits**: restore execution, conflict handling, target-environment protection and verification belong to the Agent under natural-language authorization. Incompatible plugins, missing runtimes and third-party API incompatibilities require upgrading the corresponding plugin; API keys must be re-entered; if a historical v0.7.6 backup already lost files to the old filter, missing bytes cannot be recreated.

> **A backup may contain private sessions, user data and plugin data. Do not share it publicly.**

Per-file SHA-256 proves “written bytes match generation time”; the coverage audit proves “no critical coverage gap in the declared scope”. Neither proves the source is trustworthy nor that business data is parseable on a different DSH version. See [Compatibility and acceptance boundaries](docs/COMPATIBILITY.md).

## Documentation and feedback

- **Usage**: [Agent recovery guide](docs/AGENT-RECOVERY.md) · [Backup format](docs/BACKUP-FORMAT.md) · [UI notes](docs/ui-design.md)
- **Maintenance**: [Compatibility](docs/COMPATIBILITY.md) · [Upgrade and rollback](docs/UPGRADE-ROLLBACK.md) · [Uninstall and cleanup](docs/CLEANUP.md) · [Build and test](docs/BUILD-TEST.md)
- **Releases**: [CHANGELOG](CHANGELOG.md) · [v0.7.7 notes](docs/RELEASE-0.7.7.md) · [All releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **Issues**: [Open an issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

[MIT License](LICENSE). Do not attach backup contents, credentials or unredacted logs to issues.
