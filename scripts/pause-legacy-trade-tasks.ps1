<#
.SYNOPSIS
Pauses (disables) or restores the legacy breakout scan/trade scheduled tasks.

.DESCRIPTION
The AI Advisor Autopilot replaced the legacy breakout bot, and the
CAPITAL_PRESERVATION operating mode blocks its buys, so these tasks run every
weekday for no benefit. Disabling keeps the task definitions so -Restore can
switch them back on. Requires an Administrator PowerShell because the tasks
were registered with highest privileges.

.EXAMPLE
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\pause-legacy-trade-tasks.ps1

.EXAMPLE
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\pause-legacy-trade-tasks.ps1 -Restore
#>
[CmdletBinding()]
param(
    [switch]$Restore
)

$ErrorActionPreference = 'Stop'

$LegacyTasks = @(
    'HybridTurtle-Scan',
    'HybridTurtle-Trade-UK',
    'HybridTurtle-Trade-UKM',
    'HybridTurtle-Trade-US',
    'HybridTurtle-Trade-USM',
    'HybridTurtle-Trade-USC',
    'HybridTurtle-TypesafeReview'
)

$failed = 0
foreach ($name in $LegacyTasks) {
    $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if (-not $task) {
        Write-Output "absent    $name"
        continue
    }
    try {
        if ($Restore) {
            Enable-ScheduledTask -TaskName $name | Out-Null
            Write-Output "enabled   $name"
        } else {
            Disable-ScheduledTask -TaskName $name | Out-Null
            Write-Output "disabled  $name"
        }
    } catch {
        $failed++
        Write-Output "FAILED    $name : $($_.Exception.Message)"
    }
}

if ($failed -gt 0) {
    Write-Output 'Some tasks could not be changed. Run this script from an Administrator PowerShell.'
    exit 1
}
exit 0
