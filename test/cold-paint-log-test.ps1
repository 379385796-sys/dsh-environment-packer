param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$v=New-PackerAssistantView ('D:/合成/'+('长中文路径\'*8)+'DSH-Backup-20261222-120000')
$checks=New-Object 'System.Collections.Generic.List[string]'
function Pump([int]$ms){$w=[Diagnostics.Stopwatch]::StartNew();while($w.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}
try{
  $v.form.ShowInTaskbar=$false;$v.form.Show();[Windows.Forms.Application]::DoEvents()
  $style=[Windows.Forms.Control].GetMethod('GetStyle',[Reflection.BindingFlags]'Instance,NonPublic')
  foreach($key in 'steps','stage','saveCard','logs','recovery','logScroll','footer','card'){if(-not $style.Invoke($v[$key],@([Windows.Forms.ControlStyles]::ResizeRedraw))){throw ('SIZE_DEPENDENT_PAINT_NOT_INVALIDATED '+$key)}}
  $steps=New-Object 'System.Collections.Generic.List[Drawing.Rectangle]';$cards=New-Object 'System.Collections.Generic.List[Drawing.Rectangle]'
  $v.steps.Add_Invalidated({param($sender,$e)$steps.Add($e.InvalidRect)}.GetNewClosure());$v.stage.Add_Invalidated({param($sender,$e)$cards.Add($e.InvalidRect)}.GetNewClosure())
  $v.form.Width=700;[Windows.Forms.Application]::DoEvents();$steps.Clear();$cards.Clear()
  $before=$v.steps.Width;$v.form.Width=900;[Windows.Forms.Application]::DoEvents()
  if($v.steps.Width -eq $before -or -not @($steps|Where-Object {$_.Contains($v.steps.ClientRectangle)}).Count -or -not @($cards|Where-Object {$_.Contains($v.stage.ClientRectangle)}).Count){throw 'RESIZE_RETAINS_OLD_GEOMETRY'}
  $checks.Add('real size changes invalidate complete step/stage geometry')

  $bitmap=New-Object Drawing.Bitmap(240,240);$g=[Drawing.Graphics]::FromImage($bitmap)
  try{$paint=New-Object Windows.Forms.PaintEventArgs($g,(New-Object Drawing.Rectangle(0,0,240,240)));$arguments=New-Object object[] 1;$arguments[0]=$paint.PSObject.BaseObject;[void]$v.stage.GetType().GetMethod('OnPaint',[Reflection.BindingFlags]'Instance,NonPublic').Invoke($v.stage,$arguments);if(-not $g.Transform.IsIdentity){throw 'PAINT_TRANSFORM_LEAK'}}finally{$g.Dispose();$bitmap.Dispose()}
  $checks.Add('stage symbol/transition painting restores the shared Graphics transform')

  $log=(1..100|ForEach-Object {'合成只读日志 '+$_+'：路径与检查信息，内容不转换。'}) -join "`r`n"
  $v.label.Text=$log
  $v.detailToggle.PerformClick();Pump 30
  if(-not $v.logs.Visible -or $v.detailToggle.Text -notmatch '▾'){throw 'DETAILS_NOT_EXPANDED'}
  foreach($theme in 1,2){$v.Dark=($theme -eq 2);$v.ThemeKey=$null;&$v.ApplyTheme
    foreach($expanded in $false,$true){if($expanded){if(-not $v.logs.Visible){$v.detailToggle.PerformClick()}}else{if($v.logs.Visible){$v.detailToggle.PerformClick()}}
      foreach($width in 560,940,660,820,780){$v.form.Width=$width;&$v.Layout;[Windows.Forms.Application]::DoEvents();if($v.hostPanel.HorizontalScroll.Visible -or $v.card.Right -gt $v.hostPanel.ClientSize.Width){throw 'HORIZONTAL_OVERFLOW'}}
    }
  }
  $checks.Add('both palettes and detail expansion survive repeated narrow/wide layout with a long Chinese path')
  $v.detailToggle.PerformClick();if($v.logs.Visible -or $v.detailToggle.Text -notmatch '▸'){throw 'DETAILS_NOT_COLLAPSED'}
  $v.detailToggle.PerformClick()
  $v.pageScroll.ScrollTo($v.pageScroll.MaximumPosition);if($v.pageScroll.MaximumPosition -gt 0 -and -$v.hostPanel.AutoScrollPosition.Y -le 0){throw 'PAGE_SCROLL_FAILED'}
  $v.detailToggle.PerformClick()
  $v.pageScroll.ScrollTo(0);$v.hostPanel.ScrollControlIntoView($v.brandTitle);$brandRect=$v.hostPanel.RectangleToClient($v.brandTitle.RectangleToScreen($v.brandTitle.ClientRectangle));if($brandRect.Top -lt -2){throw 'NATIVE_FOCUS_SCROLL_FAILED'}
  $checks.Add('detail toggle and outer native scrollbar remain authoritative')

  $button=New-Object PackerViews.RoundButton;$button.Font=$v.form.Font;$button.Text='短按钮';$button.MaximumSize=New-Object Drawing.Size(100,0);$first=$button.GetPreferredSize([Drawing.Size]::Empty);if($button.GetPreferredSize([Drawing.Size]::Empty) -ne $first){throw 'PREFERRED_SIZE_UNSTABLE'};$button.Text='很长的中文按钮用于验证文字改变后的尺寸更新';$long=$button.GetPreferredSize([Drawing.Size]::Empty);if($long.Height -le $first.Height){throw 'TEXT_CACHE_NOT_INVALIDATED'};$button.MaximumSize=New-Object Drawing.Size(400,0);$wide=$button.GetPreferredSize([Drawing.Size]::Empty);if($wide.Height -ge $long.Height){throw 'WIDTH_CACHE_NOT_INVALIDATED'};$font=New-Object Drawing.Font('Microsoft YaHei UI',22);try{$button.Font=$font;if($button.GetPreferredSize([Drawing.Size]::Empty).Height -le $wide.Height){throw 'FONT_CACHE_NOT_INVALIDATED'}}finally{$button.Dispose();$font.Dispose()}
  $checks.Add('button measurement cache retains output and invalidates for text, width and font changes')

  if(-not $v.label.ReadOnly -or -not $v.label.ShortcutsEnabled -or $v.label.ScrollBars -ne 'None' -or $v.label.Text -cne $log){throw 'LOG_CONTRACT_CHANGED'}
  $v.label.Select(0,12);$selected=$v.label.SelectedText;$v.label.ScrollToLine(50)
  if($v.label.FirstVisibleLine -le 0 -or $v.label.SelectedText -cne $selected -or $v.label.Text -cne $log){throw 'LOG_SCROLL_CHANGED_TEXT_OR_SELECTION'}
  $v.label.ScrollToLine(0);if($v.label.FirstVisibleLine -ne 0 -or $v.logScroll.AccessibilityObject.Value -notmatch '^0 / '){throw 'LOG_SCROLL_OR_ACCESSIBILITY_STALE'}
  $checks.Add('native read-only text, exact CRLF content, selection and copy shortcuts retained')
  if($v.logScroll.Editor -ne $v.label -or $v.logScroll.AccessibilityObject.Role -ne 'ScrollBar'){throw 'SCROLL_BINDING_INVALID'}
  $v.logScroll.Dispose();if($null -ne $v.logScroll.Editor){throw 'SCROLL_SUBSCRIPTIONS_RETAINED'}
  $checks.Add('themed scrollbar follows native edit line state and detaches subscriptions on disposal')

  $g=$v.form.CreateGraphics();try{$dpi=$g.DpiX}finally{$g.Dispose()}
  @{status='PASS';checks=@($checks);actualDPI=$dpi;real150DPITested=$false}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $TestRoot 'cold-paint-log-result.json') -Encoding UTF8
  Write-Output ('PASS cold paint/log: '+$checks.Count)
}finally{$v.form.Close();$v.form.Dispose()}
