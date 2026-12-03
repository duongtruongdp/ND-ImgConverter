# ND Image Converter v0.9.2 — installation guide

## macOS

1. Download the package for Apple Silicon or Intel and verify `SHA256SUMS.txt`.
2. Open the DMG and drag **ND Image Converter** to `/Applications`.
3. If macOS asks for confirmation because the package is not Developer ID
   notarized, use Finder's **Open** action only after checking the checksum.

## Windows

1. Download the Windows x64 package and verify `SHA256SUMS.txt`.
2. Run the NSIS installer and review the installation directory.
3. If SmartScreen shows a warning, do not disable SmartScreen globally. Verify
   the checksum and publisher details before deciding whether to continue.

The app includes its approved media engines. No separate FFmpeg, yt-dlp or
gallery-dl installation is required. Media Engine updates are verified and
require user initiation; a failed update keeps the previous working runtime.

## Optional Homebrew distribution

The shared `duongtruongdp/tap` Cask is not published yet. After the official
Stable GitHub release assets and Cask are available, macOS users may use:

```bash
brew install --cask duongtruongdp/tap/nd-image-converter
brew upgrade --cask nd-image-converter
brew uninstall --cask nd-image-converter
```

Homebrew is optional, selects the native Apple Silicon or Intel package, and
does not update Media Engines. It does not bypass Gatekeeper or notarization
requirements. Ordinary uninstall does not remove user-created media or app
data; no destructive `zap` cleanup is part of this procedure.

For source and license terms, see `LICENSE`, `LICENSE-GUIDE.txt` and
`THIRD-PARTY-NOTICES.txt`.
