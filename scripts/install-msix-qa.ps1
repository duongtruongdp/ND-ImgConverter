[CmdletBinding()]
param(
  [string] $PackagePath,
  [string] $ExpectedSha256,
  [string] $ExpectedIdentity = 'AndyTruong.NDMediaFlow',
  [string] $ExpectedPublisher = 'CN=E7576A38-B2A5-46E9-9F8B-051B9019A21E',
  [string] $ExpectedVersion = '0.9.2.0',
  [string] $ExpectedArchitecture = 'x64',
  [string] $CertificateThumbprint,
  [string] $SignToolPath,
  [string] $SessionRoot,
  [switch] $ApproveTrustAndInstall,
  [switch] $PrepareOnly,
  [switch] $Cleanup,
  [switch] $Resume,
  [switch] $ImportMachineTrust,
  [string] $CertificatePath,
  [switch] $StartMenuDiagnostic,
  [switch] $CleanupLegacyCurrentUserTrust
)

$ErrorActionPreference = 'Stop'
$scriptFile = $PSCommandPath
if (-not $SessionRoot) {
  $SessionRoot = Join-Path $env:TEMP 'nd-mediaflow-msix-qa'
}

function Normalize-Thumbprint {
  param([string] $Value)
  if (-not $Value) { return '' }
  return ($Value -replace '\s', '').ToUpperInvariant()
}

function Test-IsAdministrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Quote-ProcessArgument {
  param([string] $Value)
  if ($null -eq $Value) { return '""' }
  return '"' + $Value.Replace('"', '\"') + '"'
}

function Assert-Sha256 {
  param([string] $Value, [string] $Label)
  if ($Value -notmatch '^[0-9a-fA-F]{64}$') {
    throw "$Label must be a 64-character SHA-256 value."
  }
  return $Value.ToLowerInvariant()
}

function Resolve-ScriptDirectory {
  return $PSScriptRoot
}

function Resolve-PackageAndChecksum {
  param(
    [string] $Root,
    [string] $RequestedPackage,
    [string] $RequestedSha256
  )

  if ($RequestedPackage) {
    $resolved = Resolve-Path -LiteralPath $RequestedPackage -ErrorAction Stop
    $package = Get-Item -LiteralPath $resolved.Path
  } else {
    $packages = @(Get-ChildItem -LiteralPath $Root -Filter '*.msix' -File)
    if ($packages.Count -ne 1) {
      throw "Expected exactly one MSIX in '$Root'; found $($packages.Count). Specify -PackagePath explicitly."
    }
    $package = $packages[0]
  }

  if (-not $package -or -not (Test-Path -LiteralPath $package.FullName -PathType Leaf)) {
    throw "MSIX package not found: $RequestedPackage"
  }

  $checksum = $RequestedSha256
  $sumFile = Join-Path (Split-Path -Parent $package.FullName) 'SHA256SUMS'
  if (-not $checksum) {
    if (-not (Test-Path -LiteralPath $sumFile -PathType Leaf)) {
      throw "SHA256SUMS was not found beside '$($package.Name)'. Specify -ExpectedSha256 explicitly."
    }

    $entries = @()
    foreach ($line in Get-Content -LiteralPath $sumFile) {
      if ($line -match '^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$') {
        $entries += [pscustomobject]@{
          Hash = $matches[1].ToLowerInvariant()
          Name = [IO.Path]::GetFileName($matches[2].Trim())
        }
      }
    }

    $matchesForPackage = @($entries | Where-Object { $_.Name -ieq $package.Name })
    if ($matchesForPackage.Count -ne 1) {
      throw "Expected exactly one SHA256SUMS entry for '$($package.Name)'; found $($matchesForPackage.Count)."
    }
    $checksum = $matchesForPackage[0].Hash
  }

  return [pscustomobject]@{
    Package = $package
    ExpectedSha256 = Assert-Sha256 $checksum 'ExpectedSha256'
    ChecksumFile = $sumFile
  }
}

