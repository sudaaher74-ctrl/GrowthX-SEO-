param([switch]$RunNow)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$directory = Join-Path $env:ProgramData 'Reigel'
New-Item -ItemType Directory -Path $directory -Force | Out-Null
$source = Join-Path $PSScriptRoot 'repair-immunity03-network.ps1'
$installed = Join-Path $directory 'repair-network.ps1'
if ([IO.Path]::GetFullPath($source) -ne [IO.Path]::GetFullPath($installed)) {
    Copy-Item $source $installed -Force
}
$wrapper = @'
$ErrorActionPreference='Stop'
$log=Join-Path $PSScriptRoot 'network-repair.log'
try { & "$PSScriptRoot\repair-network.ps1" *>> $log; 'completed' | Add-Content $log }
catch { $_.Exception.ToString() | Add-Content $log; $_.ScriptStackTrace | Add-Content $log; exit 1 }
'@
$runner = Join-Path $directory 'run-network-repair.ps1'
Set-Content -Path $runner -Value $wrapper -Encoding UTF8
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + $runner + '"')
$trigger = New-ScheduledTaskTrigger -AtStartup
$trigger.Delay = 'PT30S'
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Reigel-Repair-Private-Ports' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if ($RunNow) { Start-ScheduledTask -TaskName 'Reigel-Repair-Private-Ports' }
Write-Output 'Private-network startup repair installed.'
