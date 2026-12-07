$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# Automatic Windows services alone do not keep the user's Tailscale profile
# connected after logoff. Verify server mode before commissioning or rebooting.
$tailscale = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (-not (Test-Path -LiteralPath $tailscale)) { throw 'Tailscale CLI was not found.' }
& $tailscale set --unattended=true
if ($LASTEXITCODE -ne 0) { throw 'Could not enable unattended networking; do not reboot.' }
$prefs = (& $tailscale debug prefs) | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $prefs.ForceDaemon -ne $true) { throw 'Unattended networking was not verified; do not reboot.' }
$network = (& $tailscale status --json) | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $network.BackendState -ne 'Running') { throw 'Tailscale is not connected; do not reboot.' }
Set-Service -Name Tailscale -StartupType Automatic
# sshd binds the Tailscale address. At boot that address can arrive after the
# service's first start attempt, causing "Cannot bind any address" (event 7034).
# Delay the initial start and retry a transient failure without rebooting.
& sc.exe config sshd start= delayed-auto | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not set delayed SSH startup.' }
& sc.exe failure sshd reset= 86400 actions= restart/60000/restart/60000/restart/300000 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not configure SSH service recovery.' }
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Highest
$action = New-ScheduledTaskAction -Execute 'C:\Windows\System32\wsl.exe' -Argument '-d Ubuntu-24.04 -u root -- /usr/local/sbin/reigel-worker-supervisor /etc/reigel-worker'
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Reigel-Extra-Crawl-Worker' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName 'Reigel-Extra-Crawl-Worker'
Get-ScheduledTask -TaskName 'Reigel-Extra-Crawl-Worker' | Select-Object TaskName, State
