param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$target='D:\合成\含中文的备份文件夹\DSH-Backup-20261208-103000'
$v=New-PackerAssistantView $target
$checks=New-Object 'System.Collections.Generic.List[string]'
function Lum([Drawing.Color]$c){$parts=@($c.R,$c.G,$c.B)|ForEach-Object {$x=$_/255.0;if($x -le .03928){$x/12.92}else{[Math]::Pow((($x+.055)/1.055),2.4)}};0.2126*$parts[0]+0.7152*$parts[1]+0.0722*$parts[2]}
function Ratio([Drawing.Color]$a,[Drawing.Color]$b){$l1=Lum $a;$l2=Lum $b;([Math]::Max($l1,$l2)+.05)/([Math]::Min($l1,$l2)+.05)}
function Assert-Contrast([Drawing.Color]$a,[Drawing.Color]$b,[double]$min,[string]$name){$r=Ratio $a $b;if($r -lt $min){throw ("CONTRAST_$name="+$r.ToString('0.00'))};$r}
try{
  $v.form.ShowInTaskbar=$false;$v.form.Opacity=0;$v.form.Show();$v.theme.SelectedIndex=1;&$v.ApplyTheme;[Windows.Forms.Application]::DoEvents()
  $lightPrimary=Assert-Contrast $v.confirmExit.Accent $v.confirmExit.OnAccent 4.5 'LIGHT_PRIMARY'
  $lightText=Assert-Contrast $v.title.ForeColor $v.summary.BackColor 4.5 'LIGHT_TEXT'
  $lightMuted=Assert-Contrast $v.subtitle.ForeColor $v.summary.BackColor 4.5 'LIGHT_MUTED'
  $lightDisabled=Assert-Contrast $v.confirmExit.DisabledText $v.confirmExit.DisabledFill 3.0 'LIGHT_DISABLED'
  if(($v.confirmExit.Accent.R + $v.confirmExit.Accent.G + $v.confirmExit.Accent.B) -lt 220){throw 'LIGHT_PRIMARY_STILL_DARK'}
  $checks.Add(('light palette: primary contrast {0:0.00}, text {1:0.00}, muted {2:0.00}, disabled {3:0.00}; primary is not a dark block' -f $lightPrimary,$lightText,$lightMuted,$lightDisabled))

  $v.theme.SelectedIndex=2;&$v.ApplyTheme;[Windows.Forms.Application]::DoEvents()
  $darkPrimary=Assert-Contrast $v.confirmExit.Accent $v.confirmExit.OnAccent 4.5 'DARK_PRIMARY'
  $darkText=Assert-Contrast $v.title.ForeColor $v.summary.BackColor 4.5 'DARK_TEXT'
  $darkMuted=Assert-Contrast $v.subtitle.ForeColor $v.summary.BackColor 4.5 'DARK_MUTED'
  $darkHeader=Assert-Contrast $v.toggle.ForeColor $v.header.BackColor 4.5 'DARK_HEADER_BUTTON'
  $darkCopy=Assert-Contrast $v.copyPath.ForeColor $v.saveCard.BackColor 4.5 'DARK_COPY_BUTTON'
  $darkCancel=Assert-Contrast $v.cancel.ForeColor $v.cancel.BackColor 4.5 'DARK_CANCEL'
  $darkChoice=Assert-Contrast $v.theme.ForeColor $v.theme.BackColor 4.5 'DARK_CHOICE'
  $darkDisabled=Assert-Contrast $v.confirmExit.DisabledText $v.confirmExit.DisabledFill 3.0 'DARK_DISABLED'
  $v.logs.Visible=$true;&$v.Layout;[Windows.Forms.Application]::DoEvents()
  $darkLog=Assert-Contrast $v.label.ForeColor $v.label.BackColor 4.5 'DARK_LOG_TEXT'
  $v.logs.Visible=$false;&$v.Layout
  $checks.Add(('dark palette: primary {0:0.00}, text {1:0.00}, muted {2:0.00}' -f $darkPrimary,$darkText,$darkMuted))
  $checks.Add(('dark controls: header {0:0.00}, copy {1:0.00}, cancel {2:0.00}, choice {3:0.00}, disabled {4:0.00}, log {5:0.00}' -f $darkHeader,$darkCopy,$darkCancel,$darkChoice,$darkDisabled,$darkLog))
  $v.theme.SelectedIndex=1;&$v.ApplyTheme

  # Success: frozen chapter-5 copy, folder path, per-file integrity, no ZIP claim.
  Update-PackerAssistantState $v @{phase='success';files=21064;bytes=50960793;sessions=12;target=$target;at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  if($v.title.Text -ne '环境备份已完成' -or -not $v.resultCard.Visible -or $v.saveCard.Visible){throw 'SUCCESS_PAGE_INVALID'}
  if($v.subtitle.Text -ne '备份文件夹已生成，完整性校验通过。'){throw 'SUCCESS_SUBTITLE_INVALID'}
  if($v.resultTitle.Text -ne '环境备份已完成' -or $v.resultCaption.Text -ne '完整性校验通过'){throw 'SUCCESS_TITLE_OR_PILL_INVALID'}
  if($v.resultPath.Text -ne $target){throw 'SUCCESS_PATH_MISSING'}
  if($v.resultHash.Text -notmatch 'SHA-256'){throw 'SUCCESS_INTEGRITY_LINE_MISSING'}
  if($v.resultIntegrity.Visible){throw 'SUCCESS_INTEGRITY_DUPLICATED'}
  if($v.resultTime.Text -notmatch '完成时间'){throw 'SUCCESS_TIME_MISSING'}
  if($v.resultSummary.Text -notmatch '12 个会话'){throw 'SUCCESS_SESSION_COUNT_MISSING'}
  if($v.resultNote.Text -notmatch '在目标 DSH 中提供此备份文件夹的实际路径'){throw 'SUCCESS_HANDOFF_NOTE_MISSING'}
  if($v.resultNote.Text -match '归档'){throw 'OBSOLETE_ARCHIVE_WORDING'}
  if($v.compatWarning.Visible){throw 'OBSOLETE_COMPAT_WARNING_VISIBLE'}
  if(-not $v.copyHash.Visible -and $v.resultHashPanel.Visible){$checks.Add('integrity row is text-only; the old hash copy action stays hidden')}
  $lightPill=Assert-Contrast $v.resultCaption.ForeColor $v.statusPill.BackColor 4.5 'LIGHT_PILL'
  $checks.Add(('success page: integrity pill contrast {0:0.00}, folder path and session count shown, recipient handoff stated' -f $lightPill))

  # Terminal records must report record durability and folder state truthfully.
  foreach($terminalPhase in @('success','failed','cancelled','unknown')){
    Update-PackerAssistantState $v @{phase=$terminalPhase;files=0;error='ASSISTANT_COORDINATOR_EXITED';target=$target;at=1793853731000;folderPresent=$false}
    Set-PackerRecordDurability $v $false
    if(-not $v.hint.Visible -or $v.hint.Text -match '结果已保留' -or $v.resultNote.Text -notmatch '结果记录未持久保存'){throw ('DURABLE_FAILURE_NOT_SHOWN_'+$terminalPhase)}
    if($terminalPhase -eq 'success'){if($v.resultHash.Text -notmatch 'SHA-256'){throw 'SUCCESS_INTEGRITY_LOST'}}
    elseif($v.resultIntegrity.Text -notmatch '备份文件夹'){throw ('FOLDER_STATE_NOT_SEPARATE_'+$terminalPhase)}
  }
  $before=$v.resultNote.Text;Set-PackerRecordDurability $v $true;if($v.resultNote.Text -ne $before){throw 'DURABLE_TRUE_CHANGED_RESULT'}
  $checks.Add('ui-result write failure is reported for all four terminal outcomes; folder integrity stays a separate fact')

  # Failure keeps the explicit failed stage and never implies a usable backup.
  Update-PackerAssistantState $v @{phase='failed';files=0;error='SOURCE_NOT_QUIESCENT';failurePhase='writing';target=$target;at=1793853731000;folderPresent=$false}
  if($v.title.Text -ne '备份失败' -or $v.resultTitle.Text -ne '备份失败' -or $v.resultIntegrity.Text -notmatch '未生成' -or $v.resultNote.Text -notmatch '重新备份'){throw 'FAILURE_PAGE_INVALID'}
  if($v.resultCaption.Text -ne '未确认成功备份' -or $v.steps.Active -ne 2 -or -not $v.steps.FailureKnown){throw 'FAILURE_STATE_INVALID'}
  if($v.instructions.Text -notmatch '读锁'){throw 'FAILURE_REASON_NOT_EXPLAINED'}
  $checks.Add('failure page states the real reason (source lock), the failed copy stage and the retry requirement')

  Update-PackerAssistantState $v @{phase='failed';files=0;error='TARGET_VOLUME_FULL';failurePhase='writing';target=$target}
  if($v.instructions.Text -notmatch '磁盘空间不足'){throw 'DISK_FULL_REASON_MISSING'}
  $checks.Add('disk exhaustion is reported as a disk-full failure with no archive-size wording')

  Update-PackerAssistantState $v @{phase='cancelled';files=0;error='BACKUP_ABORTED';target=$target;at=1793853731000;folderPresent=$false}
  if($v.title.Text -ne '任务已取消' -or $v.resultCaption.Text -ne '已取消' -or $v.resultIntegrity.Text -notmatch '未生成'){throw 'CANCEL_PAGE_INVALID'}
  if($v.resultCaption.Text -match '成功' -or $v.resultIntegrity.Text -match '通过'){throw 'CANCEL_SHOWN_AS_SUCCESS'}
  $checks.Add('cancelled page is explicitly cancelled and never reuses success styling or wording')

  Update-PackerAssistantState $v @{phase='unknown';files=0;error='ASSISTANT_COORDINATOR_EXITED';target=$target;at=1793853731000;folderPresent=$true}
  if($v.title.Text -ne '结果未确认' -or $v.resultCaption.Text -ne '结果未确认' -or $v.resultIntegrity.Text -notmatch '未确认'){throw 'UNKNOWN_PAGE_INVALID'}
  if($v.resultNote.Text -notmatch '备份记录'){throw 'UNKNOWN_RECORD_PATH_MISSING'}
  $checks.Add('interrupted/unknown page stays unconfirmed and points to the persistent records page')

  $v.form.Width=560;$v.size.Value=15.75;&$v.Layout;[Windows.Forms.Application]::DoEvents()
  if($v.hostPanel.DisplayRectangle.Width -gt $v.hostPanel.ClientSize.Width){throw 'HORIZONTAL_OVERFLOW_150'}
  foreach($b in @($v.cancel,$v.confirmExit,$v.open)){if($b.Visible -and $b.Right -gt $b.Parent.ClientSize.Width){throw 'ACTION_CLIPPED_150'}}
  $checks.Add('simulated 150% font/width retains no horizontal overflow or clipped actions (real 150% DPI not exercised)')

  $v.size.Value=10.5;$v.form.Width=780;$v.theme.SelectedIndex=2;&$v.ApplyTheme;[Windows.Forms.Application]::DoEvents()
  Update-PackerAssistantState $v @{phase='success';files=21064;bytes=50960793;sessions=12;target=$target;at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  $darkPill=Assert-Contrast $v.resultCaption.ForeColor $v.statusPill.BackColor 4.5 'DARK_PILL'
  $darkHash=Assert-Contrast $v.resultHash.ForeColor $v.resultHashBox.BackColor 4.5 'DARK_INTEGRITY'
  $checks.Add(('dark success: integrity pill {0:0.00}, integrity row {1:0.00}' -f $darkPill,$darkHash))
  $bmp=New-Object Drawing.Bitmap($v.summary.Width,$v.summary.Height)
  try{$v.summary.DrawToBitmap($bmp,(New-Object Drawing.Rectangle(0,0,$bmp.Width,$bmp.Height)));$darkInk=0;for($x=0;$x -lt $bmp.Width;$x+=3){for($y=0;$y -lt $bmp.Height;$y+=3){$p=$bmp.GetPixel($x,$y);if(($p.R+$p.G+$p.B)/3 -gt 90){$darkInk++}}};if($darkInk -lt 20){throw 'DARK_CARD_TEXT_MISSING'}}finally{$bmp.Dispose()}
  $checks.Add('dark status card paints readable light text on the layer surface')

  @{status='PASS';checks=@($checks);real150DPITested=$false;syntheticOnly=$true}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $TestRoot 'result-state-result.json') -Encoding UTF8
  Write-Output ('PASS result states: '+$checks.Count)
}finally{$v.form.Close();$v.form.Dispose()}
