[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string] $PackagePath,
  [Parameter(Mandatory = $true)]
  [string] $ExpectedSha256,
  [Parameter(Mandatory = $true)]
  [string] $ExpectedIdentity,
  [string] $CertificateThumbprint,
  [switch] $ApproveTrustAndInstall,
  [switch] $Cleanup
)

$ErrorActionPreference = 'Stop'

function Find-SignTool {
  $roots = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'),
    (Join-Path $env:ProgramFiles 'Windows Kits\10\bin')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
  $tool = Get-ChildItem -LiteralPath $roots -Filter signtool.exe -File -Recurse -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1
  if ($tool) { return $tool.FullName }
  return $null
}

if (-not (Test-Path -LiteralPath $PackagePath -PathType Leaf)) {
  throw "MSIX package not found: $PackagePath"
}
$expected = $ExpectedSha256.ToLowerInvariant()
$actual = (Get-FileHash -LiteralPath $PackagePath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actual -ne $expected) { throw "MSIX checksum mismatch. Expected $expected, got $actual." }

$manifest = Get-AppxPackageManifest -PackagePath $PackagePath
$identity = $manifest.Package.Identity.Name
if ($identity -ne $ExpectedIdentity) { throw "Package identity mismatch. Expected $ExpectedIdentity, got $identity." }
Write-Host "Verified package identity: $identity"
Write-Host "Verified SHA-256: $actual"

$signTool = Find-SignTool
if (-not $signTool) {
  Write-Warning 'SignTool.exe was not found. Install the Windows SDK or provide a prepared QA environment.'
  exit 2
}
Write-Host "Using SignTool: $signTool"

$qaRoot = Join-Path $env:TEMP 'nd-mediaflow-msix-qa'
$signedPackage = Join-Path $qaRoot (Split-Path -Leaf $PackagePath)
New-Item -ItemType Directory -Force -Path $qaRoot | Out-Null
Copy-Item -LiteralPath $PackagePath -Destination $signedPackage -Force

if (-not $CertificateThumbprint) {
  $certificate = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert |
    Where-Object { $_.HasPrivateKey } | Select-Object -First 1
  if ($certificate) { $CertificateThumbprint = $certificate.Thumbprint }
}
if (-not $CertificateThumbprint) {
  throw 'No existing CurrentUser code-signing certificate with a private key was found. Do not generate one in this script.'
}

& $signTool sign /fd SHA256 /sha1 $CertificateThumbprint $signedPackage
if ($LASTEXITCODE -ne 0) { throw "SignTool failed with exit code $LASTEXITCODE." }
& $signTool verify /pa /all $signedPackage
if ($LASTEXITCODE -ne 0) { throw "Signed MSIX verification failed with exit code $LASTEXITCODE." }

if (-not $ApproveTrustAndInstall) {
  Write-Host "Signed QA copy prepared at: $signedPackage"
  Write-Host 'Trust installation and Add-AppxPackage are intentionally deferred.'
  exit 0
}

Write-Warning 'Explicit approval supplied: installing the signed QA copy for this session.'
Add-AppxPackage -Path $signedPackage
$installed = Get-AppxPackage -Name $ExpectedIdentity | Sort-Object InstallDate -Descending | Select-Object -First 1
if (-not $installed) { throw "Installed package was not found: $ExpectedIdentity" }
if ($installed.Name -ne $ExpectedIdentity) { throw "Installed identity mismatch: $($installed.Name)" }
Write-Host "Installed package: $($installed.Name) $($installed.Version)"

if ($Cleanup) {
  Remove-AppxPackage -Package $installed.PackageFullName
  Remove-Item -LiteralPath $qaRoot -Recurse -Force
  Write-Host 'Removed the session-owned QA package and temporary copy.'
}
