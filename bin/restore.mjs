#!/usr/bin/env node
/**
 * Packer restore CLI (v0.7.7).
 *
 * Defaults to a read-only dry run. Pass --apply to change the target; the
 * target DSH_HOME must be given explicitly and no DSH process may be running
 * for that environment. The backup folder is never modified.
 */
import fs from 'node:fs';
import path from 'node:path';
import { restoreBackup, verifyBackupFolder, readDshVersion, detectTargetWriters, recoverInterruptedRuns, RESTORE_ROOT } from '../lib/restore.js';

function usage() {
  return [
    '用法：node bin/restore.mjs --backup <备份文件夹> --home <目标 DSH_HOME> [选项]',
    '',
    '必选：',
    '  --backup <dir>             Packer 备份文件夹（只读）',
    '  --home <dir>               目标 DSH_HOME（必须显式指定）',
    '',
    '选项：',
    '  --profile <name>           目标 Profile 名（默认取备份 meta/source.json，通常 desktop）',
    '  --dsh-version <ver>        目标 DSH 版本（用于插件兼容性判定；可由 --app-root 读取）',
    '  --app-root <dir>           DSH 安装根目录（含 resources/app.asar 与 DeepSeek Harness.exe）',
    '  --runtime <exe>            目标宿主可执行文件路径（--apply 需要；或使用 --app-root）',
    '  --workspace-map old=new    工作区路径映射（可重复）；同时改写对应会话 cwd/projectKey',
    '  --include-inbox            恢复 data/inbox 未归类数据到 .packer-restore/inbox（默认不恢复）',
    '  --apply                    实际写入目标（默认只读预演）',
    '  --force                    跳过进程占用检查（仅在确认 DSH 已退出时使用）',
    '  --recover                  只回滚目标中未完成的恢复事务（先退出该环境 DSH；需 --app-root/--runtime 或 --force）',
    '  --json                     输出机器可读 JSON',
    '  --help                     显示帮助',
  ].join('\n');
}

