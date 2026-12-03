# ND Tools Homebrew Tap — local staging

This is a local, non-published staging area for the future `duongtruongdp/tap`
repository. The remote repository did not exist when this staging area was
prepared.

The ND Image Converter Cask is intentionally template-only until the official
v0.9.2 Stable GitHub release publishes immutable ARM64 and Intel DMG assets.
Do not publish a Cask with unresolved URLs or checksums.

Generate the final Cask with:

```bash
node scripts/generate-homebrew-cask.mjs \
  --version 0.9.2 \
  --arm-url <verified-arm64-dmg-url> \
  --arm-sha256 <verified-arm64-sha256> \
  --intel-url <verified-intel-dmg-url> \
  --intel-sha256 <verified-intel-sha256> \
  --output A5-Homebrew/homebrew-tap/Casks/nd-image-converter.rb
```

Homebrew is optional. Direct GitHub distribution remains authoritative. The
application's Media Engine Updates remain independent from Homebrew.
