# Shared helpers for the DSH Chat Plus install / uninstall / restore scripts.

$script:PluginId = 'dsh-chat-plus'

function Get-ChatPlusLayout {
  $userHome = [Environment]::GetFolderPath('UserProfile')
  $dshHome = if ($env:DSH_HOME) { [IO.Path]::GetFullPath($env:DSH_HOME) } else { Join-Path $userHome '.dsh' }
  $profileDir = if ($env:DSH_CHAT_PLUS_PROFILE) {
    [IO.Path]::GetFullPath($env:DSH_CHAT_PLUS_PROFILE)
  } else {
    Join-Path $dshHome 'profiles\desktop'
  }
  $profileName = Split-Path -Path $profileDir -Leaf
  $installDir = if ($env:DSH_CHAT_PLUS_INSTALL_DIR) { $env:DSH_CHAT_PLUS_INSTALL_DIR } else { Find-ChatPlusHost }
  $dshExe = Join-Path $installDir 'DeepSeek Harness.exe'
  $asar = Join-Path $installDir 'resources\app.asar'
  $cliBin = Join-Path $installDir 'resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js'
  $nodeCandidates = @(
    (Join-Path $installDir 'resources\runtime\primary-runtime\dependencies\node\bin\node.exe'),
    (Join-Path $dshHome 'dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe')
  )
  $pnpmCandidates = @(
    (Join-Path $installDir 'resources\runtime\primary-runtime\dependencies\pnpm\bin\pnpm.cjs'),
    (Join-Path $dshHome 'dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.cjs')
  )
  $node = $nodeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  $pnpm = $pnpmCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not (Test-Path -LiteralPath $dshExe)) { throw "Cannot find DSH executable: $dshExe" }
  if (-not (Test-Path -LiteralPath $asar)) { throw "Cannot find DSH application archive: $asar" }
  if (-not $node) { throw 'Cannot find the Node runtime bundled with DSH.' }
  if (-not $pnpm) { throw 'Cannot find the pnpm runtime bundled with DSH.' }
  [pscustomobject]@{
    DshHome = $dshHome
    ProfileDir = $profileDir
    ProfileName = $profileName
    InstallDir = $installDir
    DshExe = $dshExe
    CliBin = $cliBin
    Node = $node
    Pnpm = $pnpm
  }
}

function Assert-ChatPlusProfile($Layout) {
  $manifest = Join-Path $Layout.ProfileDir 'package.json'
  if (-not (Test-Path -LiteralPath $manifest)) { throw "Cannot find DSH profile manifest: $manifest" }
}

