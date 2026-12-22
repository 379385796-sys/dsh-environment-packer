param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$target='D:/合成/含中文的备份文件夹/DSH-Backup-20261222-120000'
$v=New-PackerAssistantView $target
$checks=New-Object 'System.Collections.Generic.List[string]'
function Lum([Drawing.Color]$c){$parts=@($c.R,$c.G,$c.B)|ForEach-Object {$x=$_/255.0;if($x -le .03928){$x/12.92}else{[Math]::Pow((($x+.055)/1.055),2.4)}};0.2126*$parts[0]+0.7152*$parts[1]+0.0722*$parts[2]}
function Ratio([Drawing.Color]$a,[Drawing.Color]$b){$l1=Lum $a;$l2=Lum $b;([Math]::Max($l1,$l2)+.05)/([Math]::Min($l1,$l2)+.05)}
function Assert-Contrast([Drawing.Color]$a,[Drawing.Color]$b,[double]$min,[string]$name){$r=Ratio $a $b;if($r -lt $min){throw ("CONTRAST_"+$name+'='+$r.ToString('0.00'))};$r}
function Pump([int]$ms){$w=[Diagnostics.Stopwatch]::StartNew();while($w.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}
try{
  $v.form.ShowInTaskbar=$false;$v.form.Show();Pump 40
  $v.Dark=$false;$v.ThemeKey=$null;&$v.ApplyTheme;[Windows.Forms.Application]::DoEvents()
  $lightText=Assert-Contrast $v.stage.TextColor $v.card.BackColor 7 'LIGHT_TEXT'
  $lightMuted=Assert-Contrast $v.stage.MutedColor $v.card.BackColor 4.5 'LIGHT_MUTED'
  $lightPrimary=Assert-Contrast ([Drawing.Color]::White) $v.Palette.Brand 4.5 'LIGHT_PRIMARY'
  $lightGood=Assert-Contrast $v.stage.GoodColor $v.card.BackColor 4.5 'LIGHT_GOOD'
  $lightBad=Assert-Contrast $v.stage.BadColor $v.card.BackColor 4.5 'LIGHT_BAD'
  if(@($v.stage.TextColor.R,$v.stage.TextColor.G,$v.stage.TextColor.B) -join ',' -ne '32,35,43'){throw 'LIGHT_TEXT_HEX'}
  $checks.Add(('light palette matches the confirmed design and contrast: text {0:0.00}, muted {1:0.00}, primary {2:0.00}, good {3:0.00}, bad {4:0.00}' -f $lightText,$lightMuted,$lightPrimary,$lightGood,$lightBad))

  $v.Dark=$true;$v.ThemeKey=$null;&$v.ApplyTheme;[Windows.Forms.Application]::DoEvents()
  $darkText=Assert-Contrast $v.stage.TextColor $v.card.BackColor 7 'DARK_TEXT'
  $darkMuted=Assert-Contrast $v.stage.MutedColor $v.card.BackColor 4.5 'DARK_MUTED'
  $darkGood=Assert-Contrast $v.stage.GoodColor $v.card.BackColor 4.5 'DARK_GOOD'
  $darkBad=Assert-Contrast $v.stage.BadColor $v.card.BackColor 4.5 'DARK_BAD'
  if(@($v.card.BackColor.R,$v.card.BackColor.G,$v.card.BackColor.B) -join ',' -ne '35,38,47'){throw 'DARK_SURFACE_HEX'}
  $checks.Add(('dark palette matches the confirmed design and contrast: text {0:0.00}, muted {1:0.00}, good {2:0.00}, bad {3:0.00}' -f $darkText,$darkMuted,$darkGood,$darkBad))
  $v.Dark=$false;$v.ThemeKey=$null;&$v.ApplyTheme

  Update-PackerAssistantState $v @{phase='success';files=21064;bytes=50960793;sessions=12;target=$target;at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  if($v.stage.Title -ne '环境备份已完成' -or -not $v.recovery.Visible){throw 'SUCCESS_PAGE_INVALID'}
  if($v.stage.Description -ne '备份文件夹已生成，完整性校验通过。'){throw 'SUCCESS_DESC_INVALID'}
  if($v.stage.MetricValue2 -ne '21,064' -or $v.stage.MetricValue3 -ne '12'){throw 'SUCCESS_METRICS_INVALID'}
  if($v.promptText.Text -notmatch '先检查备份结构、完整性、版本差异及本机环境'){throw 'RECOVERY_PROMPT_MISSING'}
  if($v.resultNote.Text -notmatch 'API Key 需要在目标环境重新配置'){throw 'RECOVERY_NOTE_MISSING'}
  $checks.Add('success page states verified counts, real folder handoff and the confirmed recovery prompt')

  foreach($terminalPhase in @('success','failed','cancelled','unknown')){
    Update-PackerAssistantState $v @{phase=$terminalPhase;files=0;error='ASSISTANT_COORDINATOR_EXITED';target=$target;at=1793853731000;folderPresent=$false;verified=($terminalPhase -eq 'success')}
    Set-PackerRecordDurability $v $false
    if(-not $v.durability.Visible -or $v.durability.Text -notmatch '结果记录未持久保存'){throw ('DURABLE_FAILURE_NOT_SHOWN_'+$terminalPhase)}
    if($terminalPhase -eq 'success' -and $v.resultNote.Text -notmatch '结果记录未持久保存'){throw 'SUCCESS_DURABILITY_NOTE_MISSING'}
    Set-PackerRecordDurability $v $true
    if($v.durability.Visible -or $v.resultNote.Text -match '结果记录未持久保存'){throw ('DURABLE_TRUE_NOT_CLEARED_'+$terminalPhase)}
  }
  $checks.Add('record persistence failure is visible for all terminal outcomes and clears when durable')

  $cases=@(
    @{e='SOURCE_NOT_QUIESCENT';m='读锁'},@{e='TARGET_VOLUME_FULL';m='磁盘空间不足'},@{e='TARGET_VOLUME_NOT_WRITABLE';m='目标目录无法写入'},
    @{e='TARGET_EXISTS';m='目标文件夹已存在'},@{e='HASH_MISMATCH';m='完整性校验失败'},@{e='SOURCE_CHANGED';m='源文件发生变化'}
  )
  foreach($c in $cases){
    Update-PackerAssistantState $v @{phase='failed';files=0;error=$c.e;failurePhase='writing';target=$target;at=1793853731000;folderPresent=$false}
    if($v.stage.Title -ne '备份未完成' -or $v.stage.Description -notmatch $c.m){throw ('FAILURE_REASON_'+$c.e)}
    if(-not $v.stage.ErrorStyle -or $v.recovery.Visible -or $v.stage.HasMetrics -or -not $v.retry.Visible){throw ('FAILURE_STATE_'+$c.e)}
    if($v.cancel.Text -ne '关闭窗口'){throw ('FAILURE_CLOSE_LABEL_'+$c.e)}
  }
  $checks.Add('failure reasons map to distinct truthful copy with close/retry actions and no success styling')

  Update-PackerAssistantState $v @{phase='cancelled';files=0;error='BACKUP_ABORTED';target=$target;at=1793853731000;folderPresent=$false}
  if($v.stage.Title -ne '任务已取消' -or $v.stage.Symbol -ne 'Ⅱ' -or $v.recovery.Visible){throw 'CANCEL_PAGE_INVALID'}
  if($v.stage.Description -match '校验通过' -or $v.stage.Success){throw 'CANCEL_SHOWN_AS_SUCCESS'}
  $checks.Add('cancelled page is explicit, honest and never reuses success wording')

  Update-PackerAssistantState $v @{phase='failed';files=0;error='DSH_EXIT_TIMEOUT';target=$target;at=1793853731000;folderPresent=$false}
  if($v.stage.Title -ne '等待退出超时' -or $v.stage.Description -notmatch '因此没有开始正式备份' -or $v.recovery.Visible -or $v.steps.Active -ne -1){throw 'TIMEOUT_PAGE_INVALID'}
  $checks.Add('waiting timeout states clearly that no formal backup started and keeps neutral steps')

  Update-PackerAssistantState $v @{phase='unknown';files=0;error='ASSISTANT_COORDINATOR_EXITED';target=$target;at=1793853731000;folderPresent=$true}
  if($v.stage.Title -ne '结果未确认' -or $v.stage.Description -notmatch '不能当作成功备份' -or $v.recovery.Visible){throw 'UNKNOWN_PAGE_INVALID'}
  $checks.Add('unknown/corrupt terminal state stays unconfirmed and points to preserved diagnostics')

  $v.form.Width=560;&$v.Layout;[Windows.Forms.Application]::DoEvents()
  if($v.hostPanel.HorizontalScroll.Visible -or $v.card.Right -gt $v.hostPanel.ClientSize.Width){throw 'HORIZONTAL_OVERFLOW_560'}
  foreach($b in @($v.cancel,$v.confirmExit,$v.open,$v.retry)){if($b.Visible -and $b.Right -gt $b.Parent.ClientSize.Width){throw 'ACTION_CLIPPED_560'}}
  $checks.Add('narrow window retains no horizontal overflow or clipped actions (real 150% DPI not exercised)')

  $v.Dark=$true;$v.ThemeKey=$null;&$v.ApplyTheme
  Update-PackerAssistantState $v @{phase='success';files=21064;bytes=50960793;sessions=12;target=$target;at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  Pump 300
  $bmp=New-Object Drawing.Bitmap($v.stage.Width,$v.stage.Height)
  try{$v.stage.DrawToBitmap($bmp,(New-Object Drawing.Rectangle(0,0,$bmp.Width,$bmp.Height)));$lightInk=0;for($x=0;$x -lt $bmp.Width;$x+=3){for($y=0;$y -lt $bmp.Height;$y+=3){$p=$bmp.GetPixel($x,$y);if(($p.R+$p.G+$p.B)/3 -gt 90){$lightInk++}}};if($lightInk -lt 20){throw 'DARK_STAGE_TEXT_MISSING'}}finally{$bmp.Dispose()}
  $checks.Add('dark success stage paints readable light content on the dark surface')

  @{status='PASS';checks=@($checks);real150DPITested=$false;syntheticOnly=$true}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $TestRoot 'result-state-result.json') -Encoding UTF8
  Write-Output ('PASS result states: '+$checks.Count)
}finally{$v.form.Close();$v.form.Dispose()}
