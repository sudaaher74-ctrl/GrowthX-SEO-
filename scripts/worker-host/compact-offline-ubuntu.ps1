# Only the separate, stopped legacy Ubuntu disk. Never stop the production distro.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$disk = 'D:\Reigel\Ubuntu\ext4.vhdx'
$running = @(& C:\Windows\System32\wsl.exe --list --running --quiet) -replace "`0", ''
if ($running.Where({ $_.Trim() -eq 'Ubuntu' }).Count -gt 0) { throw 'Legacy Ubuntu is running; compaction refused.' }
if (-not $running.Where({ $_.Trim() -eq 'Reigel-Recovered' }).Count) { throw 'Production distro state could not be verified.' }
if ((Get-DiskImage -ImagePath $disk).Attached) { throw 'Legacy VHD is attached; compaction refused.' }
$before = (Get-Item -LiteralPath $disk).Length
$script = Join-Path $env:TEMP ('reigel-compact-' + [guid]::NewGuid() + '.txt')
try {
    @('select vdisk file="D:\Reigel\Ubuntu\ext4.vhdx"', 'compact vdisk', 'exit') | Set-Content -LiteralPath $script -Encoding Ascii
    $output = & C:\Windows\System32\diskpart.exe /s $script
    $output
    if ($LASTEXITCODE -ne 0) { throw 'DiskPart compaction did not succeed.' }
} finally { Remove-Item -LiteralPath $script -Force -ErrorAction SilentlyContinue }
[pscustomobject]@{BeforeBytes=$before; AfterBytes=(Get-Item -LiteralPath $disk).Length; DriveFreeBytes=(Get-PSDrive D).Free; ProductionStopped=$false} | ConvertTo-Json -Compress
