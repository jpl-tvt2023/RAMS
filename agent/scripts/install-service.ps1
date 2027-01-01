# Sets up the RAMS Connector on the office PC (M8). "Setup RAMS Connector"
# (setup.ps1) runs this for you; to run it by hand, from the packaged folder
# (npm run package), in PowerShell, as the Windows user who runs Tally:
#
#   powershell -ExecutionPolicy Bypass -File .\install-service.ps1
#
# It:
#   1. checks for Node: the runtime\node.exe packaged with it, else Node 20+
#   2. stops a Connector already running from the install folder, then copies
#      this folder to C:\RAMS\Connector (a new version replaces the old)
#   3. creates %ProgramData%\RAMS\connector.json from the template if it is
#      missing -- put the Connector token an Admin gives you in it
#   4. adds a scheduled task "RAMS Connector" that starts `run` when this user
#      signs in, with no window (conhost --headless), and starts it again
#      within 5 minutes if it ever stops
#
# -SettingsFile and -TaskName keep a test install apart from the real one.
# The Connector only reads Tally. To remove it: uninstall-service.ps1.
param(
  [string]$InstallDir = 'C:\RAMS\Connector',
  [string]$SettingsFile = (Join-Path $env:ProgramData 'RAMS\connector.json'),
  [string]$TaskName = 'RAMS Connector',
  [switch]$NoStart
)
$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (Test-Path (Join-Path $here 'runtime\node.exe')) {
  Write-Host 'Node packaged with the Connector (runtime\node.exe).'
} else {
  $nodeVersion = $null
  try { $nodeVersion = (& node --version) } catch { }
  if (-not $nodeVersion -or [int]($nodeVersion.TrimStart('v').Split('.')[0]) -lt 20) {
    Write-Host 'Node 20 or newer is needed. Install the LTS from https://nodejs.org, then run this again.' -ForegroundColor Red
    exit 1
  }
  Write-Host "Node $nodeVersion found."
}

# A Connector running from the install folder: its task, and its node.exe,
# which would hold runtime\node.exe open while the folder is replaced.
# The task is disabled first: its 5-minute trigger would otherwise start the
# old copy again while the folder is replaced. Registering it again below
# enables it.
function Stop-Connector {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Disable-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue | Out-Null
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  }
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
    ($_.ExecutablePath -and $_.ExecutablePath -like "$InstallDir\*") -or ($_.CommandLine -and $_.CommandLine -like "*$InstallDir\src\cli.js*")
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

$target = (New-Item -ItemType Directory -Force $InstallDir).FullName
if ((Resolve-Path $here).Path -ne $target) {
  Stop-Connector
  Start-Sleep -Milliseconds 500
  Get-ChildItem $InstallDir -Force | Remove-Item -Recurse -Force
  Copy-Item -Path (Join-Path $here '*') -Destination $InstallDir -Recurse -Force
  Write-Host "Copied to $InstallDir."
}

New-Item -ItemType Directory -Force (Split-Path -Parent $SettingsFile) | Out-Null
if (-not (Test-Path $SettingsFile)) {
  Copy-Item (Join-Path $InstallDir 'connector.example.json') $SettingsFile
  Write-Host "Created $SettingsFile. Put the Connector token in it (an Admin makes one), then run this again." -ForegroundColor Yellow
  notepad $SettingsFile
  exit 0
}
if ((Get-Content $SettingsFile -Raw) -match '"token"\s*:\s*"rams_\.\.\.') {
  Write-Host "$SettingsFile still has the example token. Put the real one in, then run this again." -ForegroundColor Yellow
  exit 1
}

# No window, so nobody closes the Connector by mistake. Windows 11 opens a
# console program in Windows Terminal, which ignores -WindowStyle Hidden (the
# Connector's window showed, and closing it stopped the Connector), so it runs
# through conhost.exe --headless: a console with no window at all. That is
# used only if a probe through it works on this PC; else the old hidden
# PowerShell start. The Connector writes its own log files either way.
function Test-Headless {
  $conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
  if (-not (Test-Path $conhost)) { return $false }
  # A .cmd run directly, as the task will run the Connector's, writing a file
  # next to itself (so a path with spaces is tested too).
  $name = 'rams-headless-{0}' -f [guid]::NewGuid()
  $probeCmd = Join-Path $env:TEMP "$name.cmd"
  $probe = Join-Path $env:TEMP "$name.txt"
  try {
    Set-Content -Path $probeCmd -Value "@echo ok> `"%~dp0$name.txt`"" -Encoding ascii
    $p = Start-Process -FilePath $conhost -ArgumentList "--headless `"$probeCmd`"" -WindowStyle Hidden -PassThru -ErrorAction Stop
    $null = $p.WaitForExit(15000)
    return (Test-Path $probe)
  } catch {
    return $false
  } finally {
    Remove-Item $probe, $probeCmd -ErrorAction SilentlyContinue
  }
}

# --config only when it isn't the usual place (a test install).
$custom = $SettingsFile -ne (Join-Path $env:ProgramData 'RAMS\connector.json')
if (Test-Headless) {
  $config = if ($custom) { " --config `"$SettingsFile`"" } else { '' }
  # The .cmd directly: conhost keeps each quoted path intact that way (through
  # `cmd /c "..."` it drops the inner quotes, which breaks a path with spaces).
  $action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\conhost.exe') -WorkingDirectory $InstallDir `
    -Argument "--headless `"$InstallDir\rams-connector.cmd`" run$config"
  $how = 'with no window'
} else {
  $config = if ($custom) { " --config '$SettingsFile'" } else { '' }
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $InstallDir `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command `"& '$InstallDir\rams-connector.cmd' run$config; exit `$LASTEXITCODE`""
  $how = 'in a hidden PowerShell window (conhost --headless did not work on this PC; do not close that window)'
}
# At sign-in, and every 5 minutes after, so a Connector that stopped for any
# reason is back within 5 minutes. IgnoreNew: never a second copy from the
# task, and the Connector itself refuses to run twice for one install.
$triggers = @(
  (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"),
  (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5))
)
$options = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $options `
  -Description 'RAMS Connector: reads Tally (never writes to it) and syncs it into RAMS.' -Force | Out-Null
Enable-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue | Out-Null
Write-Host "Scheduled task `"$TaskName`" added: it starts when you sign in, $how, and again within 5 minutes if it stops."

if (-not $NoStart) {
  Start-ScheduledTask -TaskName $TaskName
  Write-Host 'Started. Check it with:' -NoNewline
  Write-Host "  $InstallDir\rams-connector.cmd status" -ForegroundColor Cyan
}
Write-Host "Logs: $(Join-Path (Split-Path -Parent $SettingsFile) 'logs')"
