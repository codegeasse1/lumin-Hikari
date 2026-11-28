# Usage: .\apply.ps1 C:\path\to\cloudstream-desktop-unofficial   (cloned with --recursive)
param([Parameter(Mandatory=$true)][string]$Repo)
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$d = Join-Path $Repo "desktop-app\src\main\kotlin\com\lagradost\cloudstream3\desktop\bridge"; $g = Join-Path $Repo "desktop-app\build.gradle.kts"
if (-not (Test-Path $g)) { Write-Error "Not a CloudStream Desktop repo: $Repo"; exit 1 }
New-Item -ItemType Directory -Force $d | Out-Null; Copy-Item (Join-Path $here "LumenBridgeMain.kt") $d -Force
if (-not (Select-String -Path $g -Pattern "writeBridgeArgs" -Quiet)) { Get-Content (Join-Path $here "bridge.gradle.kts.txt") | Add-Content $g }
Write-Host "Applied. Now run:  cd $Repo ; .\gradlew.bat desktop-app:writeBridgeArgs   (needs JDK 21)"