function parseArgs(argv) {
  const out = { workspaceMap: {}, includeInbox: false, apply: false, force: false, json: false, recover: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--apply') out.apply = true;
    else if (arg === '--force') out.force = true;
    else if (arg === '--json') out.json = true;
    else if (arg === '--recover') out.recover = true;
    else if (arg === '--include-inbox') out.includeInbox = true;
    else if (['--backup', '--home', '--profile', '--dsh-version', '--app-root', '--runtime'].includes(arg)) {
      const value = argv[++i];
      if (!value) throw Object.assign(new Error('INVALID_ARGUMENT'), { code: 'INVALID_ARGUMENT' });
      out[arg.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
    } else if (arg === '--workspace-map') {
      const value = argv[++i];
      const eq = typeof value === 'string' ? value.indexOf('=') : -1;
      if (eq <= 0 || eq === value.length - 1) throw Object.assign(new Error('INVALID_ARGUMENT'), { code: 'INVALID_ARGUMENT' });
      out.workspaceMap[value.slice(0, eq)] = value.slice(eq + 1);
    } else throw Object.assign(new Error('INVALID_ARGUMENT'), { code: 'INVALID_ARGUMENT' });
  }
  return out;
}

function issueSummary(result) {
  const warnings = [
    ...(result.warnings ?? []).map(w => w.code || 'WARNING'),
    ...(result.verification?.warnings ?? []).map(w => w.code || 'RESTORE_VERIFY_WARNING'),
  ];
  const skippedOther = (result.skipped ?? []).filter(s => !['PACKAGE_ARCHIVE_ONLY', 'INBOX_INERT_BY_DEFAULT'].includes(s.reason));
  const unrestored = (result.counts?.unrestoredRoots ?? 0) + (result.counts?.unrestoredNativeTools ?? 0);
  return { warnings, skippedOther, unrestored };
}

function printResult(result, json) {
  if (json) { process.stdout.write(`${JSON.stringify(result, null, 2)}\n`); return; }
  const issues = issueSummary(result);
  if (result.dryRun) {
    console.log('恢复预演（未写入任何文件）');
    console.log(`备份：${result.backup.path}（Packer ${result.backup.packerVersion ?? '未知'}，DSH ${result.backup.dshVersion ?? '未知'}）`);
    console.log(`目标：${result.target.home} · Profile ${result.target.profile} · DSH ${result.target.dshVersion}`);
    console.log(`计划写入 ${result.counts.plannedWrites} 个文件，跳过相同 ${result.counts.identicalSkipped}，冲突 ${result.counts.conflicts}`);
    console.log(`不兼容插件 ${result.counts.incompatiblePlugins}，缺失插件 ${result.counts.missingPlugins}，停用补丁条目 ${result.counts.disabledPatchEntries}`);
    if (result.counts.conflicts) console.log('冲突项已保留目标原件，实际写入时备份副本保存在 .packer-restore/<run>/conflicts/。');
    if (result.externalTargets?.length) console.log(`将写入的外部根/工具路径：${result.externalTargets.join('；')}`);
    if (result.preservedSecretFields?.length) console.log(`保留目标已有密钥的字段：${result.preservedSecretFields.length} 个`);
    if (issues.unrestored || result.counts.skippedInbox) console.log(`未恢复/跳过：外部根 ${result.counts.unrestoredRoots}，原生工具 ${result.counts.unrestoredNativeTools}，inbox ${result.counts.skippedInbox}`);
    if (issues.warnings.length) console.log(`警告/缺口：${issues.warnings.slice(0, 8).join('、')}${issues.warnings.length > 8 ? ` 等 ${issues.warnings.length} 项` : ''}`);
    if (issues.skippedOther.length) console.log(`跳过项：${issues.skippedOther.slice(0, 5).map(s => `${s.path} (${s.reason})`).join('；')}${issues.skippedOther.length > 5 ? ` 等 ${issues.skippedOther.length} 项` : ''}`);
    console.log('确认后加 --apply 执行恢复。');
    return;
  }
  const caution = issues.warnings.length + issues.skippedOther.length + issues.unrestored + (result.counts.skippedInbox ?? 0);
  console.log(caution > 0 ? `恢复已写入并校验（有 ${caution} 项需人工查看）` : '恢复完成并已逐文件校验');
  console.log(`备份：${result.backup.path}`);
  console.log(`目标：${result.target.home} · Profile ${result.target.profile} · DSH ${result.target.dshVersion}`);
  console.log(`写入 ${result.counts.plannedWrites} 个文件（新建/更新/合并），冲突 ${result.counts.conflicts}，恢复前快照 ${result.snapshot.files} 项`);
  console.log(`报告：${result.runDir ? path.join(result.runDir, 'restore-report.json') : ''}`);
  if (result.incompatiblePlugins?.length) console.log(`未启用的不兼容插件 ${result.incompatiblePlugins.length} 个（文件与配置已保留，见报告）`);
  if (result.counts.unrestoredRoots || result.counts.unrestoredNativeTools || result.counts.skippedInbox) {
    console.log(`未恢复/跳过：外部根 ${result.counts.unrestoredRoots}，原生工具 ${result.counts.unrestoredNativeTools}，inbox ${result.counts.skippedInbox}`);
  }
  if (issues.warnings.length) {
    console.log(`警告/校验提示 ${issues.warnings.length} 项：${issues.warnings.slice(0, 5).join('、')}${issues.warnings.length > 5 ? ' 等（见报告）' : ''}`);
    for (const w of [...(result.warnings ?? []), ...(result.verification?.warnings ?? [])].slice(0, 5)) {
      if (w.code) console.log(`  - ${w.code}${w.path ? `: ${w.path}` : ''}${w.detail ? ` — ${w.detail}` : ''}`);
    }
  }
  if (issues.skippedOther.length) {
    console.log(`略过的数据 ${issues.skippedOther.length} 项（详见报告）：${issues.skippedOther.slice(0, 5).map(s => `${s.path} (${s.reason})`).join('；')}${issues.skippedOther.length > 5 ? ' 等' : ''}`);
  }
  if (result.conflictCopies?.length) console.log(`冲突副本 ${result.conflictCopies.length} 个保存在 ${path.join(result.runDir, 'conflicts')}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(usage()); return 0; }
  if (!args.home) throw Object.assign(new Error('HOME_REQUIRED'), { code: 'HOME_REQUIRED' });
  if (!args.recover && !args.backup) throw Object.assign(new Error('BACKUP_REQUIRED'), { code: 'BACKUP_REQUIRED' });
  const targetHome = path.resolve(args.home);
  const backupDir = args.backup ? path.resolve(args.backup) : null;
  let targetVersion = args.dshVersion;
  let runtimePath = args.runtime ? path.resolve(args.runtime) : null;
  const appRoot = args.appRoot
    ? path.resolve(args.appRoot)
    : (process.env.DSH_DESKTOP_ROOT && process.env.DSH_DESKTOP_ROOT.trim() ? path.resolve(process.env.DSH_DESKTOP_ROOT.trim()) : null);
  if (appRoot) {
    if (!targetVersion) targetVersion = readDshVersion(appRoot);
    if (!runtimePath) {
      const candidate = path.join(appRoot, 'DeepSeek Harness.exe');
      runtimePath = fs.existsSync(candidate) ? candidate : appRoot;
    }
  }
  const writerCheck = async (profileName) => {
    if (args.force) return;
    if (!runtimePath) throw Object.assign(new Error('RUNTIME_REQUIRED'), { code: 'RUNTIME_REQUIRED' });
    const roots = [targetHome, path.join(targetHome, 'profiles', profileName)];
    const writers = detectTargetWriters({ homeDir: targetHome, runtimePath, roots, excludePids: [process.pid] });
    if (writers.length) {
      throw Object.assign(new Error('TARGET_DSH_RUNNING'), {
        code: 'TARGET_DSH_RUNNING', writers: writers.map(w => ({ pid: w.pid, born: w.born })),
      });
    }
  };
  if (args.recover) {
    const sourceProfile = readSourceProfile(backupDir);
    await writerCheck(args.profile || sourceProfile || 'desktop');
    const recovered = recoverInterruptedRuns(targetHome, { dryRun: false });
    const incomplete = recovered.filter(r => !['rolled-back', 'completed'].includes(r.status));
    if (incomplete.length) {
      if (args.json) process.stdout.write(`${JSON.stringify({ ok: false, code: 'RESTORE_RECOVERY_INCOMPLETE', recovered }, null, 2)}\n`);
      else console.error(`恢复回滚未完成：RESTORE_RECOVERY_INCOMPLETE（${incomplete.length} 个事务仍失败，保留现场，可在解除占用/权限后重试 --recover）`);
      return 1;
    }
    if (args.json) { process.stdout.write(`${JSON.stringify({ ok: true, recovered }, null, 2)}\n`); return 0; }
    console.log(`已回滚 ${recovered.length} 个未完成恢复事务`);
    return 0;
  }
  if (!targetVersion) throw Object.assign(new Error('DSH_VERSION_REQUIRED'), { code: 'DSH_VERSION_REQUIRED' });
  const dryRun = !args.apply;
  if (!dryRun) {
    // 1. Verify the backup before even asking about target writers.
    verifyBackupFolder(backupDir);
    // 2. Refuse to restore while a DSH instance for this environment is running.
    const profileName = args.profile || readSourceProfile(backupDir) || 'desktop';
    await writerCheck(profileName);
  }
  const result = await restoreBackup({
    backupDir,
    targetHome,
    profileName: args.profile,
    targetVersion,
    workspaceMap: args.workspaceMap,
    includeInbox: args.includeInbox,
    dryRun,
    confirmRestore: args.apply,
    targetQuiescent: args.apply,
    onProgress: args.json ? undefined : (p) => { if (p.phase === 'apply' && p.op === 'write' && p.count % 200 === 0) process.stderr.write(`已写入 ${p.count} 个文件...\n`); },
  });
  printResult(result, args.json);
  return 0;
}

function readSourceProfile(backupDir) {
  if (!backupDir) return null;
  try {
    const source = JSON.parse(fs.readFileSync(path.join(backupDir, 'meta', 'source.json'), 'utf8').replace(/^\uFEFF/, ''));
    return typeof source.profile === 'string' && source.profile ? source.profile : null;
  } catch { return null; }
}

main().then(code => { process.exitCode = code; }).catch(error => {
  const code = typeof error?.code === 'string' ? error.code : 'RESTORE_FAILED';
  const json = process.argv.includes('--json');
  if (json) process.stdout.write(`${JSON.stringify({ ok: false, code, rollback: error?.rollback ?? null, runDir: error?.runDir ?? null }, null, 2)}\n`);
  else {
    console.error(`恢复失败：${code}`);
    if (error?.rollback) console.error(`回滚：${error.rollback.status ?? 'unknown'}`);
    if (error?.runDir) console.error(`诊断目录：${error.runDir}`);
  }
  process.exitCode = 1;
});
