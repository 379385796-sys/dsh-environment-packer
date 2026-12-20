# 升级与回退 / Upgrade and rollback

## v0.7.7

**升级**

1. 保存工作，正常退出全部 DSH 实例（含托盘）。
2. 用官方插件路径安装 `dsh-environment-packer-0.7.7.tgz`：

   ```text
   dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
   ```

3. 重启后确认 **设置 → 环境备份** 显示 `0.7.7`，宿主为 DSH `0.3.0-rc.4`。
4. 旧 v0.7.6 备份文件夹不需要转换：`node bin/restore.mjs` 可以直接预演/恢复它们。升级不会修改已有备份、`.packer-cold` 任务记录与其他插件配置。

**回退**

1. 正常退出 DSH，重新安装保留的旧 TGZ 即可（v0.7.7 未改变备份格式、任务锁或 Profile 布局）。
2. v0.7.7 的恢复运行目录位于 `<DSH_HOME>/.packer-restore/`；回退旧版前可按需保留或手动清理，旧版不会读取它。
3. 不要覆盖 Profile、删除备份或删除 `.packer-restore` 中仍需追溯的报告/快照。

## v0.7.6

**升级**

1. 保存工作，正常退出全部 DSH 实例（含托盘）。
2. 用官方插件路径安装 `dsh-environment-packer-0.7.6.tgz`，沿用现有 Profile 的 pnpm store：

   ```text
   dsh plugin --profile desktop add "<TGZ 绝对路径>" --offline --ignore-scripts
   ```

3. 重启后确认 **设置 → 环境备份** 显示 `0.7.6`。

升级**不会**修改：已生成的备份文件夹、旧 ZIP 环境备份、`.packer-cold` 下的历史任务记录、其他插件与配置。0.7.6 只是不再使用旧 ZIP。

**回退**

1. 正常退出 DSH，用同一路径重新安装保留的 0.7.5 TGZ。
2. 旧版会重新出现独立的恢复助手；0.7.6 生成的备份文件夹**不能**被 0.7.5 使用（格式变化，不是安装失败）。
3. 不要为了回退覆盖 Profile 或删除备份。

**行为差异（不是数据迁移）**

| 项 | 0.7.5 | 0.7.6 |
| --- | --- | --- |
| 备份产物 | 单个 ZIP | 结构化文件夹 |
| 恢复 | 独立恢复器 | 目标 Agent |
| API Key | 包含在 `.credentials.yaml` | 不保存 |
| 容量上限 | 128 MiB / 2 GiB / 6 万条目 | 无归档上限 |
| 界面 | 备份 / 任务与恢复 / 帮助与诊断 | 备份 / 备份记录 / 使用帮助 |

## 历史版本

0.7.5 及更早的升级/回退细节保留在 [docs/history/](history/) 与 GitHub Releases 中。它们描述当时的 ZIP 归档与恢复器，不再适用于当前版本。

通用原则不变：升级与回退都只替换插件载荷，不动 Profile、会话、其他插件与已生成的备份；不要用旧 lockfile 覆盖其他人同时做出的改动。
