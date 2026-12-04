[CmdletBinding()]
param(
  [string]$Executable,
  [string]$PackageVersion,
  [string]$MinimumWindowsVersion,
  [string]$Output,
  [string]$MakeAppxPath,
  [string]$Staging = "$env:RUNNER_TEMP\nd-mediaflow-msix",
  [switch]$SmokeTest
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dist = Join-Path $repo 'dist'
$runtime = Join-Path $repo 'src-tauri\binaries'
$template = Join-Path $repo 'packaging\windows\msix\AppxManifest.xml.in'
function Resolve-MakeAppxExecutable {
  param([string]$CandidatePath)
  $path = if ($CandidatePath) {
    if (-not (Test-Path -LiteralPath $CandidatePath -PathType Leaf)) { throw "Resolved MakeAppx.exe was not found: $CandidatePath" }
    (Get-Item -LiteralPath $CandidatePath).FullName
  } else {
    $command = Get-Command MakeAppx.exe -ErrorAction SilentlyContinue
    if ($command) { $command.Source } else { $null }
  }
  if (-not $path -or -not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'MakeAppx.exe is required on the Windows packaging runner.' }
  (Get-Item -LiteralPath $path).FullName
}

$makeAppxExecutable = Resolve-MakeAppxExecutable $MakeAppxPath

function Invoke-MakeAppx {
  param([string[]]$Arguments)
  & $script:makeAppxExecutable @Arguments
  if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed with exit code $LASTEXITCODE." }
}

if ($SmokeTest) {
  $smokeRoot = Join-Path $env:RUNNER_TEMP 'nd-mediaflow-makeappx-smoke'
  $smokeOutput = Join-Path $env:RUNNER_TEMP 'ND-MediaFlow-MakeAppx-Smoke.msix'
  if (Test-Path -LiteralPath $smokeRoot) { Remove-Item -Recurse -Force $smokeRoot }
  if (Test-Path -LiteralPath $smokeOutput) { Remove-Item -Force $smokeOutput }
  New-Item -ItemType Directory -Force $smokeRoot | Out-Null
  Set-Content -LiteralPath (Join-Path $smokeRoot 'smoke.exe') -Value 'ND MediaFlow MakeAppx smoke test' -Encoding ascii
  Copy-Item (Join-Path $repo 'src-tauri\icons\StoreLogo.png') (Join-Path $smokeRoot 'StoreLogo.png')
  @'
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10">
  <Identity Name="NDMediaFlow.MakeAppxSmoke" Publisher="CN=NDMediaFlow" Version="0.0.0.1" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>ND MediaFlow MakeAppx Smoke</DisplayName>
    <PublisherDisplayName>ND MediaFlow</PublisherDisplayName>
    <Description>MakeAppx toolchain smoke test</Description>
    <Logo>StoreLogo.png</Logo>
  </Properties>
  <Resources><Resource Language="en-US" /></Resources>
  <Applications>
    <Application Id="Smoke" Executable="smoke.exe" EntryPoint="Windows.FullTrustApplication" />
  </Applications>
</Package>
'@ | Set-Content -LiteralPath (Join-Path $smokeRoot 'AppxManifest.xml') -Encoding utf8
  Invoke-MakeAppx @('pack', '/d', $smokeRoot, '/p', $smokeOutput, '/o')
  if (-not (Test-Path -LiteralPath $smokeOutput -PathType Leaf)) { throw 'MakeAppx smoke package was not produced.' }
  Remove-Item -Recurse -Force $smokeRoot
  Remove-Item -Force $smokeOutput
  Write-Output "MakeAppx smoke test passed using $makeAppxExecutable"
  exit 0
}

if (-not $Executable -or -not $PackageVersion -or -not $MinimumWindowsVersion -or -not $Output) {
  throw 'Executable, PackageVersion, MinimumWindowsVersion and Output are required unless SmokeTest is specified.'
}

if (-not (Test-Path $Executable)) { throw "Store executable not found: $Executable" }
if (-not (Test-Path $dist)) { throw 'Frontend dist directory is missing.' }
if (-not (Test-Path $runtime)) { throw 'Bundled runtime directory is missing.' }
if ($PackageVersion -notmatch '^\d+\.\d+\.\d+\.\d+$') { throw 'MSIX package version must contain four numeric parts.' }

$executablePath = (Resolve-Path -LiteralPath $Executable).Path
$peBytes = [System.IO.File]::ReadAllBytes($executablePath)
if ($peBytes.Length -lt 64) { throw "Store executable is too small to be a PE file: $executablePath" }
$peOffset = [BitConverter]::ToInt32($peBytes, 0x3c)
if ($peOffset -lt 0 -or ($peOffset + 6) -gt $peBytes.Length -or $peBytes[$peOffset] -ne 0x50 -or $peBytes[$peOffset + 1] -ne 0x45) {
  throw "Store executable is not a valid PE file: $executablePath"
}
$machine = [BitConverter]::ToUInt16($peBytes, $peOffset + 4)
if ($machine -ne 0x8664) { throw ("Store executable is not x64 (PE machine 0x{0:X4}): $executablePath" -f $machine) }

$requiredRuntime = @(
  'ffmpeg.exe',
  'ffprobe.exe',
  'yt-dlp.exe',
  'gallery-dl.exe',
  'bgutil-pot.exe',
  'yt-dlp-plugins\bgutil-ytdlp-pot-provider\yt_dlp_plugins\extractor\getpot_bgutil_cli.py'
)
foreach ($relativePath in $requiredRuntime) {
  $requiredPath = Join-Path $runtime $relativePath
  if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) { throw "Required Store runtime resource is missing: $requiredPath" }
}