function Read-AppxManifestFromPackage {
  param([string] $Path)

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem

  $archive = [IO.Compression.ZipFile]::OpenRead($Path)
  try {
    $entries = @($archive.Entries | Where-Object { $_.FullName -eq 'AppxManifest.xml' })
    if ($entries.Count -ne 1) {
      throw "Expected exactly one AppxManifest.xml in '$Path'; found $($entries.Count)."
    }

    $reader = New-Object IO.StreamReader($entries[0].Open())
    try {
      $text = $reader.ReadToEnd()
    } finally {
      $reader.Dispose()
    }
  } finally {
    $archive.Dispose()
  }

  $xml = New-Object System.Xml.XmlDocument
  $xml.XmlResolver = $null
  $xml.LoadXml($text)
  $root = $xml.DocumentElement
  if ($null -eq $root -or $root.LocalName -ne 'Package') {
    throw 'AppxManifest.xml does not have a Package root element.'
  }

  $identity = $root.SelectSingleNode('./*[local-name()="Identity"]')
  if ($null -eq $identity) { throw 'AppxManifest.xml is missing Identity.' }

  foreach ($attribute in @('Name', 'Publisher', 'Version', 'ProcessorArchitecture')) {
    if (-not $identity.HasAttribute($attribute) -or -not $identity.GetAttribute($attribute)) {
      throw "AppxManifest.xml Identity is missing $attribute."
    }
  }

  return [pscustomobject]@{
    Xml = $xml
    Name = $identity.GetAttribute('Name')
    Publisher = $identity.GetAttribute('Publisher')
    Version = $identity.GetAttribute('Version')
    Architecture = $identity.GetAttribute('ProcessorArchitecture')
  }
}

function Resolve-SignTool {
  param([string] $RequestedPath)

  if ($RequestedPath) {
    $resolved = Resolve-Path -LiteralPath $RequestedPath -ErrorAction Stop
    if ((Split-Path -Leaf $resolved.Path) -ine 'signtool.exe' -or
        -not (Test-Path -LiteralPath $resolved.Path -PathType Leaf)) {
      throw "SignToolPath is not a valid signtool.exe: $RequestedPath"
    }
    return $resolved.Path
  }

  $roots = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'),
    (Join-Path $env:ProgramFiles 'Windows Kits\10\bin')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) }

  $candidates = @(Get-ChildItem -LiteralPath $roots -Filter signtool.exe -File -Recurse -ErrorAction SilentlyContinue)
  if ([Environment]::Is64BitOperatingSystem) {
    $x64 = @($candidates | Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' })
    if ($x64.Count -gt 0) {
      return ($x64 | Sort-Object FullName -Descending | Select-Object -First 1).FullName
    }
    throw 'No x64 SignTool.exe was found in the installed Windows SDK. Install the Windows SDK or pass -SignToolPath.'
  }

  if ($candidates.Count -gt 0) {
    return ($candidates | Sort-Object FullName -Descending | Select-Object -First 1).FullName
  }
  throw 'SignTool.exe was not found in the installed Windows SDK. Install the Windows SDK or pass -SignToolPath.'
}

