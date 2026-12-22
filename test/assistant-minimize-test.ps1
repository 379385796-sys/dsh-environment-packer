param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @"
using System;using System.Runtime.InteropServices;
public static class WinCycle {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
"@
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$target='D:/Synthetic/DSH-Backup-20261222-120000'
$v=New-PackerAssistantView $target
$checks=New-Object 'System.Collections.Generic.List[string]'
function Pump([int]$ms){$w=[Diagnostics.Stopwatch]::StartNew();while($w.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}
function Capture([Drawing.Rectangle]$bounds){
  $bmp=New-Object Drawing.Bitmap($bounds.Width,$bounds.Height)
  $g=[Drawing.Graphics]::FromImage($bmp)
  try{$g.CopyFromScreen($bounds.Left,$bounds.Top,0,0,$bounds.Size)}finally{$g.Dispose()}
  return $bmp
}
function Signature([Drawing.Bitmap]$bmp){
  $cells=New-Object 'System.Collections.Generic.List[int]'
  for($y=4;$y -lt $bmp.Height;$y+=16){for($x=4;$x -lt $bmp.Width;$x+=16){$p=$bmp.GetPixel($x,$y);$cells.Add(($p.R -shl 16) -bor ($p.G -shl 8) -bor $p.B)}}
  return $cells
}
function DiffRatio($a,$b){
  if($a.Count -ne $b.Count -or $a.Count -eq 0){return 1.0}
  $diff=0;for($i=0;$i -lt $a.Count;$i++){if($a[$i] -ne $b[$i]){$diff++}}
  return [double]$diff/$a.Count
}
function NearBlackRatio([Drawing.Bitmap]$bmp){
  $dark=0;$total=0
  for($y=2;$y -lt $bmp.Height;$y+=8){for($x=2;$x -lt $bmp.Width;$x+=8){$p=$bmp.GetPixel($x,$y);$total++;if($p.R -lt 18 -and $p.G -lt 18 -and $p.B -lt 18){$dark++}}}
  return [double]$dark/[Math]::Max(1,$total)
}
function DistinctRgb([Drawing.Bitmap]$bmp){
  $set=New-Object 'System.Collections.Generic.HashSet[int]'
  for($y=2;$y -lt $bmp.Height;$y+=12){for($x=2;$x -lt $bmp.Width;$x+=12){$p=$bmp.GetPixel($x,$y);[void]$set.Add((($p.R -shr 4) -shl 8) -bor (($p.G -shr 4) -shl 4) -bor ($p.B -shr 4))}}
  return $set.Count
}
$failures=New-Object 'System.Collections.Generic.List[string]'
$handler=[System.Threading.ThreadExceptionEventHandler]{param($s,$e) $failures.Add($e.Exception.Message)}
try{
  $v.form.ShowInTaskbar=$true;$v.form.Show();[Windows.Forms.Application]::DoEvents()
  [Windows.Forms.Application]::add_ThreadException($handler)
  $h=$v.form.Handle
  $stageField=[Reflection.BindingFlags]'Instance,NonPublic'
  foreach($themeName in 'light','dark'){
    $v.Dark=($themeName -eq 'dark');$v.ThemeKey=$null;&$v.ApplyTheme
    Update-PackerAssistantState $v @{phase='writing';files=1285}
    Pump 350
    $expectedUrl=$v.form.Bounds
    $baselineBmp=Capture $expectedUrl
    $baseSig=Signature $baselineBmp
    $baseDistinct=DistinctRgb $baselineBmp
    $baseBlack=NearBlackRatio $baselineBmp
    $baselineBmp.Dispose()
    if($baseDistinct -lt 8){throw ("BASELINE_FLAT_"+$themeName)}
    if($themeName -eq 'light' -and $baseBlack -gt 0.05){throw 'LIGHT_BASELINE_BLACK'}
    for($i=1;$i -le 10;$i++){
      [void][WinCycle]::ShowWindow($h,6)
      Pump 220
      $marquee=$v.stage.GetType().GetField('marquee',$stageField).GetValue($v.stage)
      $pulse=$v.steps.GetType().GetField('pulse',$stageField).GetValue($v.steps)
      if($marquee.Enabled){throw ("MARQUEE_RUNNING_MINIMIZED_"+$themeName+'_'+$i)}
      if($pulse.Enabled){throw ("PULSE_RUNNING_MINIMIZED_"+$themeName+'_'+$i)}
      if($v.form.ClientSize.Width -ne 0 -and $v.form.WindowState -ne 'Minimized'){throw 'MINIMIZE_STATE_LOST'}
      [void][WinCycle]::ShowWindow($h,9)
      [void][WinCycle]::SetForegroundWindow($h)
      Pump 420
      if($v.form.WindowState -ne 'Normal' -or $v.form.Bounds.Size -ne $expectedUrl.Size){throw ("RESTORE_BOUNDS_"+$themeName+'_'+$i+' '+$v.form.Bounds.Size)}
      if($v.stage.Title -ne '正在复制文件' -or $v.Phase -ne 'writing'){throw ("STATE_RESET_"+$themeName+'_'+$i)}
      if(-not $marquee.Enabled){throw ("MARQUEE_NOT_RESUMED_"+$themeName+'_'+$i)}
      if(-not $pulse.Enabled){throw ("PULSE_NOT_RESUMED_"+$themeName+'_'+$i)}
      if(-not $v.stage.Visible -or -not $v.steps.Visible -or -not $v.footer.Visible -or -not $v.card.Visible){throw ("CONTROL_MISSING_"+$themeName+'_'+$i)}
      $bmp=Capture $expectedUrl
      try{
        $sig=Signature $bmp
        $ratio=DiffRatio $baseSig $sig
        if($ratio -gt 0.08){throw ("RESTORE_PAINT_DIFF_"+$themeName+'_'+$i+' '+$ratio.ToString('0.000'))}
        $distinct=DistinctRgb $bmp
        if($distinct -lt 6){throw ("RESTORE_FLAT_"+$themeName+'_'+$i+' '+$distinct)}
        if($themeName -eq 'light' -and (NearBlackRatio $bmp) -gt 0.05){throw ("BLACK_SCREEN_"+$themeName+'_'+$i)}
      }finally{$bmp.Dispose()}
    }
    $checks.Add($themeName+': 10 minimize/restore cycles preserve size, stage state, layout, live timers and painted content')
    $checks.Add($themeName+': animation timers stop while minimized and resume on restore')
  }
  # State changes while minimized must not resize the hidden window; they apply on restore.
  $v.Dark=$false;$v.ThemeKey=$null;&$v.ApplyTheme
  Update-PackerAssistantState $v @{phase='waiting';files=0;writers=0;exitConfirmed=$false}
  Pump 300
  $before=$v.form.Size
  [void][WinCycle]::ShowWindow($h,6);Pump 250
  Update-PackerAssistantState $v @{phase='success';files=24941;bytes=720000000;sessions=28;target=$target;at=1793853731000;verified=$true;cleanup=$true;folderPresent=$true}
  Pump 250
  if($v.form.WindowState -ne 'Minimized'){throw 'MINIMIZED_WINDOW_WAS_RESTORED_BY_LAYOUT'}
  if($v.form.ClientSize.Width -ne 0){throw ('MINIMIZED_CLIENT_RESIZED '+$v.form.ClientSize)}
  if(-not $v.PendingLayout){throw 'DEFERRED_LAYOUT_NOT_RECORDED'}
  [void][WinCycle]::ShowWindow($h,9);[void][WinCycle]::SetForegroundWindow($h);Pump 600
  if($v.form.WindowState -ne 'Normal' -or $v.stage.Title -ne '环境备份已完成' -or -not $v.recovery.Visible){throw 'DEFERRED_STATE_NOT_APPLIED'}
  if($v.footer.Bottom -gt $v.card.Height+1 -or $v.actions.Right -gt $v.footer.ClientSize.Width+1){throw 'DEFERRED_LAYOUT_CLIPPED'}
  $checks.Add('a state change while minimized keeps the window minimized and zero-sized, then lays out correctly after restore')
  $checks.Add('success state with recovery panel is reachable after restore without clipping')

  # Theme switch while minimized must not show a stuck overlay after restore.
  [void][WinCycle]::ShowWindow($h,6);Pump 200
  $v.Dark=$true;$v.ThemeKey=$null;&$v.ApplyTheme
  $fade=$v.form.Controls|Where-Object {$_ -is [PackerViews.ThemeFade]}
  if($fade.Visible){throw 'THEME_FADE_VISIBLE_WHILE_MINIMIZED'}
  [void][WinCycle]::ShowWindow($h,9);[void][WinCycle]::SetForegroundWindow($h);Pump 450
  if($fade.Visible){throw 'THEME_FADE_STUCK_AFTER_RESTORE'}
  $checks.Add('theme fade never plays while minimized and leaves no overlay after restore')

  if($failures.Count -gt 0){throw ('MESSAGE_LOOP_EXCEPTIONS: '+($failures -join '; '))}
  $checks.Add('no unhandled message-loop exception during 20 minimize/restore cycles')
  @{status='PASS';checks=@($checks);cycles=20;themes=@('light','dark');taskRunningStateTested=$true;syntheticTarget=$true}|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $TestRoot 'assistant-minimize-result.json') -Encoding UTF8
  Write-Output ('PASS minimize/restore: '+$checks.Count+' checks')
} catch { try{throw}finally{$v.form.Close();$v.form.Dispose()} }
finally{ [Windows.Forms.Application]::remove_ThreadException($handler); try{if($v.form -and -not $v.form.IsDisposed){$v.form.Close();$v.form.Dispose()}}catch{} }