function Invoke-ChatPlusCli {
  param([Parameter(Mandatory = $true)]$Layout, [Parameter(Mandatory = $true)][string[]]$PluginArgs)
  $shimDir = Join-Path ([IO.Path]::GetTempPath()) ("chatplus-pnpm-{0}" -f [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $shimDir | Out-Null
  $shim = "@echo off`r`n`"$($Layout.Node)`" `"$($Layout.Pnpm)`" %*`r`n"
  [IO.File]::WriteAllText((Join-Path $shimDir 'pnpm.cmd'), $shim, [Text.UTF8Encoding]::new($false))
  $libDir = Split-Path -Parent $Layout.CliBin
  $runner = @(
    "import path from 'node:path'",
    "import { pathToFileURL } from 'node:url'",
    "const libDir = process.argv[2]",
    "const rest = process.argv.slice(3)",
    "process.argv = [process.argv[0], path.join(libDir, 'bin.js'), ...rest]",
    "const mod = await import(pathToFileURL(path.join(libDir, 'bin.js')).href)",
    "await mod.runCli({ manageDesktopProfile: true })"
  ) -join "`n"
  $runnerFile = Join-Path $shimDir 'run-dsh-plugin.mjs'
  [IO.File]::WriteAllText($runnerFile, $runner, [Text.UTF8Encoding]::new($false))
  $saved = @{
    PATH = $env:PATH
    ELECTRON_RUN_AS_NODE = $env:ELECTRON_RUN_AS_NODE
    DSH_HOME = $env:DSH_HOME
    DSH_PROFILE = $env:DSH_PROFILE
  }
  try {
    $env:PATH = "$shimDir;$(Split-Path -Parent $Layout.Node);$env:PATH"
    $env:ELECTRON_RUN_AS_NODE = '1'
    $env:DSH_HOME = $Layout.DshHome
    $env:DSH_PROFILE = $Layout.ProfileName
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    # DSH's public CLI refuses the reserved desktop profile because Electron owns
    # it.  Its supported Electron carrier entry is runCli({ manageDesktopProfile:
    # true }); use that same in-process option so the script can manage the
    # desktop profile.  DSH should be restarted after a script changes it.
    & $Layout.DshExe $runnerFile $libDir 'plugin' '--profile' $Layout.ProfileName @PluginArgs 2>&1 | ForEach-Object {
      $line = [string]$_
      if ($line -notmatch 'crashpad|TransactNamedPipe|registration_protocol_win') { Write-Host $line }
    }
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $previousPreference
    return $exitCode
  } finally {
    foreach ($key in @('PATH', 'ELECTRON_RUN_AS_NODE', 'DSH_HOME', 'DSH_PROFILE')) {
      $value = $saved[$key]
      if ($null -eq $value) {
        Remove-Item -Path ("Env:{0}" -f $key) -ErrorAction SilentlyContinue
      } else {
        Set-Item -Path ("Env:{0}" -f $key) -Value $value
      }
    }
    if ((Split-Path $shimDir -Parent).TrimEnd('\') -eq ([IO.Path]::GetTempPath()).TrimEnd('\')) {
      Remove-Item -LiteralPath $runnerFile,(Join-Path $shimDir 'pnpm.cmd') -Force -ErrorAction SilentlyContinue
      [IO.Directory]::Delete($shimDir)
    }
  }
}

function Find-ChatPlusHost {
  $roots = @("$env:LOCALAPPDATA\Programs\DeepSeek Harness", "$env:ProgramFiles\DeepSeek Harness")
  foreach ($key in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*') {
    foreach ($row in Get-ItemProperty -Path $key -ErrorAction SilentlyContinue) {
      if ($row.DisplayName -like 'DeepSeek Harness*' -and $row.InstallLocation) { $roots += $row.InstallLocation }
    }
  }
  foreach ($drive in Get-PSDrive -PSProvider FileSystem) { $roots += Join-Path $drive.Root 'DeepSeek Harness' }
  foreach ($root in $roots) {
    if (Test-Path -LiteralPath (Join-Path $root 'DeepSeek Harness.exe')) { return $root }
  }
  return (Read-Host 'DeepSeek Harness install directory').Trim('"')
}

function Invoke-ChatPlusChange([string]$Action,[string]$InstallDir) {
  if ($InstallDir) { $env:DSH_CHAT_PLUS_INSTALL_DIR = (Resolve-Path -LiteralPath $InstallDir).Path }
  $layout = Get-ChatPlusLayout
  Assert-ChatPlusProfile $layout
  $root = Split-Path -Parent $PSScriptRoot
  $tool = Join-Path $PSScriptRoot 'profile.mjs'
  $baseArgs = @($tool,$layout.InstallDir,$layout.DshHome,$layout.ProfileName,$layout.ProfileDir,$root)
  $result = & $layout.Node @baseArgs $Action
  if ($LASTEXITCODE -ne 0) { throw 'Preflight failed. Close DSH and check the profile and version.' }
  $plan = $result | ConvertFrom-Json
  if ($plan.command -eq 'noop') { Write-Host 'Already in the requested state.'; return }
  if ($plan.command -eq 'add') {
    $code = Invoke-ChatPlusCli $layout @('add', $plan.target)
  } else {
    $code = Invoke-ChatPlusCli $layout @('remove','dsh-chat-plus')
  }
  if ($code -ne 0) { throw 'DSH CLI failed. Check your profile before retrying or running restore.ps1.' }
  & $layout.Node @baseArgs 'verify'
  if ($LASTEXITCODE -ne 0) { throw 'Post-install verification failed. Do not launch DSH until reviewed.' }
  Write-Host 'Restart DSH. Local data remains under DSH_HOME\chat-plus. Retain it for recovery.'
}
