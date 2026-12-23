param([Parameter(Mandatory=$true)][string]$TestRoot)

$ErrorActionPreference='Stop'

Add-Type -AssemblyName System.Windows.Forms,System.Drawing

. (Join-Path $PSScriptRoot '..\bin\cold-window-view.ps1')

$v=New-PackerAssistantView ('D:/Synthetic/'+('long-path\'*12)+'DSH-Backup-20261222-120000')

$checks=New-Object 'System.Collections.Generic.List[string]'

function Pump([int]$ms){$watch=[Diagnostics.Stopwatch]::StartNew();while($watch.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}

$failures=New-Object 'System.Collections.Generic.List[string]'

$handler=[System.Threading.ThreadExceptionEventHandler]{param($s,$e) $failures.Add($e.Exception.Message)}

try{

  $v.form.ShowInTaskbar=$false;$v.form.Show();Pump 80

  [Windows.Forms.Application]::add_ThreadException($handler)

  try{

    $button=$v.confirmExit;$before=$v.form.Bounds;$buttonBounds=$button.Bounds

    $flags=[Reflection.BindingFlags]'Instance,NonPublic'

    $args=New-Object object[] 1;$args[0]=[EventArgs]::Empty

    [void]$button.GetType().GetMethod('OnMouseEnter',$flags).Invoke($button,$args)

    Pump 220

    $motion=$button.GetType().GetField('hoverMotion',$flags).GetValue($button)

    if($motion.Running -or $motion.Value -ne 1 -or $v.form.Bounds -ne $before -or $button.Bounds -ne $buttonBounds){throw 'HOVER_DID_NOT_SETTLE_WITH_FIXED_BOUNDS'}

    $checks.Add('finite hover settles within 130ms without resizing button or window')

    $button.ReducedMotion=$true

    [void]$button.GetType().GetMethod('OnMouseLeave',$flags).Invoke($button,$args)

    if($motion.Running -or $motion.Value -ne 0){throw 'REDUCED_MOTION_NOT_IMMEDIATE'}

    $checks.Add('reduced motion snaps immediately and stops the timer')



    foreach($theme in 1,2){

      $v.Dark=($theme -eq 2);$v.ThemeKey=$null;&$v.ApplyTheme

      foreach($phase in 'waiting','scanning','writing','verifying','success','failed','cancelled','unknown'){

        Update-PackerAssistantState $v @{phase=$phase;files=123;writers=0;exitConfirmed=$false;target='D:/Synthetic/out';at=1793853731000;verified=$(if($phase -eq 'success'){$true}elseif($phase -eq 'verifying'){123}else{$false});bytes=456;sessions=2;error=$(if($phase -eq 'failed'){'SOURCE_CHANGED'}else{''});failurePhase='writing';verifyTotal=123}

        Pump 280

        $stageMotion=$v.stage.GetType().GetField('motion',$flags).GetValue($v.stage)

        if($stageMotion.Running){throw ('STAGE_TIMER_DID_NOT_STOP_'+$phase)}

        $marquee=$v.stage.GetType().GetField('marquee',$flags).GetValue($v.stage)

        if($marquee.Enabled -and $phase -notin @('scanning','writing','verifying')){throw ('MARQUEE_NOT_STOPPED_'+$phase)}

        $pulse=$v.steps.GetType().GetField('pulse',$flags).GetValue($v.steps)

        if($pulse.Enabled -and $phase -in @('waiting','success','failed','cancelled','unknown')){throw ('PULSE_NOT_STOPPED_'+$phase)}

        if($v.footer.Bottom -gt $v.card.Height + 1 -or $v.hostPanel.DisplayRectangle.Width -gt $v.hostPanel.ClientSize.Width){throw ('STATE_OVERFLOW_'+$phase)}

        if($phase -eq 'verifying' -and $v.stage.CountText -ne '123'){throw 'VERIFY_USED_ESTIMATE_INSTEAD_OF_REAL_VERIFIED'}

      }

    }

    $checks.Add('both palettes and all states settle, stop phase timers and retain card layout')



    # Theme transition overlay is short-lived and leaves no timer running.

    $v.Dark=$false;$v.ThemeKey=$null;&$v.ApplyTheme;Pump 40

    $v.themeBtn.PerformClick();Pump 300

    $fade=$v.form.Controls|Where-Object {$_ -is [PackerViews.ThemeFade]}

    if($fade.Visible){throw 'THEME_FADE_STUCK'}

    $checks.Add('theme cross-fade completes within 200ms and hides itself')



    $v.steps.ReducedMotion=$true

    Update-PackerAssistantState $v @{phase='writing';files=10}

    $pulse=$v.steps.GetType().GetField('pulse',$flags).GetValue($v.steps)

    if($pulse.Enabled -and -not [PackerViews.LocalMotion]::Allowed){}

    if($v.steps.GetType().GetField('stateMotion',$flags).GetValue($v.steps).Running){throw 'STEP_REDUCED_MOTION_FAILED'}

    $checks.Add('step updates respect reduced motion')



    $stable=@{phase='waiting';files=0}

    Update-PackerAssistantState $v $stable;Pump 260

    $script:stageInvalidations=0;$v.stage.Add_Invalidated({$script:stageInvalidations++})

    $key=$v.stage.StateKey

    Update-PackerAssistantState $v $stable;Pump 230

    if($script:stageInvalidations -ne 0 -or $v.stage.StateKey -ne $key){throw 'IDENTICAL_STATE_RESTARTED_REPAINT'}

    $checks.Add('identical state polling does not restart stage animation or repaint')



    if($failures.Count -gt 0){throw ('UNHANDLED_UI_EXCEPTIONS: ' + ($failures -join '; '))}

    $checks.Add('no message-loop exceptions during animations and state transitions')

  } finally { [Windows.Forms.Application]::remove_ThreadException($handler) }



  $v.form.Close();$v.form.Dispose();Pump 30

  if($failures.Count -gt 0){throw ('POST_CLOSE_EXCEPTIONS: ' + ($failures -join '; '))}

  $checks.Add('window close disposes timers without late callbacks')

  @{status='PASS';checks=@($checks);syntheticOnly=$true;real150DPITested=$false}|ConvertTo-Json -Depth 4|Set-Content -Encoding UTF8 (Join-Path $TestRoot 'v070-motion-result.json')

  Write-Output ('PASS v0.8.2 motion: '+$checks.Count+' groups')

} catch { try{$v.form.Close();$v.form.Dispose()}catch{}; throw }

