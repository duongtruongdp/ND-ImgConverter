# Changelog

All notable changes and feature releases for **ND Image Converter** are documented in this file.

## [v0.9.2] - Draft / Feature Freeze

This is a draft release record. v0.9.2 has no public GitHub Release or tag yet.

### Added
- Multi-source Video to GIF with a unified global timeline, independent and cross-source GIF rendering, canvas normalization, immutable queue snapshots, collision-safe naming and source-aware navigation.
- Keyboard Shortcuts Manager with compact Quick Reference and Customize views, named profiles, import/export, workspace filtering and safe opt-in Global Hotkeys.
- Homebrew installation-method detection and Stable-only Cask guidance; official Tap/Cask publication remains pending verified Stable release assets.
- App Update Center Stable/Beta selection, architecture-aware installer selection and separate signed Media Engine Updates.

### Improved
- Timeline alignment, zoom persistence, frame navigation, queue state/progress presentation and native file/folder picker responsiveness.
- Workspace state preservation and clean workspace switching across Image Converter, Video Converter, Video to GIF, Watch Folder, Grab Stills and Download.
- Image Converter original full-width batch workflow, Bottom Conversion Toolbar, Quality Slider and Quality Analyzer.
- Video Converter settings/queue layout, Render All footer, semantic status styling and shared slider presentation.
- About/Update Center hierarchy, application icon consistency and Light/Dark visual consistency.

### Distribution notes
- Owner acceptance is recorded locally as A5/A6 closed; A6-R3 was accepted 17/17.
- The canonical local build is macOS ARM64 `0.9.2`, ad-hoc signed and not notarized.
- Cross-platform packaging, installer verification, Stable release publication and Homebrew publication remain G4.2-B/G4.2-C gates.

## [v0.9.1] - 2026-11-22

### Fixed
- Fixed bundled Media Engine detection on installed Windows systems.
- Corrected Windows executable resolution for FFmpeg, FFprobe, yt-dlp, gallery-dl and the PO-token provider.
- Fixed runtime verification for Tauri's packaged Windows binary layout and extended-length filesystem paths.

### Notes
- Media Engines are included in the installers; no separate FFmpeg, yt-dlp or gallery-dl installation is required.
- Existing Media Downloader, Video to GIF and conversion workflows are preserved.
- macOS packages remain ad-hoc signed/not notarized and Windows Authenticode signing is not configured.

## [Unreleased — M4.0]

### App Updates
- Added independent Stable/Beta application update channels with persisted preference, SemVer-aware release filtering, exact native installer selection, safe missing-asset fallback, and manual About → App Updates checks.
- Kept v0.9.0 browser-assisted downloads and documented the separate Tauri updater signing/bootstrap requirements.

## [Unreleased — M4.2]

### Video Queue UI Direction
- Video to GIF queue presentation is the reference for future queue-based workspaces: clear terminal-state summaries, honest determinate/indeterminate progress, readable job metadata, consistent Open, Reveal, Retry, Cancel and cleanup actions, full-width custom controls, theme-aware sliders, compact color swatches and dynamic shortcut keycaps. Other workspaces remain unchanged until separately authorized.

### Media Engines
- Added a non-blocking startup engine-update check with a 24-hour interval, request deduplication, offline/backoff handling, and persisted dismissal state.
- Added a small Light/Dark-compatible verified-update banner with one-click install and Later actions.
- Removed the duplicate inventory refresh from the About → Media Engines Check action so update checks do not repeat binary health checks unnecessarily.
- Production engine updates remain fail-closed until an owner-authorized trusted publisher key and HTTPS feed are configured in a future client build.

## [Unreleased — M4.3A]

### Engine Updates
- Added compile-time staging/production trust configuration so release builds cannot silently replace their engine-update trust root or endpoint through runtime environment variables.
- Preserved debug-only environment overrides for controlled local verification.
- Added native hosted-feed probing and strict GitHub release redirect validation for staging acceptance.
- Added public-feed integration documentation without changing the published v0.9.1 installers.

## [Unreleased — M4.3B–D]

