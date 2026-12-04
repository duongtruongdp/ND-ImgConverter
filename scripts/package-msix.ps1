[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Executable,
  [Parameter(Mandatory = $true)][string]$PackageVersion,
  [Parameter(Mandatory = $true)][string]$MinimumWindowsVersion,
  [Parameter(Mandatory = $true)][string]$Output,
  [string]$MakeAppxPath,
  [string]$Staging = "$env:RUNNER_TEMP\nd-mediaflow-msix"
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dist = Join-Path $repo 'dist'
$runtime = Join-Path $repo 'src-tauri\binaries'
$template = Join-Path $repo 'packaging\windows\msix\AppxManifest.xml.in'
$makeAppx = if ($MakeAppxPath) {
  if (-not (Test-Path -LiteralPath $MakeAppxPath -PathType Leaf)) { throw "Resolved MakeAppx.exe was not found: $MakeAppxPath" }
  Get-Item -LiteralPath $MakeAppxPath
} else {
  Get-Command MakeAppx.exe -ErrorAction SilentlyContinue
}
if (-not $makeAppx) { throw 'MakeAppx.exe is required on the Windows packaging runner.' }
if (-not (Test-Path $Executable)) { throw "Store executable not found: $Executable" }
if (-not (Test-Path $dist)) { throw 'Frontend dist directory is missing.' }
if (-not (Test-Path $runtime)) { throw 'Bundled runtime directory is missing.' }
if ($PackageVersion -notmatch '^\d+\.\d+\.\d+\.\d+$') { throw 'MSIX package version must contain four numeric parts.' }

if (Test-Path $Staging) { Remove-Item -Recurse -Force $Staging }
New-Item -ItemType Directory -Force $Staging | Out-Null
Copy-Item $Executable (Join-Path $Staging (Split-Path $Executable -Leaf))
Copy-Item $dist (Join-Path $Staging 'dist') -Recurse
Copy-Item $runtime (Join-Path $Staging 'binaries') -Recurse

$assets = Join-Path $Staging 'Assets'
New-Item -ItemType Directory -Force $assets | Out-Null
Copy-Item (Join-Path $repo 'src-tauri\icons\StoreLogo.png') (Join-Path $assets 'StoreLogo.png')
Copy-Item (Join-Path $repo 'src-tauri\icons\Square44x44Logo.png') (Join-Path $assets 'Square44x44Logo.png')
Copy-Item (Join-Path $repo 'src-tauri\icons\Square150x150Logo.png') (Join-Path $assets 'Square150x150Logo.png')

$manifest = (Get-Content $template -Raw).Replace('__PACKAGE_VERSION__', $PackageVersion).Replace('__MIN_WINDOWS_VERSION__', $MinimumWindowsVersion).Replace('__EXECUTABLE_NAME__', (Split-Path $Executable -Leaf))
Set-Content -Path (Join-Path $Staging 'AppxManifest.xml') -Value $manifest -Encoding utf8

$forbidden = @('DeveloperSupportSection', 'vpbank-qr', 'momo-qr', '155917962', '0934121362')
foreach ($needle in $forbidden) {
  $hit = Get-ChildItem $dist -Recurse -File | Select-String -SimpleMatch $needle -ErrorAction SilentlyContinue
  if ($hit) { throw "Store frontend contains forbidden Developer Support content: $needle" }
}

New-Item -ItemType Directory -Force (Split-Path $Output) | Out-Null
& $makeAppx.Source pack /d $Staging /p $Output /o
if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed with exit code $LASTEXITCODE" }
Write-Output "Created unsigned MSIX: $Output"
