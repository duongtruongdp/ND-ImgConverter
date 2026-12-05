# Third-party distribution inventory

This is an engineering inventory, not legal advice. A release still requires
review of the exact platform distribution and preservation of the listed
corresponding source and notice materials.

| Component | Version/build | Source/provenance | License/obligation | Current evidence |
| --- | --- | --- | --- | --- |
| FFmpeg/FFprobe macOS | 9.0.2 Martin Riedl | Pinned ZIPs and extracted hashes in `runtime-sources.json` | GPL-enabled build; retain FFmpeg and dependency notices/source offer | arm64 app/DMG verified; Intel source metadata only |
| FFmpeg/FFprobe Windows | BtbN `N-128227-g4811625b5f` | Immutable autobuild ZIP and checksums in `runtime-sources.json` | GPL-3.0-or-later; retain BtbN/FFmpeg source and dependency notices | PE hashes audited; native Windows packaging pending |
| Bundled yt-dlp | nightly `2026.08.27.231323` | Per-target records in `runtime-sources.json` and `runtime-manifest.json` | Unlicense plus ISC/MIT/other bundled dependencies; retain the pinned upstream license bundle | Included in the installer runtime |
| Managed yt-dlp | `2026.11.21.232659` | Production manifest revision 2; upstream source commit `91361cca6ed4313d4ff5516cf150512da6209ba2` | Unlicense plus the immutable upstream third-party license bundle | Six production feed records verified |
| Bundled gallery-dl | 1.32.19 | Codeberg source archive and controlled PyInstaller build record | GPL-2.0-only; retain source/build/dependency notices | Included in the installer runtime |
| Managed gallery-dl | 1.32.21 | Codeberg tag commit `43819a93d146a8bee6325df79e839a92e699dfeb`; source archive hash recorded in `runtime-sources.json` | GPL-2.0-only; retain source/build/dependency notices | Six production feed records verified |
| bgutil POT provider | v0.8.1 | Official GitHub release assets and immutable source tag | GPL-3.0-or-later; source and license file are pinned in `BGUTIL-POT-NOTICES.txt` | Bundled provider record verified |
| bgutil yt-dlp plugin | v0.8.1 | Official GitHub ZIP asset | GPL-3.0-or-later and dependency notices | Hash metadata recorded; native Windows test pending |
| PyInstaller environment | Python 3.15.2 / PyInstaller 6.22.3 | Hash-locked macOS build requirements | Preserve dependency notices; not an end-user dependency | Included provenance in gallery build manifest |
| Little CMS Rust bindings and vendored library | `lcms2` 6.1.1 / `lcms2-sys` 4.0.7 | Cargo.lock and vendored crate sources | MIT; retain `LCMS2-NOTICES.txt` with both wrapper and vendored-library notices | Static linkage verified for the ARM64 R11 QA candidate |
| Image metadata container support | `img-parts` 0.4.2 | Cargo.lock and vendored crate sources | MIT OR Apache-2.0; retain `IMG-PARTS-NOTICES.txt` | Used for portable JPEG/PNG/WebP EXIF, XMP and IPTC container preservation |

The app includes component notices and the source-access index under
`src-tauri/resources/`. The exact yt-dlp upstream dependency notice bundle is
large and remains referenced by its immutable upstream URL and SHA-256 in
`YTDLP-NOTICES.txt`; release packaging must retain that file or an equivalent
verbatim copy with the corresponding artifact. The managed production
versions and their immutable artifact hashes are recorded under
`managedProduction` in `scripts/runtime-sources.json`.
