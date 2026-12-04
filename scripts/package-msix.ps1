[CmdletBinding()]
param(
  [string]$Executable,
  [string]$PackageVersion,
  [string]$MinimumWindowsVersion,
  [string]$Output,
  [string]$MakeAppxPath,
  [string]$Staging = "$env:RUNNER_TEMP\nd-mediaflow-msix"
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

if (-not $Executable -or -not $PackageVersion -or -not $MinimumWindowsVersion -or -not $Output) {
  throw 'Executable, PackageVersion, MinimumWindowsVersion and Output are required.'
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
$manifestPath = Join-Path $Staging 'AppxManifest.xml'
Set-Content -Path $manifestPath -Value $manifest -Encoding utf8
$manifestXml = New-Object System.Xml.XmlDocument
$manifestXml.Load($manifestPath)
$manifestNs = New-Object System.Xml.XmlNamespaceManager($manifestXml.NameTable)
$manifestNs.AddNamespace('a', 'http://schemas.microsoft.com/appx/manifest/foundation/windows10')
$manifestNs.AddNamespace('uap', 'http://schemas.microsoft.com/appx/manifest/uap/windows10')
$manifestNs.AddNamespace('rescap', 'http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities')
$package = $manifestXml.DocumentElement
$capabilities = $manifestXml.SelectSingleNode('/a:Package/a:Capabilities', $manifestNs)
$applications = $manifestXml.SelectSingleNode('/a:Package/a:Applications', $manifestNs)
if ($null -eq $capabilities -or $null -eq $applications) { throw 'Rendered MSIX manifest is missing Capabilities or Applications.' }
if ($null -eq $capabilities.SelectSingleNode('following-sibling::a:Applications', $manifestNs)) { throw 'Rendered MSIX Capabilities must precede Applications.' }
if ($package.GetAttribute('IgnorableNamespaces') -notmatch '(^|\s)rescap(\s|$)') { throw 'Rendered MSIX IgnorableNamespaces must include rescap.' }
if ($null -eq $manifestXml.SelectSingleNode('/a:Package/a:Capabilities/rescap:Capability[@Name="runFullTrust"]', $manifestNs)) { throw 'Rendered MSIX manifest is missing rescap:Capability runFullTrust.' }
$application = $manifestXml.SelectSingleNode('/a:Package/a:Applications/a:Application', $manifestNs)
if ($null -eq $application -or $application.GetAttribute('EntryPoint') -ne 'Windows.FullTrustApplication') { throw 'Rendered MSIX application must use Windows.FullTrustApplication.' }
$visualElements = $manifestXml.SelectSingleNode('/a:Package/a:Applications/a:Application/uap:VisualElements', $manifestNs)
if ($null -eq $visualElements) { throw 'Rendered MSIX manifest is missing uap:VisualElements.' }
foreach ($attribute in @('DisplayName', 'Description', 'BackgroundColor', 'Square44x44Logo', 'Square150x150Logo')) {
  if (-not $visualElements.HasAttribute($attribute)) { throw "Rendered MSIX manifest is missing visual-elements attribute: $attribute" }
}
if ($visualElements.GetAttribute('BackgroundColor') -ne 'transparent') { throw 'Rendered MSIX manifest BackgroundColor must remain transparent.' }
foreach ($attribute in @('Square44x44Logo', 'Square150x150Logo')) {
  $relativeAsset = $visualElements.GetAttribute($attribute) -replace '\\', [IO.Path]::DirectorySeparatorChar
  $assetPath = Join-Path $Staging $relativeAsset
  if (-not (Test-Path -LiteralPath $assetPath -PathType Leaf)) { throw "Rendered MSIX manifest asset is missing: $relativeAsset" }
}
$packageLogo = $manifestXml.SelectSingleNode('/a:Package/a:Properties/a:Logo', $manifestNs).InnerText -replace '\\', [IO.Path]::DirectorySeparatorChar
if (-not (Test-Path -LiteralPath (Join-Path $Staging $packageLogo) -PathType Leaf)) { throw "Rendered MSIX package logo is missing: $packageLogo" }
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
