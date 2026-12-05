# ND MediaFlow transition and Store packaging

ND MediaFlow is the new user-facing name for ND Image Converter. The existing
technical identifiers remain unchanged for upgrade and data compatibility:

- Tauri identifier: `com.nd.imageconverter`
- Rust crate and executable identifiers: `nd-image-converter`
- Settings, queue, shortcut, and managed-engine storage keys
- Homebrew token: `nd-image-converter`
- Existing v0.9.2 release URLs and historical documentation

The display name is changed in the active Tauri configuration and frontend.
Historical v0.9.2 release notes, installation guides, artifact names, and
evidence remain unchanged.

## Dependency inventory for the future repository rename

Before renaming the GitHub repository, update and verify application updater
endpoints, GitHub Actions references, release download URLs, README badges and
source links, Homebrew Cask URLs, website/download links, installation-guide
links, and any engine infrastructure references. Production Trust endpoints,
manifest identities, and published historical assets should remain unchanged
unless separately approved.

Recommended sequence: inventory and update source URLs, rename the repository,
verify redirects are not being used as the permanent dependency, update the
Homebrew Tap and website links, run updater/link checks, then publish a new
release only after all identities and checksums are reviewed.

## Store packaging identity

The prepared MSIX template uses the owner-supplied Partner Center identity:

- Package identity: `AndyTruong.NDMediaFlow`
- Publisher: `CN=E7576A38-B2A5-46E9-9F8B-051B9019A21E`
- Publisher display name: `Andy Truong`
- Expected package family name: `AndyTruong.NDMediaFlow_cqqq3s83b7hy4`
- Architecture: x64

The package version and minimum Windows version remain explicit workflow inputs.
No Store submission, signing certificate, or Partner Center operation is
performed by the local packaging preparation.

## M6 naming and macOS v1.0.0 direction

M6 is **macOS Distribution Readiness**, not a signing-only milestone. The
v1.0.0 macOS distribution plan remains GitHub Releases for Apple Silicon and
Intel DMG/ZIP packages, with the existing Homebrew distribution retained subject
to installation and bundle-integrity verification. Developer ID signing, Apple
notarization and Mac App Store distribution are deferred and are not v1.0.0
release blockers. M6 still covers bundle and code-signature integrity, native
installation/launch, upgrade compatibility from ND Image Converter, SHA-256
verification, Homebrew compatibility and accurate bilingual Gatekeeper
instructions. No security feature should be bypassed to install an unsigned
candidate.

## M5.4C-R9 Image workspace restoration

The historical Watermark & Metadata controls were restored after an accidental
merge-conflict regression. Text and logo watermark settings are persisted and
forwarded through the typed batch-conversion contract. Watermark processing
errors now fail the affected conversion job instead of silently producing an
unwatermarked result.

When Strip Metadata is enabled, the active image pipeline explicitly
sanitizes JPEG EXIF/XMP/IPTC/comment segments, PNG descriptive metadata chunks
and WebP EXIF/XMP chunks. ICC profile chunks are preserved by the sanitizer.
Metadata preservation when stripping is disabled remains format-dependent: the
R12 adds an explicit source-container copy path for the supported JPEG, PNG and
WebP carriers. JPEG EXIF/XMP/IPTC, PNG EXIF/XMP/IPTC profile chunks, and WebP
EXIF/XMP are preserved when the source and destination container support them;
WebP has no portable IPTC carrier in this path. The application still makes no
universal EXIF/XMP/IPTC preservation claim. Transformation-dependent EXIF
orientation and dimensions are normalized before copied metadata is written.
ICC profiles are handled independently: valid source ICC data is preserved for
Preserve Source, and transformed pixels receive the corresponding output ICC
profile for JPEG, PNG and WebP.

### R10 Color Management handoff

R10 corrected the hardcoded `sRGB` payload and added a compact `Preserve Source`
/ `sRGB` selector while retaining `sRGB` as the compatible default. The decoder
now supplies embedded ICC bytes to LittleCMS, applies EXIF orientation before
pixel processing, rejects invalid profiles at the transform boundary, and
reports `Embedded ICC`, `Embedded ICC (unrecognized)`, or
`Untagged (assumed sRGB)` rather than presenting a fixed profile claim. JPEG,
PNG and WebP outputs receive the profile that describes their resulting pixels.
Display P3 and Adobe RGB remain backend-only options until independently
verified and exposed in the UI. The application does not claim professional-
grade color accuracy.

The Little CMS dependency is configured with its supported vendored `static`
feature for future distribution builds, so new packages do not require an
end-user Homebrew or developer-tool installation. The existing R9 candidate
predates this linkage correction and remains preserved as historical QA
evidence; its native linkage is not used as R10 packaging evidence.

### Verified format support matrix

| Output | Strip Metadata enabled | Strip Metadata disabled | ICC behavior |
|---|---|---|---|
| JPEG | EXIF/XMP/IPTC/comments removed | EXIF/GPS/XMP/IPTC copied for supported source-carrier data | ICC preserved/transformed |
| PNG | tEXt/zTXt/iTXt/eXIf/tIME removed | EXIF/XMP and supported IPTC profile chunk copied | ICC preserved/transformed |
| WebP | EXIF/XMP removed | EXIF/XMP copied; IPTC unsupported by the WebP carrier path | ICC preserved/transformed |
| Other supported formats | Encoder-dependent metadata output | No universal preservation claim | No portable ICC carrier asserted |

### M5.4C-R10 marketing handoff
The future v1.0.0 capture plan remains native-capture-only. Owner-provided
photography is located at `/Users/NDMacbook/Desktop/Images`; existing
development video fixtures remain the video source; and the downloader demo is
the owner-supplied YouTube reference. No media is downloaded or copied during
R10. Future public captures must remove personal paths, private metadata and
unauthorized third-party content.

### R11 closure evidence

The accepted ARM64 R10 candidate remains preserved at the external QA path
with executable SHA-256
`c003f75d36f1358b899d8b9ded29ae08fa9d9605d5be14163bcbafa84e522dda`.
The owner accepted the refined Image workspace UI 10/10, including the
Watermark & Metadata panel, sliders, position grid, Text/Logo modes,
color-space controls, Light/Dark themes and EN/VI localization. The Image
workspace is frozen pending release-blocking defects only.

A separate R11 QA copy was ad-hoc signed after the linker-signed executable
was found to have no outer application resource seal. Nested engine binaries
were verified individually before signing the main executable and outer app
bundle. The corrected QA copy passes
`codesign --verify --deep --strict --verbose=4`; this is integrity evidence
only and does not provide Developer ID trust, notarization or Gatekeeper
distribution approval.

The resolved Little CMS crates are `lcms2` 6.1.1 and `lcms2-sys` 4.0.7,
both MIT-licensed; the vendored native library includes its own
`vendor/LICENSE`. The corresponding MIT/Little CMS notices must remain in the
final distribution license inventory.

Independent EXIF/GPS/XMP/IPTC fixture tooling was unavailable in this session,
so ICC-only fixtures were not accepted as metadata-rich evidence. Real
metadata stripping/preservation and all-eight EXIF orientation verification
remain open R11 acceptance items.
