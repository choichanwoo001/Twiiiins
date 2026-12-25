# Windows home server only. No action registers a task except Install.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true, Position=0)]
  [ValidateSet('Build','BuildAdmin','Check','Status','Run','Install','Start','Stop','Uninstall')]
  [string]$Action,
  [string]$NodePath = (Get-Command node.exe -ErrorAction Stop).Source
)
$ErrorActionPreference = 'Stop'
$TaskName = 'Twiiiins Studio Access'
$Supervisor = Join-Path $PSScriptRoot 'server\src\supervisor.js'
$Runtime = Join-Path $PSScriptRoot 'run'

function Invoke-StudioSupervisor([string]$Mode) {
  & $NodePath $Supervisor $Mode
  if ($LASTEXITCODE -ne 0) { throw "Studio $Mode failed." }
}

switch ($Action) {
  'BuildAdmin' { Invoke-StudioSupervisor 'build-admin' }
  'Build' { Invoke-StudioSupervisor 'build' }
  'Check' { Invoke-StudioSupervisor 'check' }
  'Status' {
    Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue | Select-Object TaskName,State
    Invoke-StudioSupervisor 'status'
  }
  'Run' {
    New-Item -ItemType Directory -Path $Runtime -Force | Out-Null
    $Log = Join-Path $Runtime 'supervisor.log'
    if ((Test-Path -LiteralPath $Log) -and (Get-Item -LiteralPath $Log).Length -gt 5MB) {
      Move-Item -LiteralPath $Log -Destination "$Log.previous" -Force
    }
    # A single task instance keeps the supervisor and children in the same Windows job.
    $ErrorLog = Join-Path $Runtime 'supervisor-errors.log'
    $Process = Start-Process -FilePath $NodePath -ArgumentList @(('"{0}"' -f $Supervisor),'run') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput $Log -RedirectStandardError $ErrorLog
    if ($Process.ExitCode -ne 0) { throw "Studio startup failed. See $ErrorLog" }
  }
  'Install' {
    # Validate as the service user before Install. Run repeats the checks at startup.
    # The elevated registrar must not read private files or run the project as administrator.
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { throw 'Task already registered.' }
    $Identity = Get-Credential -Message 'Dedicated non-admin Windows account for Studio at boot'
    if (-not $Identity) { throw 'No service account supplied.' }
    $Account = [System.Security.Principal.NTAccount]::new($Identity.UserName)
    $Sid = $Account.Translate([System.Security.Principal.SecurityIdentifier]).Value
    $Owner = (Get-Acl -LiteralPath $PSScriptRoot).GetOwner([System.Security.Principal.SecurityIdentifier]).Value
    if ($Sid -ne $Owner) { throw 'Use the dedicated Windows user that owns the Studio folder.' }
    $Arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}" Run -NodePath "{1}"' -f $PSCommandPath,$NodePath
    $TaskAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $Arguments -WorkingDirectory $PSScriptRoot
    $Trigger = New-ScheduledTaskTrigger -AtStartup
    $Settings = New-ScheduledTaskSettingsSet -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $TaskName -Action $TaskAction -Settings $Settings -Trigger $Trigger -RunLevel Limited -User $Identity.UserName -Password $Identity.GetNetworkCredential().Password
  }
  'Start' { Start-ScheduledTask -TaskName $TaskName }
  'Stop' { Stop-ScheduledTask -TaskName $TaskName }
  'Uninstall' {
    Stop-ScheduledTask -TaskName $TaskName
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  }
}
