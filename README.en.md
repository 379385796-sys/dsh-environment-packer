# DSH Environment Packer

**Environment backup: save your current DSH environment as a folder, and let the Agent in the new environment restore it.**

[![Version 0.7.6](https://img.shields.io/badge/version-0.7.6-4D6BFE)](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.6)
![Windows x64](https://img.shields.io/badge/platform-Windows_x64-697586)
[![MIT License](https://img.shields.io/badge/license-MIT-697586)](LICENSE)

[Download v0.7.6](#download-and-install) · [Get started](#back-up-and-restore) · [Documentation](#documentation-and-feedback) · [简体中文](README.md)

Packer does one thing: **it saves your DSH environment completely and accurately.** Restoring is left to the Agent in the target environment, which knows that machine's paths, versions and data differences better than any fixed installer — no restore program, and no need to install this plugin first.

v0.7.6 removes the standalone restorer and the ZIP environment archive. A backup is now a structured folder whose `README.md`, `index/*.json` and `docs/*.md` are written for an Agent to read directly.

## What a backup keeps

- **The whole environment**: the selected Profile, user data, session history, workspace links, Agent instructions, plugins and dependencies, local installers, memory and skills.
- **Agent-readable by design**: one entry document, structured indexes, and untouched original files — read on demand instead of loading everything into context.
- **Session ↔ Workspace links made explicit**: the on-disk session directory, the session header `cwd` and the workspace registry are cross-referenced, so a moved workspace is a known problem rather than a mystery.
- **No API keys**: credential files are excluded during collection and secret fields are cleared in configuration; providers, model names, base URLs and parameters are preserved.
- **The proven mechanics unchanged**: assistant hand-off, process detection, task lock, interruption handling, cleanup and per-file verification.
- **Old capacity caps removed**: no 128 MiB per file, 2 GiB total or 60,000-entry archive limit.

## A look at the UI

<img src="docs/images/packer-assistant-v0.7.6.jpg" width="800" alt="Packer v0.7.6 standalone cold-backup assistant on success: real folder path, file count and per-file verification result">

Screenshots come from an isolated test environment and contain no private sessions, paths or keys. The settings-page screenshot is added once the real-host acceptance pass is done; open items are listed in [compatibility and acceptance boundaries](docs/COMPATIBILITY.md).

## Download and install

Download from the [v0.7.6 release](https://github.com/379385796-sys/dsh-environment-packer/releases/tag/v0.7.6) and check SHA-256 against the same page:

| Download | Purpose |
| --- | --- |
| [Plugin TGZ](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.6/dsh-environment-packer-0.7.6.tgz) | Install into DSH |
| [SHA256SUMS.txt](https://github.com/379385796-sys/dsh-environment-packer/releases/download/v0.7.6/SHA256SUMS.txt) | Verify downloads |

Quit every DSH instance normally, then install the TGZ through the Desktop plugin manager. With the CLI configured:

```text
dsh plugin --profile desktop add "<absolute path to TGZ>" --offline --ignore-scripts
```

Restart and confirm **Settings → Environment Backup** shows 0.7.6. Upgrading from 0.7.5 reuses the existing pnpm store; "incompatible with old ZIP environment backups" concerns backup files, not plugin upgrades — see [Upgrade and rollback](docs/UPGRADE-ROLLBACK.md).

Market entry: [DSH Market listing](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/379385796-sys__dsh-environment-packer.yml).

## Back up and restore

### Back up here

1. In **Settings → Environment Backup → Backup**, choose "Create full environment backup (offline)", pick a location and confirm the private-data notice.
2. Wait for the independent assistant to take over, save your work, quit every DSH instance normally (tray included), then confirm in the assistant.
3. When copying and verification finish you get a `DSH-Backup-YYYYMMDD-HHMMSS` folder. The result page can open the folder or copy the restore instruction.

### Restore there

1. Copy the backup folder to the target machine.
2. Open DeepSeek Harness and give the Agent the folder path.
3. Send:

   > Read this DSH environment backup folder and restore it according to this machine's actual environment. If anything is uncertain, pause and ask me.

The Agent inspects both sides read-only first, asks only the few questions that change the outcome (workspace mapping, conflicting data, how to reinstall plugins), then restores and actually verifies the result. API keys must be re-entered by you.

See the [Agent recovery guide](docs/AGENT-RECOVERY.md) for the full procedure and the [backup format](docs/BACKUP-FORMAT.md) for the folder layout.

## Scope and caveats

Windows x64 DSH Desktop.

- **Captured**: the selected Profile tree (without the `.pnpm` virtual store), `DSH_HOME` user data, identified workspace instructions and skills, plugin files, local `file:` installers and native tools. Workspace project sources are not included.
- **Prepare separately**: the DSH installer, workspace project files, external model assets.
- **Not stored**: API keys and identified credentials. Historical session bodies and third-party plugin databases may still contain secrets the user pasted; Packer only excludes recognized credential files and fields. Keep the folder private.

> **A backup can contain private sessions, user data and plugin data. Never share it publicly.**

Per-file SHA-256 proves the bytes match what was written. It does not prove the source was trustworthy, and it does not mean the restored environment works. Results depend on the target Agent, DSH version and data compatibility — see [Compatibility](docs/COMPATIBILITY.md).

## Documentation and feedback

- **Using it**: [Agent recovery](docs/AGENT-RECOVERY.md) · [Backup format](docs/BACKUP-FORMAT.md) · [UI reference](docs/ui-design.md)
- **Maintaining it**: [Compatibility](docs/COMPATIBILITY.md) · [Upgrade and rollback](docs/UPGRADE-ROLLBACK.md) · [Cleanup](docs/CLEANUP.md) · [Build and test](docs/BUILD-TEST.md)
- **Releases**: [CHANGELOG](CHANGELOG.md) · [v0.7.6 notes](docs/RELEASE-0.7.6.md) · [All releases](https://github.com/379385796-sys/dsh-environment-packer/releases)
- **Issues**: [Open an issue](https://github.com/379385796-sys/dsh-environment-packer/issues)

[MIT License](LICENSE). Please do not attach backup folders, credentials or unredacted logs to an issue.