### Engine Updates
- Added a native hosted update lifecycle probe that exercises verified download, managed activation, real downloader/gallery media work, and explicit rollback.
- Normalized Unix managed-engine permissions after activation so downloaded executables remain runnable.
- Added a manual native acceptance workflow for macOS arm64, macOS Intel and Windows NSIS installation against the public staging feed.
- Added a production trust bootstrap design without enabling production keys or changing the v0.9.1 application release.

## [Unreleased — M4.1-WIN-P0]

### Fixed
- Corrected packaged Windows media-engine discovery for the installed NSIS layout (`binaries/*.exe`).
- Added installed-app inventory probing, candidate-path diagnostics, bounded engine health checks, and a native Windows regression gate.
- Kept the existing v0.9.0 version, tag, and installers unchanged until Windows acceptance passes.

## [Unreleased — M3.6]

### Media Downloader
- Reworked the downloader into a compact two-column workflow with multiline URL input, deduplication, independent analysis results, playlist/gallery selection, thumbnails, and a dedicated queue.
- Separated output format and quality controls, added real MP3/M4A mapping, bounded parallel downloads, per-download fragment connections, persistent destination folders, and per-job progress/cancellation.
- Added queue summaries, bytes/progress/actions, lighter empty states, and shorter operator-friendly copy while preserving Light/Dark themes.

### Engine Updates
- Added signed-manifest asset matching before an engine asset can be downloaded, plus Update/Restore controls and update progress in About → Media Engines.
- Live engine updates remain disabled until a trusted publisher key and manifest are configured.
- Added the canonical Ed25519 publisher tool, required stable key IDs, backend active-job enforcement, serialized update downloads, and M3.7 test/custody documentation.
- Hardened engine manifests with channel separation, package identity, expiry, monotonic revision checks, revocation configuration, remote HTTPS manifest retrieval, and a manual prepare-only publisher workflow.
- Added OS-specific v0.9.0 installer naming/checksum staging, native-target application update selection, and a self-contained download-page package with cautious architecture detection.

## [v0.9.0] - 2026-08-28

### Added
- Added the Video Downloader tab for analyzing public video URLs, selecting available video formats, downloading with progress, and saving to a chosen folder.
- Added bundled `yt-dlp` release assets for macOS, Windows, and Linux while reusing the bundled FFmpeg runtime for stream merging.
- Added the pinned `bgutil-ytdlp-pot-provider-rs` v0.8.1 plugin and native provider binary to release bundles for YouTube PO Token requests.

### Diagnostics
- Added runtime PO Token provider detection and distinct unavailable/acquisition-failed error categories while keeping technical yt-dlp details behind the existing details disclosure.

### Safety
- Downloader requests are limited to one URL at a time, disable playlist expansion, avoid overwriting existing files, and do not implement DRM or login bypass. Browser cookies are read only when explicitly selected by the user and are never stored or uploaded.

## [v0.8.4] - 2026-08-29

### Fixed
- Fixed Video Converter IPC payload handling for single and multi-video conversions.
- Fixed output file naming and frame extraction behavior for video workflows.

### UI
- Improved hover text and icon contrast across interactive controls.
- Restored the Batch Convert `+ Add` button to the primary action appearance.
- Updated `Ready` status badges to red while keeping `Done` badges green.

## [v0.8.2] - 2026-08-28

### Added
- Added explicit VFR to CFR video conversion with selectable target FPS.
- Added persistent Dark and Light themes.
- Added multi-video conversion with sequential FFmpeg processing, per-file status, progress events, and collision-safe output names.
- Extended Watch Folder routing to support both image and video inputs with editable image/video profiles.
- Added the Grab Stills workflow for timestamp-based JPEG, PNG, and WEBP frame extraction.
- Preserved tab sessions while switching between the main workflows.
- Standardized responsive video previews, profile controls, and Light/Dark theme surfaces across video workflows.

### Fixed
- Added a native single-page PDF encoder for PNG and SVG exports.
- Improved PDF conversion error propagation and removed unsupported PDF save fallbacks.
- Corrected output capability exposure so unsupported image formats are not advertised.
- Added explicit EXR RGBA32F conversion for reliable EXR export.

## [v0.8.0] - Native Output Folder Picker

* Replaced manual output path text fields with native folder pickers in Video to GIF and Video Converter.
* Added custom dark-theme dropdowns for video output format and codec selection.
* Bumped application metadata and packaging version to v0.8.0.

