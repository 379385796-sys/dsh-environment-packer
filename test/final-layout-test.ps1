param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$v=New-PackerAssistantView 'D:/合成/含中文的备份文件夹/DSH-Backup-20261222-120000';$checks=New-Object 'System.Collections.Generic.List[string]'
function Pump([int]$ms){$w=[Diagnostics.Stopwatch]::StartNew();while($w.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}
try{
  $v.form.ShowInTaskbar=$false;$v.form.Show()
  Update-PackerAssistantState $v @{phase='waiting';files=0;writers=0;exitConfirmed=$false}
  Pump 60
  if($v.form.FormBorderStyle -ne 'FixedDialog' -or $v.form.MaximizeBox -or -not $v.form.MinimizeBox -or $v.form.SizeGripStyle -ne 'Hide'){throw 'WINDOW_NOT_FIXED'}
  $area=[Windows.Forms.Screen]::FromControl($v.form).WorkingArea
  if(-not $area.Contains($v.form.Bounds)){throw 'WINDOW_OUTSIDE_WORK_AREA'}
  if($v.logs.Visible -or $v.recovery.Visible -or $v.footer.Parent -ne $v.root){throw 'DEFAULT_STATE_INVALID'}
  if($v.pageScroll.MaximumPosition -ne 0){throw ('DEFAULT_FLOW_REQUIRES_PAGE_SCROLL '+$v.pageScroll.MaximumPosition)}
  if($v.destination.Text -notlike '*DSH-Backup-*'){throw 'FOLDER_PATH_NOT_SHOWN'}
  if($v.targetCaption.Text -ne '备份保存位置'){throw 'PATH_CAPTION_INVALID'}
  if($v.card.Left + $v.card.Width -gt $v.hostPanel.ClientSize.Width + 1){throw 'CARD_CLIPPED'}
  $checks.Add('fixed dialog fits the work area; default flow fits one page and shows the save path')

  foreach($dark in $false,$true){$v.Dark=$dark;$v.ThemeKey=$null;&$v.ApplyTheme
    foreach($width in 560,808,940){$v.form.Width=$width
      foreach($expanded in $false,$true){if($expanded){if(-not $v.logs.Visible){$v.detailToggle.PerformClick()}}else{if($v.logs.Visible){$v.detailToggle.PerformClick()}}
        &$v.Layout;[Windows.Forms.Application]::DoEvents()
        $v.pageScroll.ScrollTo($v.pageScroll.MaximumPosition)
        if($v.footer.Bottom -gt $v.card.Height + 1){throw 'FOOTER_OUTSIDE_CARD'}
        if($v.hostPanel.HorizontalScroll.Visible -or $v.card.Right -gt $v.hostPanel.ClientSize.Width){throw 'HORIZONTAL_OVERFLOW'}
        if($v.actions.Right -gt $v.footer.ClientSize.Width + 1){throw 'ACTIONS_CLIPPED'}
      }
    }
  }
  $v.logs.Visible=$false;$v.form.Width=808;$v.Dark=$false;$v.ThemeKey=$null;&$v.ApplyTheme
  $checks.Add('both palettes and details states keep the footer inside the card with scroll fallback')

  Update-PackerAssistantState $v @{phase='success';files=21064;bytes=50960793;sessions=12;target='D:/合成/含中文的备份文件夹/DSH-Backup-20261222-120000';at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  Pump 60
  if(-not $v.recovery.Visible){throw 'RECOVERY_NOT_VISIBLE'}
  if($v.stage.Title -ne '环境备份已完成'){throw 'RESULT_TITLE_INVALID'}
  if($v.stage.IntegrityText -notmatch 'SHA-256'){throw 'INTEGRITY_LINE_MISSING'}
  if($v.resultNote.Text -notmatch '文件完整性校验通过不代表目标环境恢复验证通过'){throw 'RESULT_NOTE_MISSING'}
  $v.pageScroll.ScrollTo($v.pageScroll.MaximumPosition);[Windows.Forms.Application]::DoEvents()
  if($v.footer.Bottom -gt $v.card.Height + 1 -or $v.actions.Right -gt $v.footer.ClientSize.Width + 1){throw 'SUCCESS_FOOTER_CLIPPED'}
  if(-not $v.open.Visible -or $v.cancel.Text -ne '关闭窗口'){throw 'SUCCESS_ACTIONS_INVALID'}
  $checks.Add('success shows metrics, recovery instructions and a reachable footer')

  $v.form.Close();$v.form.Dispose()
  @{status='PASS';checks=@($checks);real150DPITested=$false;syntheticOnly=$true}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $TestRoot 'final-layout-result.json') -Encoding UTF8
  Write-Output ('PASS final layout: '+$checks.Count)
  return
} catch { try{$v.form.Close();$v.form.Dispose()}catch{}; throw }
