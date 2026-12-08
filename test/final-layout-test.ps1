param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$v=New-PackerAssistantView 'D:\合成\含中文的备份文件夹\DSH-Backup-20261208-103000';$checks=New-Object 'System.Collections.Generic.List[string]'
try{
  $v.form.ShowInTaskbar=$false;$v.form.Opacity=0;$v.form.Show()
  Update-PackerAssistantState $v @{phase='waiting';files=0;writers=0;exitConfirmed=$false}
  [Windows.Forms.Application]::DoEvents()
  if($v.form.FormBorderStyle -ne 'FixedDialog' -or $v.form.MaximizeBox -or -not $v.form.MinimizeBox -or $v.form.SizeGripStyle -ne 'Hide'){throw 'WINDOW_NOT_FIXED'}
  $area=[Windows.Forms.Screen]::FromControl($v.form).WorkingArea
  if(-not $area.Contains($v.form.Bounds)){throw 'WINDOW_OUTSIDE_WORK_AREA'}
  if($v.prefs.Visible -or $v.logs.Visible -or $v.footer.Parent -ne $v.form){throw 'FOOTER_OR_DEFAULT_STATE_INVALID'}
  if($v.pageScroll.MaximumPosition -ne 0){throw 'DEFAULT_FLOW_REQUIRES_PAGE_SCROLL'}
  # The backup folder replaces the ZIP: the card shows a path, not a file name.
  if($v.destination.Text -notlike '*DSH-Backup-*'){throw 'FOLDER_PATH_NOT_SHOWN'}
  if($v.targetCaption.Text -ne '备份文件夹'){throw 'FOLDER_CAPTION_INVALID'}
  $checks.Add('fixed dialog fits the work area; default flow fits one page and shows the backup folder path')
  foreach($theme in 1,2){$v.theme.SelectedIndex=$theme;foreach($font in 10.5,22){$v.size.Value=$font;foreach($expanded in $false,$true){
    $v.logs.Visible=$expanded;$v.prefs.Visible=$expanded;&$v.Layout;[Windows.Forms.Application]::DoEvents()
    $v.pageScroll.ScrollTo($v.pageScroll.MaximumPosition)
    if($v.footer.Bottom -gt $v.form.ClientSize.Height -or $v.footer.Top -lt 0 -or $v.footer.Top -lt $v.viewport.Bottom){throw 'FOOTER_NOT_FIXED_VISIBLE'}
    if($v.hostPanel.DisplayRectangle.Width -gt $v.hostPanel.ClientSize.Width){throw 'HORIZONTAL_OVERFLOW'}
  }}}
  $checks.Add('both palettes, details/settings and large fonts retain a visible fixed footer with internal scroll fallback')
  $v.logs.Visible=$false;$v.prefs.Visible=$false;$v.size.Value=10.5;$v.form.Width=780
  Update-PackerAssistantState $v @{phase='success';files=21064;bytes=50960793;sessions=12;target='D:\合成\含中文的备份文件夹\DSH-Backup-20261208-103000';at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  [Windows.Forms.Application]::DoEvents()
  if(-not $v.resultCard.Visible -or $v.saveCard.Visible){throw 'SUCCESS_CARD_NOT_SWAPPED'}
  if($v.resultPath.Text -notlike '*DSH-Backup-*'){throw 'RESULT_FOLDER_PATH_MISSING'}
  if($v.resultTitle.Text -ne '环境备份已完成'){throw 'RESULT_TITLE_INVALID'}
  if($v.resultHash.Text -notmatch 'SHA-256'){throw 'INTEGRITY_LINE_MISSING'}
  foreach($b in @($v.open,$v.cancel)){if($b.Visible -and $b.Right -gt $b.Parent.ClientSize.Width){throw 'ACTION_CLIPPED_ON_SUCCESS'}}
  $checks.Add('success replaces the destination card with the folder result card and keeps actions inside the footer')
  @{status='PASS';checks=@($checks);real150DPITested=$false;syntheticOnly=$true}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $TestRoot 'final-layout-result.json') -Encoding UTF8
  Write-Output ('PASS final layout: '+$checks.Count)
}finally{$v.form.Close();$v.form.Dispose()}