function Get-CodeSigningCertificateAssessment {
  param(
    [System.Security.Cryptography.X509Certificates.X509Certificate2] $Certificate,
    [string] $Publisher
  )

  $now = Get-Date
  $reasons = @()
  $subjectMatches = $null -ne $Certificate -and $Certificate.Subject -eq $Publisher
  $hasPrivateKey = $null -ne $Certificate -and $Certificate.HasPrivateKey
  $validNow = $false
  if ($null -ne $Certificate) {
    $validNow = $Certificate.NotBefore -le $now -and $Certificate.NotAfter -ge $now
  }

  $keyUsageExtension = $null
  $ekuExtension = $null
  if ($null -ne $Certificate) {
    foreach ($extension in $Certificate.Extensions) {
      if ($extension.Oid.Value -eq '2.5.29.15') { $keyUsageExtension = $extension }
      if ($extension.Oid.Value -eq '2.5.29.37') { $ekuExtension = $extension }
    }
  }

  $hasDigitalSignature = $false
  $keyUsageText = 'missing'
  if ($null -ne $keyUsageExtension) {
    try {
      $typedKeyUsage = New-Object System.Security.Cryptography.X509Certificates.X509KeyUsageExtension -ArgumentList @($keyUsageExtension, $false)
      $keyUsageText = [string]$typedKeyUsage.KeyUsages
      $hasDigitalSignature = ($typedKeyUsage.KeyUsages -band [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature) -eq [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature
    } catch {
      $keyUsageText = "parse error: $($_.Exception.Message)"
    }
  }

  $hasCodeSigningEku = $false
  $ekuOids = @()
  $ekuText = 'missing'
  if ($null -ne $ekuExtension) {
    try {
      $typedEku = New-Object System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension -ArgumentList @($ekuExtension, $false)
      $ekuOids = @($typedEku.EnhancedKeyUsages | ForEach-Object { $_.Value })
      if ($ekuOids.Count -gt 0) { $ekuText = $ekuOids -join ', ' }
      $hasCodeSigningEku = @($ekuOids | Where-Object { $_ -eq '1.3.6.1.5.5.7.3.3' }).Count -gt 0
    } catch {
      $ekuText = "parse error: $($_.Exception.Message)"
    }
  }

  if (-not $subjectMatches) { $reasons += 'publisher subject mismatch' }
  if (-not $hasPrivateKey) { $reasons += 'private key unavailable' }
  if (-not $validNow) { $reasons += 'outside validity period' }
  if (-not $hasDigitalSignature) { $reasons += 'Digital Signature key usage missing' }
  if (-not $hasCodeSigningEku) { $reasons += 'Code Signing EKU missing' }

  return [pscustomobject]@{
    Eligible = $reasons.Count -eq 0
    Thumbprint = if ($null -ne $Certificate) { Normalize-Thumbprint $Certificate.Thumbprint } else { '' }
    Subject = if ($null -ne $Certificate) { $Certificate.Subject } else { '<unavailable>' }
    HasPrivateKey = $hasPrivateKey
    ValidNow = $validNow
    CurrentTime = $now
    KeyUsage = $keyUsageText
    HasDigitalSignature = $hasDigitalSignature
    EkuOids = $ekuOids
    Eku = $ekuText
    Reasons = $reasons
  }
}

function Write-CertificateAssessment {
  param([object] $Assessment)
  $reasonText = if ($Assessment.Reasons.Count -gt 0) { $Assessment.Reasons -join '; ' } else { 'none' }
  $result = if ($Assessment.Eligible) { 'ELIGIBLE' } else { 'REJECTED' }
  Write-Host ("Certificate {0}: Subject='{1}'; PrivateKey={2}; ValidNow={3}; CurrentTime='{4}'; KeyUsage='{5}'; DigitalSignature={6}; CodeSigningEku='{7}'; Result={8}; Reasons='{9}'" -f `
    $Assessment.Thumbprint, $Assessment.Subject, $Assessment.HasPrivateKey, $Assessment.ValidNow, $Assessment.CurrentTime.ToString('o'), $Assessment.KeyUsage, $Assessment.HasDigitalSignature, $Assessment.Eku, $result, $reasonText)
}

function Resolve-CodeSigningCertificate {
  param([string] $RequestedThumbprint, [string] $Publisher)

  $certificates = @(Get-ChildItem -Path Cert:\CurrentUser\My -ErrorAction Stop)
  $assessments = @()
  foreach ($certificate in $certificates) {
    $assessment = Get-CodeSigningCertificateAssessment $certificate $Publisher
    Write-CertificateAssessment $assessment
    $assessments += [pscustomobject]@{ Certificate = $certificate; Assessment = $assessment }
  }

  if ($RequestedThumbprint) {
    $thumbprint = Normalize-Thumbprint $RequestedThumbprint
    $selected = @($assessments | Where-Object { $_.Assessment.Thumbprint -eq $thumbprint })
    if ($selected.Count -ne 1) { throw "Certificate $thumbprint was not found in CurrentUser\My." }
    if (-not $selected[0].Assessment.Eligible) {
      throw "Certificate $thumbprint is not eligible: $($selected[0].Assessment.Reasons -join '; ')."
    }
    return $selected[0].Certificate
  }

  $eligible = @($assessments | Where-Object { $_.Assessment.Eligible })
  if ($eligible.Count -eq 0) {
    throw "No eligible CurrentUser\My code-signing certificate with subject '$Publisher' and a private key was found. See the per-certificate diagnostics above."
  }
  if ($eligible.Count -gt 1) {
    $choices = ($eligible | ForEach-Object { "$(Normalize-Thumbprint $_.Certificate.Thumbprint) ($($_.Certificate.NotAfter.ToString('yyyy-MM-dd')))" }) -join ', '
    throw "Multiple eligible code-signing certificates were found: $choices. Re-run with -CertificateThumbprint."
  }
  return $eligible[0].Certificate
}

function Get-TrustedCertificate {
  param(
    [string] $Thumbprint,
    [ValidateSet('CurrentUser', 'LocalMachine')]
    [string] $Store = 'LocalMachine'
  )
  $normalized = Normalize-Thumbprint $Thumbprint
  $storePath = "Cert:\$Store\TrustedPeople"
  return @(Get-ChildItem -Path $storePath -ErrorAction SilentlyContinue |
    Where-Object { (Normalize-Thumbprint $_.Thumbprint) -eq $normalized }) | Select-Object -First 1
}

function Import-MachineTrustedCertificate {
  param(
    [string] $CertificateFile,
    [string] $Thumbprint,
    [string] $Publisher
  )

  if (-not (Test-IsAdministrator)) {
    throw 'Administrator privileges are required only to import the public QA certificate into LocalMachine\TrustedPeople.'
  }
  if (-not (Test-Path -LiteralPath $CertificateFile -PathType Leaf)) {
    throw "Public certificate file was not found: $CertificateFile"
  }

  $expectedThumbprint = Normalize-Thumbprint $Thumbprint
  $publicCertificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($CertificateFile)
  $assessment = Get-CodeSigningCertificateAssessment $publicCertificate $Publisher
  if (-not $assessment.Eligible -or $assessment.Thumbprint -ne $expectedThumbprint) {
    throw "The public certificate does not match the approved publisher/thumbprint or code-signing requirements."
  }

  $existing = Get-TrustedCertificate $expectedThumbprint 'LocalMachine'
  if ($null -eq $existing) {
    Import-Certificate -FilePath $CertificateFile -CertStoreLocation Cert:\LocalMachine\TrustedPeople -ErrorAction Stop | Out-Null
  }

  $verified = Get-TrustedCertificate $expectedThumbprint 'LocalMachine'
  if ($null -eq $verified) {
    throw 'The certificate was not found in LocalMachine\TrustedPeople after import.'
  }
  return $verified
}

function Invoke-ElevatedMachineTrustImport {
  param(
    [string] $CertificateFile,
    [string] $Thumbprint,
    [string] $Publisher
  )

  if (Test-IsAdministrator) {
    Import-MachineTrustedCertificate $CertificateFile $Thumbprint $Publisher | Out-Null
    return
  }

  Write-Host 'Administrator approval is required for the narrowly scoped LocalMachine\TrustedPeople import.'
  $approval = Read-Host 'Type ADMIN to open one elevated PowerShell process for this public-certificate import, or CANCEL'
  if ($approval -cne 'ADMIN') { throw 'Administrator elevation was not approved; no trust-store change was attempted.' }

  $powershell = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
  if (-not (Test-Path -LiteralPath $powershell -PathType Leaf)) {
    throw "Windows PowerShell 5.1 was not found at '$powershell'."
  }
  $scriptPath = (Resolve-Path -LiteralPath $scriptFile -ErrorAction Stop).Path
  $arguments = @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', $scriptPath,
    '-ImportMachineTrust',
    '-CertificatePath', $CertificateFile,
    '-CertificateThumbprint', $Thumbprint,
    '-ExpectedPublisher', $Publisher
  ) | ForEach-Object { Quote-ProcessArgument ([string]$_) }
  $process = Start-Process -FilePath $powershell -Verb RunAs -Wait -PassThru -ArgumentList ($arguments -join ' ')
  if ($process.ExitCode -ne 0) {
    throw "The elevated LocalMachine\TrustedPeople import failed with exit code $($process.ExitCode)."
  }
}

function Invoke-StartMenuDiagnostic {
  param([string] $Identity)

  $packages = @(Get-AppxPackage -Name $Identity -ErrorAction Stop)
  if ($packages.Count -eq 0) { throw "Installed package '$Identity' was not found for Start Menu diagnosis." }
  if ($packages.Count -gt 1) { throw "Multiple installed packages named '$Identity' were found; diagnosis is ambiguous." }
  $package = $packages[0]
  $manifestPath = Join-Path $package.InstallLocation 'AppxManifest.xml'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Installed AppxManifest.xml was not found: $manifestPath" }
  $xml = New-Object System.Xml.XmlDocument
  $xml.XmlResolver = $null
  $xml.Load($manifestPath)
  $application = $xml.SelectSingleNode('/*[local-name()="Package"]/*[local-name()="Applications"]/*[local-name()="Application"]')
  if ($null -eq $application) { throw 'The installed manifest has no Application entry.' }
  $applicationId = $application.GetAttribute('Id')
  if (-not $applicationId) { throw 'The installed manifest Application entry has no Id.' }
  $aumid = "$($package.PackageFamilyName)!$applicationId"
  $startApps = @(Get-StartApps | Where-Object { $_.AppID -eq $aumid })
  [pscustomobject]@{
    Name = $package.Name
    PackageFullName = $package.PackageFullName
    PackageFamilyName = $package.PackageFamilyName
    InstallLocation = $package.InstallLocation
    ApplicationId = $applicationId
    AUMID = $aumid
    StartMenuMatches = $startApps.Count
    StartMenuEntries = $startApps
  } | Format-List
}

function Invoke-NativeTool {
  param([string] $Executable, [string[]] $Arguments, [string] $Description)
  & $Executable @Arguments
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    throw "$Description failed with native exit code $exitCode."
  }
}

function Save-SessionState {
  param([hashtable] $State)
  New-Item -ItemType Directory -Force -Path $SessionRoot | Out-Null
  $State | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $SessionRoot 'session.json') -Encoding UTF8
}

function Invoke-Cleanup {
  $statePath = Join-Path $SessionRoot 'session.json'
  if (-not (Test-Path -LiteralPath $statePath -PathType Leaf)) {
    throw "No session state was found at '$statePath'. Nothing was removed."
  }
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  Write-Host "Session package identity: $($state.Identity)"
  Write-Host "Session package: $($state.PackageFullName)"
  $trustStore = if ($state.TrustStore) { [string]$state.TrustStore } else { 'Unknown (legacy R2 session)' }
  Write-Host "Trust store recorded by session: $trustStore"
  if ($trustStore -eq 'Unknown (legacy R2 session)' -and $state.TrustAdded -and -not $CleanupLegacyCurrentUserTrust) {
    throw 'This is a legacy R2 session without a recorded trust-store boundary. Re-run with -CleanupLegacyCurrentUserTrust only after verifying that the old session created the exact certificate entries in CurrentUser\TrustedPeople and LocalMachine\TrustedPeople.'
  }
  $answer = Read-Host 'Type CLEANUP to remove only this session package, temporary files, and session-created trust'
  if ($answer -cne 'CLEANUP') { throw 'Cleanup cancelled; no changes were made.' }

  if (($trustStore -eq 'LocalMachine\TrustedPeople' -or $trustStore -eq 'Unknown (legacy R2 session)') -and -not (Test-IsAdministrator)) {
    throw 'Cleanup of the session-created LocalMachine\TrustedPeople entry requires an elevated PowerShell window. No package or file was removed.'
  }

  if ($state.PackageFullName) {
    $installed = @(Get-AppxPackage -PackageTypeFilter Main -ErrorAction SilentlyContinue |
      Where-Object { $_.PackageFullName -eq $state.PackageFullName })
    foreach ($package in $installed) {
      Remove-AppxPackage -Package $package.PackageFullName -ErrorAction Stop
      Write-Host "Removed session-owned package: $($package.PackageFullName)"
    }
  }

  if ($state.TrustAdded -and $state.CertificateThumbprint) {
    $cleanupStores = if ($trustStore -eq 'LocalMachine\TrustedPeople') { @('LocalMachine') } elseif ($trustStore -eq 'CurrentUser\TrustedPeople') { @('CurrentUser') } elseif ($CleanupLegacyCurrentUserTrust) { @('CurrentUser', 'LocalMachine') } else { @() }
    foreach ($cleanupStore in $cleanupStores) {
      $trustedPath = "Cert:\$cleanupStore\TrustedPeople\$(Normalize-Thumbprint $state.CertificateThumbprint)"
      if (Test-Path -LiteralPath $trustedPath) {
        Remove-Item -LiteralPath $trustedPath -Force -ErrorAction Stop
        Write-Host "Removed session-created trust entry: $trustedPath"
      }
    }
  }

  Remove-Item -LiteralPath $SessionRoot -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host 'Removed session-owned QA files. The original MSIX and checksum files were preserved.'
}

$scriptRoot = Resolve-ScriptDirectory

if ($ImportMachineTrust) {
  if (-not $CertificatePath) { throw '-CertificatePath is required with -ImportMachineTrust.' }
  $publicCertificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($CertificatePath)
  $assessment = Get-CodeSigningCertificateAssessment $publicCertificate $ExpectedPublisher
  Write-CertificateAssessment $assessment
  if (-not $assessment.Eligible -or $assessment.Thumbprint -ne (Normalize-Thumbprint $CertificateThumbprint)) {
    throw 'The elevated trust-import certificate failed the exact publisher, thumbprint, and code-signing validation.'
  }
  Import-MachineTrustedCertificate $CertificatePath $CertificateThumbprint $ExpectedPublisher | Out-Null
  Write-Host 'Verified public certificate in Cert:\LocalMachine\TrustedPeople.'
  exit 0
}

if ($StartMenuDiagnostic) {
  Invoke-StartMenuDiagnostic $ExpectedIdentity
  exit 0
}

if ($Cleanup) {
  Invoke-Cleanup
  exit 0
}

$resolved = Resolve-PackageAndChecksum $scriptRoot $PackagePath $ExpectedSha256
$package = $resolved.Package
$expectedHash = $resolved.ExpectedSha256
$actualHash = (Get-FileHash -LiteralPath $package.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -ne $expectedHash) {
  throw "MSIX checksum mismatch. Expected $expectedHash, got $actualHash."
}

$manifestInfo = Read-AppxManifestFromPackage $package.FullName
if ($manifestInfo.Name -ne $ExpectedIdentity) {
  throw "Package identity mismatch. Expected $ExpectedIdentity, got $($manifestInfo.Name)."
}
if ($manifestInfo.Publisher -ne $ExpectedPublisher) {
  throw "Package publisher mismatch. Expected $ExpectedPublisher, got $($manifestInfo.Publisher)."
}
if ($manifestInfo.Version -ne $ExpectedVersion) {
  throw "Package version mismatch. Expected $ExpectedVersion, got $($manifestInfo.Version)."
}
if ($manifestInfo.Architecture -ne $ExpectedArchitecture) {
  throw "Package architecture mismatch. Expected $ExpectedArchitecture, got $($manifestInfo.Architecture)."
}

$signTool = Resolve-SignTool $SignToolPath
$certificate = Resolve-CodeSigningCertificate $CertificateThumbprint $ExpectedPublisher
$certificateThumbprint = Normalize-Thumbprint $certificate.Thumbprint

if ((Test-Path -LiteralPath $SessionRoot) -and -not $Resume) {
  throw "Session directory already exists: $SessionRoot. Run with -Cleanup first or choose -SessionRoot."
}
$statePath = Join-Path $SessionRoot 'session.json'
$resuming = Test-Path -LiteralPath $statePath -PathType Leaf
if ($resuming) {
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  if ($state.Identity -ne $manifestInfo.Name -or $state.OriginalSha256 -ne $actualHash -or
      (Normalize-Thumbprint $state.CertificateThumbprint) -ne $certificateThumbprint) {
    throw 'Existing session state does not match the verified package or certificate. Choose a new -SessionRoot.'
  }
  $signedPackage = [string]$state.SignedPackage
  if (-not (Test-Path -LiteralPath $signedPackage -PathType Leaf)) {
    throw "Existing session signed package is missing: $signedPackage. No automatic re-signing was attempted."
  }
} else {
  New-Item -ItemType Directory -Force -Path $SessionRoot | Out-Null
  $signedPackage = Join-Path $SessionRoot $package.Name
  Copy-Item -LiteralPath $package.FullName -Destination $signedPackage -Force
  $state = @{
    Identity = $manifestInfo.Name
    Publisher = $manifestInfo.Publisher
    Version = $manifestInfo.Version
    Architecture = $manifestInfo.Architecture
    OriginalPackage = $package.FullName
    OriginalSha256 = $actualHash
    SignedPackage = $signedPackage
    CertificateThumbprint = $certificateThumbprint
    CertificateSubject = $certificate.Subject
    PackageFullName = ''
    TrustStore = 'LocalMachine\TrustedPeople'
    TrustAdded = $false
    TrustExisting = $false
  }
  Save-SessionState $state
}

Write-Host "Package identity: $($manifestInfo.Name)"
Write-Host "Package publisher: $($manifestInfo.Publisher)"
Write-Host "Package version: $($manifestInfo.Version)"
Write-Host "Package architecture: $($manifestInfo.Architecture)"
Write-Host "Original package SHA-256: $actualHash"
Write-Host "Certificate subject: $($certificate.Subject)"
Write-Host "Certificate thumbprint: $certificateThumbprint"
Write-Host "Certificate validity: $($certificate.NotBefore) through $($certificate.NotAfter)"
Write-Host "SignTool: $signTool"
Write-Host 'Trust store: Cert:\LocalMachine\TrustedPeople'
if ($PrepareOnly) {
  Write-Host 'Intended installation action: none; prepare and verify a separate signed QA copy only.'
} else {
  Write-Host 'Intended installation action: install the separate signed QA copy after interactive approval.'
}
if ($ApproveTrustAndInstall) {
  Write-Host 'The -ApproveTrustAndInstall switch was supplied; interactive confirmation is still required.'
}
Write-Host 'The original unsigned MSIX will not be modified.'

if (-not $resuming) {
  Invoke-NativeTool $signTool @('sign', '/fd', 'SHA256', '/sha1', $certificateThumbprint, $signedPackage) 'SignTool signing'
} else {
  Write-Host "Resuming existing signed QA copy: $signedPackage"
}

$trustedCertificate = Get-TrustedCertificate $certificateThumbprint 'LocalMachine'
if ($null -eq $trustedCertificate) {
  Write-Host 'The selected certificate is not present in Cert:\LocalMachine\TrustedPeople.'
  Write-Host 'Only the public certificate will be imported; Trusted Root Certification Authorities is never used.'
  $trustApproval = Read-Host 'Type TRUST to approve LocalMachine\TrustedPeople import, or CANCEL'
  if ($trustApproval -cne 'TRUST') { throw 'Machine-level trust approval was not granted; no trust-store change or installation occurred.' }

  $certificateFile = Join-Path $SessionRoot 'qa-certificate.cer'
  if (-not (Test-Path -LiteralPath $certificateFile -PathType Leaf)) {
    Export-Certificate -Cert $certificate -FilePath $certificateFile -Type CERT -Force | Out-Null
  }
  Invoke-ElevatedMachineTrustImport $certificateFile $certificateThumbprint $ExpectedPublisher
  $state.TrustAdded = $true
  Save-SessionState $state
  $trustedCertificate = Get-TrustedCertificate $certificateThumbprint 'LocalMachine'
  if ($null -eq $trustedCertificate) { throw 'LocalMachine\TrustedPeople verification failed after the approved import.' }
  Write-Host 'Verified the public certificate in Cert:\LocalMachine\TrustedPeople.'
} else {
  $state.TrustExisting = $true
  Save-SessionState $state
  Write-Host 'The selected certificate is already trusted in Cert:\LocalMachine\TrustedPeople.'
}

Invoke-NativeTool $signTool @('verify', '/pa', '/all', $signedPackage) 'SignTool verification'

if ($PrepareOnly) {
  Write-Host "Signed QA copy prepared at: $signedPackage"
  Write-Host 'Installation was intentionally deferred. Run without -PrepareOnly for the interactive trust/install flow.'
  exit 0
}

$existing = @(Get-AppxPackage -Name $manifestInfo.Name -ErrorAction SilentlyContinue)
if ($existing.Count -gt 0) {
  throw "An existing package with identity '$($manifestInfo.Name)' is installed. Refusing to replace it; preserve the existing installation and remove it only through an explicitly approved process."
}

$installApproval = Read-Host 'Type INSTALL to install the verified signed QA copy, or CANCEL'
if ($installApproval -cne 'INSTALL') { throw 'Installation cancelled; the signed QA copy and session state were preserved.' }

try {
  Add-AppxPackage -Path $signedPackage -ErrorAction Stop
} catch {
  throw "Add-AppxPackage failed: $($_.Exception.Message) No elevation or security bypass was attempted; the session state remains available for -Cleanup."
}
$installed = @(Get-AppxPackage -Name $manifestInfo.Name -ErrorAction SilentlyContinue |
  Sort-Object InstallDate -Descending)
if ($installed.Count -lt 1) { throw "Installed package was not found: $($manifestInfo.Name)" }
$installedPackage = $installed[0]
if ($installedPackage.Name -ne $manifestInfo.Name -or
    $installedPackage.Publisher -ne $manifestInfo.Publisher -or
    $installedPackage.Version.ToString() -ne $manifestInfo.Version -or
    $installedPackage.Architecture.ToString() -ne $manifestInfo.Architecture) {
  throw 'Installed package identity, publisher, version, or architecture did not match the verified manifest.'
}

$state.PackageFullName = $installedPackage.PackageFullName
Save-SessionState $state
Write-Host "Installed package: $($installedPackage.PackageFullName)"
Write-Host "Installed identity: $($installedPackage.Name)"
Write-Host "Installed version: $($installedPackage.Version)"
Write-Host 'Session cleanup: .\install-msix-qa.ps1 -Cleanup'
