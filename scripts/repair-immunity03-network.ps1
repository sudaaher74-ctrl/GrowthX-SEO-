# Run on IMMUNITY03 as its existing Windows administrator. No credentials required.
# Preserve the loopback-only Docker bindings and restrict access to IMMUNITY09.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Test-LocalPort([int]$Port, [string]$Address = '127.0.0.1') {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $pending = $client.BeginConnect($Address, $Port, $null, $null)
        return ($pending.AsyncWaitHandle.WaitOne(500) -and $client.Connected)
    } finally { $client.Close() }
}
$task = Get-ScheduledTask -TaskName 'GrowthX-Fresh-WSL'
if ($task.State -ne 'Running') { Start-ScheduledTask -InputObject $task }
# Its foreground sleep keeps WSL and the localhost forwarding relay alive.
$until = (Get-Date).AddSeconds(60)
do {
    $ready = (Test-LocalPort 5432) -and (Test-LocalPort 6379)
    if (!$ready) { Start-Sleep -Seconds 2 }
} until ($ready -or (Get-Date) -gt $until)
if (!$ready) { throw 'WSL database/Redis loopback forwarding is unavailable; inspect WSL before changing firewall exposure.' }
Set-Service iphlpsvc -StartupType Automatic
Start-Service iphlpsvc
foreach ($port in @(5432,6379)) {
    # Updating an existing stale entry may leave it without a listener. Recreate
    # only these two known mappings; never reset unrelated forwarding rules.
    & netsh interface portproxy delete v4tov4 listenaddress=100.127.45.54 listenport=$port | Out-Null
    & netsh interface portproxy add v4tov4 listenaddress=100.127.45.54 listenport=$port connectaddress=127.0.0.1 connectport=$port
    if ($LASTEXITCODE -ne 0) { throw "Portproxy update failed for $port" }
}
$rule = Get-NetFirewallRule -DisplayName 'Reigel-Tailscale-PG-Redis' -ErrorAction SilentlyContinue
if (!$rule) {
    New-NetFirewallRule -DisplayName 'Reigel-Tailscale-PG-Redis' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5432,6379 -LocalAddress 100.127.45.54 -RemoteAddress 100.119.212.11 | Out-Null
} else {
    $rule | Set-NetFirewallRule -Enabled True -Direction Inbound -Action Allow
    $rule | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -LocalAddress 100.127.45.54 -RemoteAddress 100.119.212.11
    $rule | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -Protocol TCP -LocalPort 5432,6379
}
# Run this repair via Task Scheduler: Tailscale depends on IP Helper, and an
# SSH session can disconnect while the independent task finishes the refresh.
if (!(Test-LocalPort 5432 '100.127.45.54') -or !(Test-LocalPort 6379 '100.127.45.54')) {
    $dependents = @((Get-Service iphlpsvc).DependentServices | Where-Object { $_.Status -eq 'Running' } | Select-Object -ExpandProperty Name)
    try { Restart-Service iphlpsvc -Force }
    finally { foreach ($name in $dependents) { Start-Service $name } }
    $until = (Get-Date).AddSeconds(45)
    do {
        $ready = (Test-LocalPort 5432 '100.127.45.54') -and (Test-LocalPort 6379 '100.127.45.54')
        if (!$ready) { Start-Sleep -Seconds 2 }
    } until ($ready -or (Get-Date) -gt $until)
    if (!$ready) { throw 'Private proxy listeners are unavailable after refresh; inspect IP Helper before deployment.' }
}
Write-Output 'WSL keepalive running; loopback database/Redis reachable; private forwarding configured.'