if (Test-Path $Staging) { Remove-Item -Recurse -Force $Staging }
New-Item -ItemType Directory -Force $Staging | Out-Null
Copy-Item $executablePath (Join-Path $Staging (Split-Path $executablePath -Leaf))
Copy-Item $dist (Join-Path $Staging 'dist') -Recurse
Copy-Item $runtime (Join-Path $Staging 'binaries') -Recurse

$assets = Join-Path $Staging 'Assets'
New-Item -ItemType Directory -Force $assets | Out-Null
Copy-Item (Join-Path $repo 'src-tauri\icons\StoreLogo.png') (Join-Path $assets 'StoreLogo.png')
Copy-Item (Join-Path $repo 'src-tauri\icons\Square44x44Logo.png') (Join-Path $assets 'Square44x44Logo.png')
Copy-Item (Join-Path $repo 'src-tauri\icons\Square150x150Logo.png') (Join-Path $assets 'Square150x150Logo.png')

$manifest = (Get-Content $template -Raw).Replace('__PACKAGE_VERSION__', $PackageVersion).Replace('__MIN_WINDOWS_VERSION__', $MinimumWindowsVersion).Replace('__EXECUTABLE_NAME__', (Split-Path $Executable -Leaf))
Set-Content -Path (Join-Path $Staging 'AppxManifest.xml') -Value $manifest -Encoding utf8
$manifestExecutable = ([regex]::Match($manifest, 'Executable="([^"]+)"')).Groups[1].Value
if ($manifestExecutable -ne (Split-Path $executablePath -Leaf)) { throw "MSIX manifest executable does not match packaged executable: $manifestExecutable" }

$forbidden = @('DeveloperSupportSection', 'vpbank-qr', 'momo-qr', '155917962', '0934121362')
foreach ($needle in $forbidden) {
  $hit = Get-ChildItem $dist -Recurse -File | Select-String -SimpleMatch $needle -ErrorAction SilentlyContinue
  if ($hit) { throw "Store frontend contains forbidden Developer Support content: $needle" }
}

New-Item -ItemType Directory -Force (Split-Path $Output) | Out-Null
Invoke-MakeAppx @('pack', '/d', $Staging, '/p', $Output, '/o')
Write-Output "Created unsigned MSIX: $Output"
