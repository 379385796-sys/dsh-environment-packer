param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$view=New-PackerAssistantView 'D:/Synthetic/private/DSH-Backup-20261222-120000'
$checks=New-Object 'System.Collections.Generic.List[string]'
function Pump([int]$ms){$w=[Diagnostics.Stopwatch]::StartNew();while($w.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}
try {
  if($view.confirmExit.Enabled -or $view.open.Enabled -or $view.retry.Visible){throw 'Unsafe initial actions'}
  if($null -ne $view.form.AcceptButton -or $null -ne $view.form.CancelButton){throw 'Unsafe default shortcut'}
  $checks.Add('readiness gate retained; no default Enter/Escape confirmation')

  $view.form.Show();$view.form.PerformLayout();Pump 60
  Update-PackerAssistantState $view @{phase='waiting';files=0;writers=0;exitConfirmed=$false}
  if($view.stage.Title -ne '请先退出 DSH' -or $view.stage.Symbol -ne '↗'){throw 'WAITING_TITLE'}
  if($view.stage.Description -notmatch '保存未完成的工作，通过 DSH 菜单或系统托盘正常退出所有 DSH 实例'){throw 'WAITING_DESC'}
  if($view.steps.Active -ne 0 -or -not $view.confirmExit.Visible -or -not $view.cancel.Visible -or $view.open.Visible -or $view.retry.Visible){throw 'WAITING_ACTIONS'}
  if($view.cancel.Text -ne '取消任务' -or -not $view.recovery.Visible -eq $false){throw 'WAITING_BUTTON_TEXT'}
  if($view.recovery.Visible){throw 'RECOVERY_VISIBLE_BEFORE_SUCCESS'}
  if($view.confirmExit.Enabled){throw 'VIEW_ENABLED_CONFIRM'}
  $view.confirmExit.Enabled=$true
  Update-PackerAssistantState $view @{phase='waiting';files=0;writers=1;exitConfirmed=$true}
  if($view.stage.Title -ne '等待相关进程正常退出'){throw 'EXIT_CONFIRMED_TITLE'}
  $checks.Add('waiting page keeps the process-detection gate and explicit confirm button')

  Update-PackerAssistantState $view @{phase='scanning';files=12;writers=0}
  if($view.stage.Title -ne '正在检查环境' -or -not $view.stage.HasBar -or $view.steps.Active -ne 1){throw 'SCANNING_PAGE'}
  if($view.stage.SecondaryLine -notmatch '正在扫描'){throw 'SCANNING_NOTE'}
  Update-PackerAssistantState $view @{phase='writing';files=12640}
  if($view.stage.Title -ne '正在复制文件' -or $view.steps.Active -ne 2 -or -not $view.stage.HasCount){throw 'WRITING_PAGE'}
  if($view.stage.CountText -ne '12,640' -or $view.stage.CountUnit -notmatch '个文件已处理'){throw 'WRITING_COUNT'}
  if($view.stage.SecondaryLine -notmatch '不代表整体百分比'){throw 'WRITING_NOTE'}
  Update-PackerAssistantState $view @{phase='verifying';files=24926;verified=300;verifyTotal=24926}
  if($view.stage.Title -ne '正在验证备份' -or $view.steps.Active -ne 3){throw 'VERIFY_PAGE'}
  if($view.stage.CountText -ne '300' -or $view.stage.CountUnit -notmatch '24,926'){throw 'VERIFY_COUNT_NOT_REAL'}
  if($view.stage.AccessibleDescription -notmatch '百分比未知'){throw 'VERIFY_ACCESSIBLE_UNKNOWN'}
  $checks.Add('checking/copying/verifying use real stage counts and never a fabricated overall percent')

  $view.Dark=$false;$view.ThemeKey=$null;&$view.ApplyTheme
  Update-PackerAssistantState $view @{phase='success';files=21064;bytes=50960793;sessions=12;target='D:/Synthetic/private/DSH-Backup-20261222-120000';at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  if($view.stage.Title -ne '环境备份已完成' -or $view.stage.Symbol -ne '✓' -or -not $view.stage.Success){throw 'SUCCESS_STAGE'}
  if($view.stage.Description -ne '备份文件夹已生成，完整性校验通过。'){throw 'SUCCESS_DESC'}
  if($view.stage.MetricValue1 -notmatch 'MB' -or $view.stage.MetricValue2 -ne '21,064' -or $view.stage.MetricValue3 -ne '12'){throw 'SUCCESS_METRICS'}
  if($view.stage.IntegrityText -notmatch 'SHA-256'){throw 'SUCCESS_INTEGRITY'}
  if(-not $view.recovery.Visible -or $view.recoveryTitle.Text -ne '备份完成后如何使用'){throw 'RECOVERY_PANEL'}
  if($view.steps.Active -ne 4 -or $view.steps.PulseActive){throw 'SUCCESS_STEPS'}
  if(-not $view.open.Visible -or $view.confirmExit.Visible -or $view.retry.Visible -or $view.cancel.Text -ne '关闭窗口'){throw 'SUCCESS_ACTIONS'}
  if($view.stage.AccessibleName -notmatch '21,064' -and $view.stage.AccessibleName -notmatch '环境备份已完成'){throw 'SUCCESS_ACCESSIBLE'}
  $checks.Add('success page shows verified metrics, recovery guide and completion actions')

  # A success status without a verified flag can never paint the success page.
  Update-PackerAssistantState $view @{phase='success';files=21064;bytes=50960793;sessions=12;verified=$false;cleanup=$true}
  if($view.stage.Title -ne '结果未确认' -or $view.recovery.Visible -or -not $view.retry.Visible){throw 'UNVERIFIED_SUCCESS_SHOWN'}
  $checks.Add('success requires a real verified flag')

  foreach($phase in 'waiting','scanning','writing','verifying'){
    $view.steps.Active=-99
    Update-PackerAssistantState $view @{phase=$phase;files=5;failurePhase=$phase;error='SYNTHETIC'}
    $expected=@{waiting=0;scanning=1;writing=2;verifying=3}[$phase]
    if($view.steps.Active -ne $expected){throw "STAGE_MAP_$phase"}
  }
  Update-PackerAssistantState $view @{phase='failed';files=0;error='SOURCE_NOT_QUIESCENT';failurePhase='writing';target='D:/Synthetic/out';at=1793853731000;folderPresent=$false}
  if($view.stage.Title -ne '备份未完成' -or $view.stage.Description -notmatch '读锁'){throw 'FAILURE_REASON'}
  if($view.steps.Active -ne -1 -or -not $view.retry.Visible -or $view.cancel.Text -ne '关闭窗口' -or $view.recovery.Visible){throw 'FAILURE_ACTIONS'}
  if(-not $view.stage.ErrorStyle){throw 'FAILURE_STYLE'}
  Update-PackerAssistantState $view @{phase='failed';files=0;error='TARGET_VOLUME_FULL';failurePhase='writing';target='D:/Synthetic/out';folderPresent=$false}
  if($view.stage.Description -notmatch '磁盘空间不足'){throw 'DISK_FULL_REASON'}
  Update-PackerAssistantState $view @{phase='failed';files=0;error='DSH_EXIT_TIMEOUT';target='D:/Synthetic/out';folderPresent=$false}
  if($view.stage.Title -ne '等待退出超时' -or $view.stage.Description -notmatch '尚未确认所有 DSH 实例完全退出'){throw 'TIMEOUT_PAGE'}
  if($view.stage.Symbol -ne '!' -or -not $view.retry.Visible){throw 'TIMEOUT_STYLE'}
  Update-PackerAssistantState $view @{phase='cancelled';files=0;error='BACKUP_ABORTED';target='D:/Synthetic/out';at=1793853731000;folderPresent=$false}
  if($view.stage.Title -ne '任务已取消' -or $view.stage.Symbol -ne 'Ⅱ' -or $view.stage.Description -notmatch '任务已收到取消请求'){throw 'CANCEL_PAGE'}
  if($view.stage.Description -match '校验通过' -or $view.recovery.Visible){throw 'CANCEL_LOOKS_LIKE_SUCCESS'}
  Update-PackerAssistantState $view @{phase='unknown';files=0;error='ASSISTANT_COORDINATOR_EXITED';target='D:/Synthetic/out';folderPresent=$true}
  if($view.stage.Title -ne '结果未确认' -or $view.stage.Description -match '成功备份文件夹' -and $view.stage.Description -notmatch '不能当作成功备份'){throw 'UNKNOWN_PAGE'}
  if($view.recovery.Visible){throw 'UNKNOWN_RECOVERY'}
  $checks.Add('failure/cancel/timeout/unknown are distinct, explicit and never reuse success')

  $view.steps.Active=2;Update-PackerAssistantState $view @{phase='writing';files=77}
  $view.CancelPending=$true
  Update-PackerAssistantState $view @{phase='writing';files=77}
  if($view.stage.Title -ne '正在取消任务' -or $view.stage.Description -notmatch '等待安全清理'){throw 'CANCEL_PENDING'}
  $view.CancelPending=$false
  Update-PackerAssistantState $view @{phase='writing';files=78}
  if($view.stage.Title -ne '正在复制文件'){throw 'CANCEL_PENDING_STUCK'}
  $checks.Add('pending cancellation is a real transient state and clears when writing resumes')

  foreach($control in @($view.confirmExit,$view.cancel,$view.open,$view.retry,$view.label,$view.stage,$view.promptText)){
    if([string]::IsNullOrWhiteSpace($control.AccessibilityObject.Name) -and [string]::IsNullOrWhiteSpace($control.AccessibleName)){throw 'MISSING_ACCESSIBLE_NAME'}
  }
  $checks.Add('all actionable and informational controls expose accessible names')

  @{status='PASS';checks=@($checks);actualScreenReaderSpeech=$false;nativeControls=$true} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $TestRoot 'cold-view-results.json') -Encoding UTF8
  Write-Output "PASS cold-view: $($checks.Count) focused checks"
} finally {$view.form.Close();$view.form.Dispose()}
