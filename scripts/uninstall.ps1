param([string]$InstallDir='')
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Invoke-ChatPlusChange 'uninstall' $InstallDir
