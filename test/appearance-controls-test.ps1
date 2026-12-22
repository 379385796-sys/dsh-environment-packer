param([Parameter(Mandatory=$true)][string]$TestRoot)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')
$view=New-PackerAssistantView 'D:/Synthetic/含中文的隔离路径/DSH-Backup-20261222-120000'
$checks=New-Object 'System.Collections.Generic.List[string]'
function Lum([Drawing.Color]$c){$parts=@($c.R,$c.G,$c.B)|ForEach-Object {$x=$_/255.0;if($x -le .03928){$x/12.92}else{[Math]::Pow((($x+.055)/1.055),2.4)}};0.2126*$parts[0]+0.7152*$parts[1]+0.0722*$parts[2]}
function Ratio([Drawing.Color]$a,[Drawing.Color]$b){$l1=Lum $a;$l2=Lum $b;([Math]::Max($l1,$l2)+.05)/([Math]::Min($l1,$l2)+.05)}
function Pump([int]$ms){$w=[Diagnostics.Stopwatch]::StartNew();while($w.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}
try{
  $view.form.ShowInTaskbar=$false;$view.form.Show();$view.form.PerformLayout();Pump 40
  $failures=New-Object 'System.Collections.Generic.List[string]'
  $handler=[System.Threading.ThreadExceptionEventHandler]{param($s,$e) $failures.Add($e.Exception.Message)}
  [Windows.Forms.Application]::add_ThreadException($handler)
  try {
    $view.Dark=$false;$view.ThemeKey=$null;&$view.ApplyTheme;Pump 260
    if($view.form.BackColor.R -ne 238 -or $view.form.ForeColor.R -ne 32){throw 'LIGHT_PALETTE'}
    if($view.stage.BackColor.R -ne 255 -or $view.themeBtn.ForeColor.R -ne 32){throw 'LIGHT_CONTROLS'}
    $view.themeBtn.PerformClick();Pump 40
    if(-not $view.Dark -or $view.form.BackColor.R -ne 23 -or $view.form.BackColor.B -ne 32){throw 'DARK_PALETTE'}
    $fade=$view.form.Controls|Where-Object {$_ -is [PackerViews.ThemeFade]}
    if($null -eq $fade){throw 'THEME_FADE_MISSING'}
    Pump 320
    if($fade.Visible){throw 'THEME_FADE_DID_NOT_STOP'}
    $view.themeBtn.PerformClick();Pump 320
    if($view.Dark -or $view.form.BackColor.R -ne 238){throw 'LIGHT_PALETTE_RESTORE'}
    $checks.Add('theme toggle switches both palettes and the native fade layer settles within 300ms')
    $checks.Add('theme change uses the custom-painted fade overlay instead of control Opacity')

    $p=$view.Palette
    if($p.Brand.R -ne 79 -or $p.Brand.G -ne 96 -or $p.Brand.B -ne 237){throw 'BRAND_HEX'}
    $c1=Ratio ([Drawing.Color]::White) $p.Brand
    if($c1 -lt 4.5){throw "PRIMARY_CONTRAST_$c1"}
    if($view.Dark){
      $c2=Ratio $p.Text $p.Surface;$c3=Ratio $p.Muted $p.Surface
    }else{
      $c2=Ratio $p.Text $p.Surface;$c3=Ratio $p.Muted $p.Surface
    }
    if($c2 -lt 7 -or $c3 -lt 4.5){throw 'CONTRAST_LIGHT'}
    $view.Dark=$true;$view.ThemeKey=$null;&$view.ApplyTheme
    $pd=$view.Palette
    $d1=Ratio ([Drawing.Color]::White) $pd.Brand
    $d2=Ratio $pd.Text $pd.Surface;$d3=Ratio $pd.Muted $pd.Surface
    if($d1 -lt 4.5 -or $d2 -lt 7 -or $d3 -lt 4.5){throw 'CONTRAST_DARK'}
    $checks.Add(('light/dark contrast: primary {0:0.00}, light text {1:0.00}/{2:0.00}, dark text {3:0.00}/{4:0.00}' -f $c1,$c2,$c3,$d2,$d3))

    foreach($width in 560,808,940){
      $view.form.Width=$width;&$view.Layout;[Windows.Forms.Application]::DoEvents()
      if($view.hostPanel.HorizontalScroll.Visible -or $view.card.Right -gt $view.hostPanel.ClientSize.Width){throw "HORIZONTAL_OVERFLOW_$width"}
      if($view.footer.Right -gt $view.card.ClientSize.Width){throw "FOOTER_OUTSIDE_CARD_$width"}
    }
    $checks.Add('narrow/mid/wide layouts keep the footer inside the card without horizontal overflow')

    if(-not $view.themeBtn.Enabled -or $view.themeBtn.AccessibleName -ne '切换主题'){throw 'THEME_BUTTON_CONTRACT'}
    $source=Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1') -Raw -Encoding UTF8
    $controls=Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\bin\assistant-controls.cs') -Raw -Encoding UTF8
    if(($source+$controls) -match '\.Opacity\b'){throw 'OPACITY_STILL_USED'}
    $checks.Add('no WinForms Opacity animation remains in the assistant code')
    if($failures.Count -gt 0){throw ('UNHANDLED_UI_EXCEPTIONS: ' + ($failures -join '; '))}
    $checks.Add('no unhandled message-loop exceptions during show, theme switch and layout')
  } finally { [Windows.Forms.Application]::remove_ThreadException($handler) }
  @{status='PASS';checks=@($checks);actualDPI=$view.form.CreateGraphics().DpiX;real150DPITested=$false}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $TestRoot 'appearance-controls-result.json') -Encoding UTF8
  Write-Output ('PASS appearance controls: '+$checks.Count)
} finally {$view.form.Close();$view.form.Dispose()}
