param([Parameter(Mandatory=$true)][string]$TaskDirectory)
$ErrorActionPreference = 'Stop'
$script:finished = $false
$script:worker = $null
$script:leases = New-Object 'System.Collections.Generic.List[System.IO.FileStream]'
$script:leaseProcessed = $false
$script:taskGuard = $null
$script:userCancelled = $false
$script:terminalSeen = $false
function Write-NewTaskRecord([string]$Name,[string]$Json) {
  $destination = Join-Path $TaskDirectory $Name
  $temporary = $destination + '.new'
  [IO.File]::WriteAllText($temporary,$Json,[Text.Encoding]::UTF8)
  [IO.File]::Move($temporary,$destination)
}
function Read-SharedText([string]$Path) {
  # FileShare.ReadWrite|Delete lets the coordinator atomically replace status.json
  # while this reader holds it, avoiding HDD-latency rename sharing collisions.
  $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
  try {
    $reader=New-Object IO.StreamReader($stream,[Text.Encoding]::UTF8,$true)
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
  } finally { if($null -ne $stream){$stream.Dispose()} }
}
function Write-LeaseProgress([string]$Stage,[long]$Opened,$Total) {
  # Advisory progress only: a progress write failure never fails lease acquisition.
  try {
    $at=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $json=@{id=$job.id;stage=$Stage;opened=$Opened;total=$Total;at=$at} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $TaskDirectory 'lease-progress.json'),$json,[Text.Encoding]::UTF8)
  } catch {}
}
# Bounded projection: stable codes and a count only. Old or malformed records
# stay 'unknown'; they are never reported as a clean, complete capture.
function Get-BoundedCoverage($Value) {
  $unknown=@{schema=1;state='unknown';criticalCount=0;criticalCodes=@();truncated=$false;recoveryBlocked=$null;blockReason=$null}
  if($null -eq $Value -or $Value.schema -ne 1){return $unknown}
  $state=[string]$Value.state
  if($state -notin @('critical-gaps','no-known-critical-gaps')){return $unknown}
  if($state -eq 'no-known-critical-gaps' -and ($null -eq $Value.criticalCount -or $Value.criticalCount -ne 0 -or $null -eq $Value.criticalCodes -or @($Value.criticalCodes).Count -ne 0 -or $Value.recoveryBlocked -ne $false -or $null -ne $Value.blockReason -or $Value.truncated -ne $false)){return $unknown}
  $count=0;try{$count=[int]$Value.criticalCount}catch{$count=0};if($count -lt 0){$count=0}
  $codes=@()
  if($null -ne $Value.criticalCodes){$codes=@($Value.criticalCodes|Where-Object{$_ -match '^[A-Z0-9_]{1,64}$'}|Select-Object -Unique -First 8)}
  $blocked=($state -eq 'critical-gaps')
  return @{schema=1;state=$state;criticalCount=$count;criticalCodes=$codes;truncated=($Value.truncated -eq $true);recoveryBlocked=$blocked;blockReason=$(if($blocked){'CRITICAL_COVERAGE_GAPS'}else{$null})}
}
function Complete-AssistantView([string]$Outcome,[int]$Delay,[string]$Code) {
  # A terminal-looking status is not enough: the owning coordinator must have
  # completed its finally block, including worker shutdown and lock retirement.
  if ($null -eq $script:worker -or -not $script:worker.HasExited) { return }
  # D8: never claim success unless the backup folder really exists at the
  # target. The coordinator already re-read every file, compared SHA-256 and
  # only then renamed the temporary tree into place.
  if ($Outcome -eq 'success') {
    $folderOk=$false
    try { $item=Get-Item -LiteralPath $job.target -ErrorAction Stop -Force; $folderOk=$item.PSIsContainer } catch {}
    if (-not $folderOk -or $script:lastStatus.phase -ne 'success') { $Outcome='unknown'; $Code='ASSISTANT_BACKUP_FOLDER_MISSING' }
  }
  foreach ($stream in $script:leases) { $stream.Dispose() }; $script:leases.Clear()
  $state=$script:lastStatus
  $folderPresent=$false; try { $folderPresent=[bool](Get-Item -LiteralPath $job.target -ErrorAction Stop -Force).PSIsContainer } catch {}
  $completedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $rawCoverage=$null;if($state){$rawCoverage=$state.coverage}
  $coverage=Get-BoundedCoverage $rawCoverage
  $record=@{id=$job.id;outcome=$Outcome;code=$Code;result=if($Outcome -eq 'success'){'folder-verified'}else{'unconfirmed'};phase=if($state){[string]$state.phase}else{'unknown'};target=$job.target;bytes=if($state -and $null -ne $state.bytes){[long]$state.bytes}else{$null};files=if($state -and $null -ne $state.files){[long]$state.files}else{$null};sessions=if($state -and $null -ne $state.sessions){[long]$state.sessions}else{$null};verified=($state -and $state.verified -eq $true);cleanup=($state -and $state.cleanup -eq $true);integrity=if($Outcome -eq 'success'){'folder-hash-verified'}else{'unconfirmed'};folderPresent=$folderPresent;completedAt=$completedAt;workerExited=$true;workerExitCode=$script:worker.ExitCode;sourceLeasesReleased=$true;at=$completedAt}
  $durable=$false
  try { Write-NewTaskRecord 'ui-result.json' ($record|ConvertTo-Json -Compress);$durable=$true } catch {}
  $script:finished=$true;$confirmExit.Enabled=$false;$cancel.Enabled=$true
  $view.CancelPending=$false
  if($Outcome -eq 'unknown'){
    Update-PackerAssistantState $view @{phase='unknown';files=$state.files;error=$Code;target=$job.target;at=$completedAt;folderPresent=$folderPresent}
  }elseif($Outcome -eq 'cancelled'){
    Update-PackerAssistantState $view @{phase='cancelled';files=$state.files;error=$Code;target=$job.target;at=$completedAt;folderPresent=$folderPresent}
  }elseif($Outcome -eq 'success'){
    # The polling loop only paints success after the worker exits, so the last
    # painted state can still be 'unknown'. Repaint the whole card from the
    # confirmed terminal record; the record itself is already durable above.
    Update-PackerAssistantState $view @{phase='success';files=$state.files;bytes=$state.bytes;sessions=$state.sessions;target=$job.target;at=$completedAt;folderPresent=$folderPresent;error='';verified=$true;cleanup=$true}
  }
  # D-09: every terminal outcome must report record persistence truthfully.
  Set-PackerRecordDurability $view $durable
  & $view.Layout
  # The final page stays until the user closes it. No auto-close timer is armed.
  try { $timer.Stop() } catch {}
  try { $form.Activate();$form.BringToFront() } catch {}
}
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $job = Get-Content -LiteralPath (Join-Path $TaskDirectory 'job.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($job.id -notmatch '^[a-f0-9]{32}$' -or $job.confirmPrivate -ne $true -or $job.runtime.Contains('"')) { throw 'INVALID_COLD_TASK' }
  if ($job.lockProtocol -ne 2) { throw 'INVALID_COLD_TASK' }
  $script:taskGuard = [IO.File]::Open((Join-Path $TaskDirectory 'task.guard'),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  $lock = Join-Path (Split-Path -Parent $TaskDirectory) 'active.lock'
  if ((Get-Content -LiteralPath $lock -Raw) -ne $job.id -or (Test-Path -LiteralPath (Join-Path $TaskDirectory 'recovered.json'))) { throw 'TASK_LOCK_LOST' }
  Write-NewTaskRecord 'ui-owner.json' (@{pid=$PID;born=([Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString())} | ConvertTo-Json -Compress)
  . (Join-Path $PSScriptRoot 'cold-window-view.ps1')
  $view = New-PackerAssistantView $job.target
  $form=$view.form; $label=$view.label
  $confirmExit=$view.confirmExit; $cancel=$view.cancel; $open=$view.open
  $confirmExit.Add_Click({
    $record = @{id=$job.id} | ConvertTo-Json -Compress
    Write-NewTaskRecord 'exit-confirmed.json' $record
    $confirmExit.Enabled = $false
    $confirmExit.Text = '已确认，等待进程检测通过'
  })
  $cancel.Add_Click({
    if ($script:finished) { $form.Close(); return }
    if ($script:terminalSeen) { return }
    $script:userCancelled=$true
    [IO.File]::WriteAllText((Join-Path $TaskDirectory 'cancel'),'')
    $cancel.Enabled = $false
    $label.Text = '已请求取消，正在等待安全清理。请勿结束助手进程。'
    $view.CancelPending=$true
    if($null -ne $script:lastStatus){Update-PackerAssistantState $view $script:lastStatus}
  })
  $open.Add_Click({ Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $job.target + '"') })
  $form.Add_FormClosing({
    param($sender,$event)
    if (-not $script:finished) {
      if ($script:terminalSeen) { $event.Cancel=$true;$label.Text='任务已记录结果，正在等待安全收尾完成。';return }
      $script:userCancelled=$true
      [IO.File]::WriteAllText((Join-Path $TaskDirectory 'cancel'),'')
      $event.Cancel = $true
      $label.Text = '已请求取消，正在等待安全清理。'
      $view.CancelPending=$true
      if($null -ne $script:lastStatus){Update-PackerAssistantState $view $script:lastStatus}
    }
  })
  $timer = New-Object Windows.Forms.Timer
  $timer.Interval = 350
  $script:ready = $false
  $script:lastStatus = $null
  $script:started = [DateTime]::UtcNow
  $script:topMostCleared = $false
  $timer.Add_Tick({
    try {
      if($script:finished){return}
      # Lower only once while the window is restored; repeating TopMost on every
      # status tick made the window repaint during minimize/restore cycles.
      if (-not $script:topMostCleared -and ([DateTime]::UtcNow - $script:started).TotalSeconds -gt 3 -and $form.WindowState -eq 'Normal') { $script:topMostCleared = $true; $form.TopMost = $false }
      $leaseRequest = Join-Path $TaskDirectory 'lease-request.private.json'
      if (-not $script:leaseProcessed -and (Test-Path -LiteralPath $leaseRequest)) {
        $script:leaseProcessed = $true
        $timer.Stop()
        try {
          Write-LeaseProgress 'loading' 0 $null
          $lease = Read-SharedText $leaseRequest | ConvertFrom-Json
          if ($lease.id -ne $job.id) { throw 'SOURCE_LEASE_FAILED' }
          $total = @($lease.files).Count
          Write-LeaseProgress 'opening' 0 $total
          $label.Text = "正在准备文件保护读锁：0 / $total"
          $count = 0
          foreach ($file in $lease.files) {
            if (Test-Path -LiteralPath (Join-Path $TaskDirectory 'cancel')) { throw 'BACKUP_ABORTED' }
            # FileShare.Read permits backup readers but denies existing/new writers and deletion.
            # Node already inventories/validates absolute source paths and rejects
            # reparse points. Framework File.Open otherwise rejects long valid
            # drive paths. Only change their IO spelling, retaining the same
            # kernel read lease and denial of write/delete sharing.
            $leasePath=if($file.Length -ge 248 -and $file -match '^[A-Za-z]:\\'){'\\?\'+$file}else{$file}
            $stream = [IO.File]::Open($leasePath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
            $script:leases.Add($stream)
            $count++
            if ($count % 200 -eq 0) { [Windows.Forms.Application]::DoEvents() }
            if ($count % 500 -eq 0) { Write-LeaseProgress 'opening' $count $total; $label.Text = "正在准备文件保护读锁：$count / $total" }
          }
          Write-LeaseProgress 'ready' $count $total
          $record = @{id=$job.id;uiPid=$PID;files=$count} | ConvertTo-Json -Compress
          Write-NewTaskRecord 'lease-ready.json' $record
        } catch {
          foreach ($stream in $script:leases) { $stream.Dispose() }
          $script:leases.Clear()
          [IO.File]::WriteAllText((Join-Path $TaskDirectory 'lease-failed.json'),'{}')
        } finally { $timer.Start() }
      }
      $statusFile = Join-Path $TaskDirectory 'status.json'
      if (Test-Path -LiteralPath (Join-Path $TaskDirectory 'terminal.json')) { $statusFile = Join-Path $TaskDirectory 'terminal.json' }
      if (Test-Path -LiteralPath $statusFile) {
        try { $s = Read-SharedText $statusFile | ConvertFrom-Json } catch {
          if (-not $script:worker.HasExited) { return }
          $label.Text = '任务已退出，但状态记录损坏。结果未确认。关闭助手后，在 Packer 页面检查并恢复异常任务；诊断和未完成目录均保留。'
          Complete-AssistantView 'unknown' 10000 'ASSISTANT_STATE_CORRUPT'
          return
        }
        if ($s.id -ne $job.id) { throw 'INVALID_COLD_TASK' }
        $script:lastStatus = $s
        if($s.phase -eq 'failed'){try{$s|Add-Member -NotePropertyName folderPresent -NotePropertyValue ([bool](Get-Item -LiteralPath $job.target -ErrorAction Stop -Force).PSIsContainer) -Force}catch{}}
        # A terminal-looking success is not displayed as success while the
        # coordinator is still alive or the target folder is absent.
        $effective=$s
        if($s.phase -eq 'success'){
          $folderOk=$false
          try { $folderOk=[bool](Get-Item -LiteralPath $job.target -ErrorAction Stop -Force).PSIsContainer } catch {}
          if(-not $script:worker.HasExited -or -not $folderOk){$effective=@{phase='unknown';files=$s.files;error='ASSISTANT_TERMINAL_UNCONFIRMED';target=$job.target;at=$s.at;folderPresent=$folderOk}}
        }
        Update-PackerAssistantState $view $effective
        if (-not $script:ready -and (Test-Path -LiteralPath (Join-Path $TaskDirectory 'worker-ready.json'))) {
          $r = Get-Content -LiteralPath (Join-Path $TaskDirectory 'worker-ready.json') -Raw -Encoding UTF8 | ConvertFrom-Json
          if($script:worker.HasExited){Complete-AssistantView 'unknown' 10000 'ASSISTANT_START_FAILED';return}
          if ($r.id -ne $job.id -or $r.pid -ne $script:worker.Id -or $script:worker.HasExited) { throw 'ASSISTANT_START_FAILED' }
          $ready = @{id=$job.id;phase='waiting';uiPid=$PID;workerPid=$script:worker.Id} | ConvertTo-Json -Compress
          Write-NewTaskRecord 'ready.json' $ready
          $script:ready = $true
        }
        $stage = switch ($s.phase) {
          'waiting' { '等待你正常退出 DSH，并在此确认（尚未开始备份）' }
          'exit-verified' { '已确认：相关进程全部退出，准备开始冷备份' }
          'scanning' { '正在扫描文件' }
          'checking-dependencies' { '正在检查已安装依赖与本地包' }
          'writing' { '正在复制文件到备份文件夹' }
          'verifying' { '正在重新计算每个文件的 SHA-256' }
          'success' { '备份完成（完整性通过；恢复仍需目标环境验收）' }
          'failed' { '备份失败或已安全取消' }
          default { '正在初始化' }
        }
        $progressLabel = if ($s.phase -eq 'scanning' -and $null -ne $s.scanFiles) { "已扫描文件：$($s.scanFiles)" } else { "已处理文件：$($s.files)" }
        $label.Text = "$stage`r`n$progressLabel`r`n任务：$($job.id)"
        if ($s.phase -eq 'waiting') {
          $confirmExit.Enabled = $script:ready -and -not $s.exitConfirmed
          $label.Text += "`r`n步骤 1：保存工作，通过 DSH 菜单或托盘正常退出所有 DSH 实例。`r`n步骤 2：回来点击【我已正常退出，检查后继续】。`r`n检测到的相关进程：$($s.writers)。人工确认：$($s.exitConfirmed)。`r`n点击确认不能绕过检测；进程未退出、状态不明，均不会开始备份。`r`n只关窗口可能仍在托盘运行。10 分钟内未完成将取消。"
        }
        if ($s.phase -ne 'waiting') { $confirmExit.Enabled = $false }
        if ($s.phase -eq 'success' -or $s.phase -eq 'failed') {
          $script:terminalSeen=$true;$cancel.Enabled=$false
          $confirmExit.Enabled = $false
          # Keep inventory/lease evidence for diagnosis. Never remove failed artifacts.
          if ($s.phase -eq 'success') {
            $doneAt=$null;try{$doneAt=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$s.at).ToLocalTime().ToString('yyyy-MM-dd HH:mm:ss')}catch{}
            $conflicts=if($null -ne $s.dependencyIssues){[int]$s.dependencyIssues}else{0}
            $label.Text += "`r`n备份文件夹：$($job.target)`r`n文件数：$($s.files)`r`n大小：$($s.bytes) bytes`r`n会话：$($s.sessions)`r`n完整性：逐文件重新计算 SHA-256 并全部一致；临时目录已清理。`r`n完成时间：$doneAt`r`nAPI Key：未保存，需要在目标环境重新配置。`r`n备份包含私人数据，请妥善保管。结果会保留到你主动关闭；不会自动重启 DSH。"
            $open.Enabled = $true
          } else {
            $folderPresent=$false;try{$folderPresent=[bool](Get-Item -LiteralPath $job.target -ErrorAction Stop -Force).PSIsContainer}catch{}
            $doneAt=$null;try{$doneAt=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$s.at).ToLocalTime().ToString('yyyy-MM-dd HH:mm:ss')}catch{}
            $stageNames=@{'waiting'='等待退出 DSH';'exit-verified'='环境检查';'scanning'='环境检查';'checking-dependencies'='环境检查';'writing'='复制文件';'verifying'='完整性校验'}
            $failedStage=if($view.LastPhase -and $stageNames.ContainsKey([string]$view.LastPhase)){$stageNames[[string]$view.LastPhase]}else{'未记录'}
            $label.Text += "`r`n错误码：$($s.error)`r`n失败阶段：$failedStage`r`n有效备份文件夹：$(if($folderPresent){'存在未确认内容，不能视为有效备份。'}else{'未生成。'})`r`n需要重新备份：是。请选择新的位置重试。`r`n完成时间：$doneAt`r`n故障记录和未完成目录已保留。关闭此窗口后，可在 Packer 页面点击【检查异常任务】。"
            if ($s.error -eq 'DECLARED_DEPENDENCY_MISSING') {
              $label.Text += "`r`nProfile 声明的插件没有完整安装，请通过正常插件管理流程修复安装后重试。"
            } elseif ($s.error -eq 'INSTALLED_PACKAGE_INVALID') {
              $label.Text += "`r`n已安装包的元数据无法解析，请先修复插件安装。"
            } elseif ($s.error -eq 'SOURCE_NOT_QUIESCENT') {
              $label.Text += "`r`n有文件无法取得读锁（可能仍被写入或被占用），关闭相关程序后重试。"
            } elseif ($s.error -eq 'ENOSPC' -or $s.error -eq 'TARGET_VOLUME_FULL') {
              $label.Text += "`r`n目标磁盘空间不足，请更换位置或清理空间。"
            }
          }
          if($script:worker.HasExited){
            $hasTerminal=$statusFile -eq (Join-Path $TaskDirectory 'terminal.json')
            if($hasTerminal -and $s.phase -eq 'failed' -and $s.error){
              if($script:userCancelled -and $s.error -eq 'BACKUP_ABORTED'){Complete-AssistantView 'cancelled' 700 $s.error}else{Complete-AssistantView 'failed' 10000 $s.error}
            }elseif($hasTerminal -and $s.phase -eq 'success'){
              $released=$false;$committed=$false
              try{$released=[IO.File]::ReadAllText((Join-Path $TaskDirectory 'released.lock')) -ceq $job.id;$receipt=Get-Content -LiteralPath (Join-Path $TaskDirectory 'committed.json') -Raw -Encoding UTF8|ConvertFrom-Json;$committed=$receipt.id -ceq $job.id -and $receipt.verified -eq $true -and $receipt.files -eq $s.files}catch{}
              if($script:worker.ExitCode -eq 0 -and $s.verified -eq $true -and $s.cleanup -eq $true -and $released -and $committed){Complete-AssistantView 'success' 3000 ''}else{Complete-AssistantView 'unknown' 10000 'ASSISTANT_CLEANUP_UNCONFIRMED'}
            }else{Complete-AssistantView 'unknown' 10000 'ASSISTANT_TERMINAL_UNCONFIRMED'}
          }else{$label.Text='结果已记录，正在等待协调器完成收尾；不会提前关闭。'}
        }
      }
      if (-not $script:finished -and $script:worker.HasExited) {
        $label.Text = '助手工作进程异常退出。备份结果未确认，请勿将任何残留目录当作成功备份。请检查任务记录和临时文件；重试前保留现场。'
        Complete-AssistantView 'unknown' 10000 'ASSISTANT_COORDINATOR_EXITED'
      }
      if (-not $script:ready -and ([DateTime]::UtcNow - $script:started).TotalSeconds -gt 120) {
        [IO.File]::WriteAllText((Join-Path $TaskDirectory 'cancel'),'')
      }
    } catch {
      [IO.File]::WriteAllText((Join-Path $TaskDirectory 'cancel'),'')
      $label.Text = '助手状态读取失败（ASSISTANT_STATUS_FAILED）。已请求停止；DSH 无需退出。'
      if($null -ne $script:worker -and $script:worker.HasExited){Complete-AssistantView 'unknown' 10000 'ASSISTANT_STATUS_FAILED'}
    }
  })
  $form.Add_Shown({
    $form.ShowInTaskbar = $true
    $form.WindowState = 'Normal'
    $form.Activate()
    $form.BringToFront()
    $arguments = '--expose-internals "' + (Join-Path $PSScriptRoot 'cold-backup.mjs') + '" --task "' + $TaskDirectory + '"'
    $env:ELECTRON_RUN_AS_NODE = '1'
    $env:DSH_COLD_UI_PID = [string]$PID
    $script:worker = Start-Process -FilePath $job.runtime -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $TaskDirectory 'runtime.stderr.log') -RedirectStandardOutput (Join-Path $TaskDirectory 'runtime.stdout.log')
    # Windows PowerShell's Start-Process can otherwise lose ExitCode after exit.
    # Retain the real process handle while it is running; never infer success
    # from a missing exit code.
    $null = $script:worker.Handle
    $timer.Start()
  })
  [void]$form.ShowDialog()
  $timer.Dispose(); $form.Dispose()
} catch {
  try {
    $diagnostic = @{code='ASSISTANT_UI_FAILED';line=$_.InvocationInfo.ScriptLineNumber;type=$_.Exception.GetType().Name} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $TaskDirectory 'ui-failed.json'),$diagnostic,[Text.Encoding]::UTF8)
  } catch {}
  try { [IO.File]::WriteAllText((Join-Path $TaskDirectory 'cancel'),'') } catch {}
  exit 1
} finally {
  foreach ($stream in $script:leases) { $stream.Dispose() }
  if ($null -ne $script:taskGuard) { $script:taskGuard.Dispose() }
  if ($null -ne $script:worker -and $script:worker.HasExited) { $script:worker.Dispose() }
}