## [v0.7.0] - Video Conversion Suite

* Added Video to GIF conversion with MP4/MOV/MKV/WebM input support.
* Added editor-style playback controls with integrated In/Out trim handles, seek bar and precise time inputs.
* Added Video Converter tab for MP4, MOV, MKV and WebM conversion using H.264, H.265, VP8, VP9 and AV1 codecs.
* Added local video probing through FFprobe and conversion through FFmpeg.
* Added drag-and-drop video ingestion, local preview and bundled FFmpeg/FFprobe resources in release builds.
* Added macOS Apple Silicon/Intel, Windows x64 and Linux x64 release targets.

## [v0.6.3] - Updater Browser Launch Fix

* Open release links through Tauri's native opener plugin so the system browser launches reliably on macOS and Windows.

## [v0.6.2] - macOS Packaging Fix

* Force Little-CMS2 to link statically in release builds so packaged macOS apps do not depend on the builder's Homebrew installation.

---

## [v0.6.1] - 2026-08-19

### Fixed
* Automated Update Checker: Corrected the GitHub repository URL slug (duongtruongdp/ND-ImgConverter) to resolve 404 Not Found API responses.
* Dynamic Release Detection: Replaced hardcoded version strings with runtime getVersion() resolution and implemented a robust SemVer numeric comparison to catch both stable and pre-release updates.
* External Redirection: Fixed cross-platform release page navigation using browser fallback mechanisms.

## [v0.6.0] - 2026-08-17 🚀

### ⚡ Added

* High-Performance Watermark Engine:
* Typography & Signature Mode: Sub-pixel text rendering powered by ab_glyph with dynamic font scaling and opacity controls.
* Custom Logo Overlays: Alpha-blended graphic stamping supporting transparent PNG and WebP assets.
* 9-Anchor Positioning Matrix: Precision placement grid (Top, Center, Bottom / Left, Center, Right) with proportional margin offsets.
* Interactive Live Canvas Preview: Real-time visual feedback for typography size, opacity, and positioning before batch processing.
* Zero-Overhead EXIF & Metadata Stripper: One-click toggle to remove GPS location tags, camera metadata, and embedded preview thumbnails for privacy protection and smaller file sizes.
* Official Linux Packaging Pipeline: Added automated GitHub Actions build support for Linux distributions via .deb and standalone .AppImage packages.

### Changed
* Typography Alignment: Enhanced text metric calculations using actual glyph advances instead of character estimates for precise right-aligned and bottom-aligned placements.
* Build Optimization: Configured Rust compiler dev profile optimizations (opt-level = 2) for faster 8K multi-threaded processing.

### ⚡ What's New

* **🤖 Watch Folder Automation**
  * Auto-detect and batch convert images instantly when dropped into an incoming directory.
  * Designed for tethered photography, SD card ingestion, and content creation pipelines.

* **🎨 Little-CMS2 Studio Color Management**
  * Industry-standard ICC color profiling to ensure accurate conversions across **sRGB**, **Display P3**, and **Adobe RGB**.
  * Eliminates color shifts and washed-out contrast when exporting camera RAW, TIFF, and HEIC files.

* **📊 Real-time Image Quality Analyzer**
  * Live file size estimation and compression savings metrics before running exports.
  * Smart quality tier indicators to help you balance visual fidelity and web bandwidth.

* **🔍 Pro Inspection & Comparison Modal**
  * Synchronized **1:1 pixel inspection** with smooth Pan & Zoom controls.
  * Interactive Before/After slider to evaluate sharpness, noise, and compression artifacts at a glance.

* **🛡️ Privacy-First Metadata Stripper**
  * One-click location privacy: strips sensitive GPS coordinates while preserving critical EXIF data (ISO, aperture, shutter speed, and copyright).

---

## [v0.3.0] - Foundation & Engine Speedup ⚡

* Multi-threaded batch conversion engine powered by Rust and Rayon.
* Support for 50+ input formats, including native Camera RAW, SVG, AVIF, and WebP.
* Split-screen Before/After comparison view.
* Customizable export presets for social media, web optimization, and archiving.

---

## [v0.1.0] - Initial Release 🎉

* Fast, native, and private image converter for macOS & Windows.
* Zero cloud uploads — 100% offline, secure local processing.
