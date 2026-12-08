$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $owner = New-Object Windows.Forms.Form
  # Keep a real, discoverable owner: a transparent 1px owner has no taskbar
  # entry and can leave the Host waiting on a confirmation the user cannot find.
  $owner.Text = 'Packer - 私人冷备份确认'
  $owner.ShowInTaskbar = $true; $owner.TopMost = $true
  $owner.StartPosition = 'CenterScreen'
  $owner.FormBorderStyle = 'FixedDialog'; $owner.MaximizeBox = $false; $owner.MinimizeBox = $false
  $owner.ClientSize = New-Object Drawing.Size(420,96)
  $label = New-Object Windows.Forms.Label
  $label.Dock = 'Fill'; $label.TextAlign = 'MiddleCenter'
  $label.Text = '请在确认窗口选择“是”或“否”。未确认不会开始备份。'
  $owner.Controls.Add($label)
  $owner.Show(); $owner.Activate(); $owner.BringToFront()
  [Windows.Forms.Application]::DoEvents()
  $text = "请先保存未完成的工作。`r`n`r`n确认后将启动独立助手。当前 DSH 没有受支持的插件退出接口：助手接管成功后，请通过菜单或托盘正常退出所有 DSH 实例；确认进程完全停止后才会备份。`r`n`r`n备份不保存已识别的 API Key 配置，但可能包含私人会话、用户资料及插件数据，请妥善保管，不要公开分享。`r`n`r`n请确认相关外部数据库和其他写入程序也已正常停止。备份将写入你选择的文件夹，不会覆盖已存在的备份。文件校验通过不等于恢复已在目标环境验证。`r`n`r`n是否明确授权本次完整离线环境备份？"
  $text += "`r`n`r`n退出后还需在助手中点击【我已正常退出，检查后继续】。未检测到完全退出，绝不开始备份。"
  $r = [Windows.Forms.MessageBox]::Show($owner,$text,'确认本次私人冷备份',[Windows.Forms.MessageBoxButtons]::YesNo,[Windows.Forms.MessageBoxIcon]::Warning,[Windows.Forms.MessageBoxDefaultButton]::Button2)
  $owner.Dispose()
  if ($r -eq [Windows.Forms.DialogResult]::Yes) { [Console]::Out.Write('YES') }
} catch { [Console]::Error.Write('COLD_CONFIRM_FAILED'); exit 1 }
