<#
.SYNOPSIS
Registers two weekday Windows Scheduled Tasks for the Rule-Bound AI Portfolio Autopilot:
  1. HybridTurtle-AdvisorAutopilot-Midday  (Mon-Fri 15:30 local — overlapping LSE & US regular hours)
  2. HybridTurtle-AdvisorAutopilot-Evening (Mon-Fri 20:15 local — US close window & evening review)
#>

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$BatchPath = Join-Path $RepoRoot 'scripts\run-advisor-autopilot.bat'

if (-not (Test-Path $BatchPath)) {
    throw "Missing launcher script: $BatchPath"
}

$tasks = @(
    @{ Name = 'HybridTurtle-AdvisorAutopilot-Midday';  Time = '15:30'; Desc = 'AI Portfolio Autopilot — LSE/US overlap window (Mon-Fri 15:30)' },
    @{ Name = 'HybridTurtle-AdvisorAutopilot-Evening'; Time = '20:15'; Desc = 'AI Portfolio Autopilot — US near-close & evening review (Mon-Fri 20:15)' }
)

foreach ($t in $tasks) {
    $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$BatchPath`"" -WorkingDirectory $RepoRoot
    $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At $t.Time
    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 5) `
        -MultipleInstances IgnoreNew

    Register-ScheduledTask `
        -TaskName $t.Name `
        -Action $action `
        -Trigger $trigger `
        -Settings $settings `
        -Description $t.Desc `
        -Force | Out-Null

    Write-Output "Registered: $($t.Name) (Mon-Fri $($t.Time))"
}
