# ND MediaFlow

ND MediaFlow, formerly ND Image Converter, is a free and open-source image,
video, and media conversion toolkit for creators.

**Blazing-fast, privacy-first, offline batch image converter & optimizer for desktop.**

![Version](https://img.shields.io/badge/version-0.9.2-blue.svg)
![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg)
![License](https://img.shields.io/badge/license-GPL--3.0--only-green.svg)
![Built With](https://img.shields.io/badge/built%20with-Tauri%202%20%7C%20Rust%20%7C%20React-orange.svg)

---

<p align="center">
  <img src="app-icon.png" alt="ND Image Converter" width="28%">
</p>

**[English](README.md) · [Tiếng Việt](README.vi.md)**

<p align="center">
  <a href="https://github.com/duongtruongdp/ND-ImgConverter/releases">
    <img src="https://img.shields.io/badge/Status-v0.9.2%20Feature%20Freeze-2563eb?style=for-the-badge&logo=github&logoColor=white" alt="v0.9.2 feature freeze" />
  </a>
</p>

---

## ⚡ Quick Download & Install

No terminal or programming tools required. v0.9.2 is feature-frozen and awaiting cross-platform packaging and owner release approval. Use the verified GitHub Releases page for currently published historical installers; no public v0.9.2 release assets are linked here yet:

| Platform | Installer | Architecture | Download Link |
| :--- | :--- | :--- | :--- |
| **macOS** | `.dmg` | Apple Silicon (M1/M2/M3/M4) | [Download for Mac](https://github.com/duongtruongdp/ND-ImgConverter/releases/download/v0.9.0/ND-Image-Converter_0.9.0_macos-arm64.dmg) |
| **macOS** | `.dmg` | Intel | [Download for Mac](https://github.com/duongtruongdp/ND-ImgConverter/releases/download/v0.9.0/ND-Image-Converter_0.9.0_macos-x64.dmg) |
| **Windows** | `.exe` | x64 (64-bit) | [Download for Windows](https://github.com/duongtruongdp/ND-ImgConverter/releases/download/v0.9.0/ND-Image-Converter_0.9.0_windows-x64-setup.exe) |

The downloadable release assets include platform installers, checksums, license files and third-party notices. Linux installers are not advertised until a verified Linux package is built for a release.

### First-Time Launch Instructions

* **macOS (first launch):**
  * Drag `ND Image Converter` into your `/Applications` folder.
  * These v0.9.0 packages are not notarized. Verify the release checksum, then use Finder's **Open** action if Gatekeeper asks for confirmation.
* **Windows (SmartScreen warning):**
  * Verify the release checksum. If SmartScreen asks for confirmation, review the publisher and choose whether to continue; do not disable SmartScreen globally.

---

## 🌟 Overview

**ND MediaFlow** is a high-throughput desktop utility designed for photographers, creators, and developers who need local-first image and media workflows without cloud uploads for conversion.

Built with **Tauri 2**, **React**, and a multi-threaded **Rust processing engine**, all processing happens 100% locally on your hardware.

---

## ✨ Key Features

### Image conversion and optimization

- 🔒 **Privacy-first local processing:** Image and video conversion stays on the computer; the optional downloader connects only when you ask it to fetch an online media URL.
- ⚡ **Fast native engine:** Rust-based processing with `rayon` parallelism for responsive batch conversion.
- 🖼 **Broad format support:** Convert common formats such as JPEG, PNG, WebP, AVIF, BMP, ICO, TIFF, TGA, GIF, EXR, and more.
- 📷 **Camera RAW and DNG support:** Decode CR2, CR3, DNG, ARW, NEF, ORF, RAF, and other RAW formats through native demosaicing and embedded-preview handling.
- 📱 **HEIC/HEIF support:** Import and convert modern phone-camera images locally.
- 🎯 **Flexible resizing:** Preserve original dimensions, resize by target width with aspect-ratio preservation, or scale by percentage.
- 🎚 **Quality and size estimation:** Adjust output quality and preview estimated output size before processing.
- 🎨 **Color management:** Optional ICC color transformations using LittleCMS 2, including sRGB, Display P3, Adobe RGB, and Rec.709 workflows.
- 🛡 **Metadata privacy controls:** Strip EXIF metadata, GPS coordinates, thumbnails, and other embedded metadata during export.
- 🖋 **Watermark engine:** Add text or logo watermarks with configurable position, scale, opacity, and automatic image scaling.
- 👁 **Before/after inspection:** Compare source and converted results with an interactive split-view preview.

### Video tools

- 🎞 **Video to GIF:** Convert H.264/H.265 MP4, MOV, MKV, WebM, AVI, and M4V videos into GIF locally.
- ✂️ **Editor-style trim timeline:** Set in/out points by dragging timeline handles, use the integrated playback controls, or edit exact time values.
- 🎛 **GIF export controls:** Configure output width, FPS, and quality with palette generation for better color results.
- 🔁 **Video format converter:** Convert between MP4, MOV, MKV, and WebM containers with selectable H.264, H.265, VP8, VP9, and AV1 codecs.
- 🔊 **Audio preservation:** Choose whether to retain the source audio track during video conversion.
- 📦 **Bundled FFmpeg runtime:** Release builds include the required FFmpeg and FFprobe runtime files for offline video processing.
- 🖱 **Native drag and drop:** Drop image, folder, or video files directly into the relevant workspace.
- 🖼 **Grab Stills:** Scrub local video timestamps and extract JPEG, PNG, or WEBP still frames.

### Workflow and desktop experience

- 📂 **Batch and recursive folder processing:** Add multiple files or nested directories and process them in one operation.
- 👀 **Watch folder automation:** Monitor an input directory and route new image and video files using separate editable profiles.
- 🔄 **Persistent tab sessions:** Keep queued files, video positions, trim points, and Watch Folder configuration while switching tabs.
- 📁 **Native output-folder selection:** Choose an output directory through the operating system picker; defaults to the input folder.
- 🔔 **GitHub release update checker:** Detect newer versions and open the matching macOS or Windows installer when it is available.
- 🌐 **Video Downloader:** Analyze and download authorized public video URLs with selectable formats, optional browser-cookie authentication, progress reporting, and a bundled pinned `yt-dlp` engine.
- 🛡 **YouTube stream support:** Release builds include the pinned `bgutil-ytdlp-pot-provider-rs` plugin/provider for YouTube PO Token requests when supported by the source.
- 🖥 **Cross-platform desktop app:** Built with Tauri for macOS, Windows, and Linux with a lightweight native shell.
- 🌙 **Dark and Light UI:** Consistent semantic controls, previews, progress feedback, and conversion status reporting.

---

## 🛠 Tech Stack

* **Desktop Framework:** [Tauri 2](https://tauri.app/)
* **Core Processing Engine:** [Rust](https://www.rust-lang.org/) (`image`, `rayon`, `webp`, `tokio`, `lcms2`)
* **Frontend:** [React](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) + [Vite](https://vitejs.dev/)
* **Styling:** [Tailwind CSS](https://tailwindcss.com/)
* **State Management:** [Zustand](https://github.com/pmndrs/zustand)
* **Icons:** [Lucide React](https://lucide.dev/)

The optional YouTube PO Token integration packages the provider's GPLv3 plugin and standalone Rust binary in release builds. See the provider's [license and source](https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs) for attribution and redistribution terms.

## 🖼 Screenshots

The release marketing set is kept under [`Marketing/v0.9.2`](Marketing/v0.9.2).
The capture checklist covers the final packaged app in both Light and Dark
mode; screenshots are not fabricated or generated. The current set covers
Image Converter, Video Converter, Video to GIF, Media Downloader, and About &
Update Center; Watch Folder, Grab Stills and Keyboard Shortcuts captures remain
part of the final 16-image target.

## Workflows

- **Image Converter:** choose files or a folder, set format/quality/resize and
  start a local batch. Existing files are not silently overwritten.
- **Watch Folder:** choose a watched input folder and a conversion profile;
  new supported files are processed locally while the watcher is enabled.
- **Video to GIF:** open a video, drag or set In/Out, use `I`/`O`, add several
  immutable clips to the queue, then render them with FFmpeg.
- **Video Converter:** choose a supported container/codec and audio policy, then
  export through the bundled FFmpeg runtime.
- **Grab Stills:** use the custom Play/Pause, seek bar and Previous/Next frame
  controls, then export the selected timestamp as JPEG, PNG or WEBP.
- **Universal Downloader:** paste authorized public URLs, analyze formats and
  start an explicit download. Network access is used only for this workflow.

The application navigation order is Image Converter, Video Converter, Video to
GIF, Watch Folder, Grab Stills, and Download. Keyboard Shortcuts Manager,
custom profiles, supported safe Global Hotkeys, About/Update Center and signed
Media Engine Updates are included in the frozen local implementation.

## Updates: app vs media engines

**App Updates** checks GitHub Releases and offers a user-initiated raw DMG or
EXE for the current OS and architecture. **Media Engine Updates** uses a
separately signed manifest, verifies the artifact, activates it atomically and
offers Restore Previous. Updates never silently install executables.

### Optional Homebrew distribution

Homebrew distribution is planned through the shared `duongtruongdp/tap` tap,
but is not published yet. Do not run the commands below until the official
v0.9.2 Stable GitHub release assets and Cask have been published and verified.

```bash
brew install --cask duongtruongdp/tap/nd-image-converter
brew upgrade --cask nd-image-converter
brew uninstall --cask nd-image-converter
```

Homebrew is optional and does not install or update FFmpeg, FFprobe, yt-dlp,
gallery-dl or bgutil-pot. Application updates and Media Engine Updates remain
separate. Homebrew does not bypass macOS Gatekeeper or notarization warnings.

## Shortcuts

- Converter: `⌘/Ctrl+O` open files, `⌘/Ctrl+Enter` start, `⌘/Ctrl+Backspace`
  clear.
- Video to GIF: `1`/`2` zoom, `Shift+1` fit, `I`/`O` set markers, arrows step,
  `Space` play/pause, `Enter` add a clip.
- Grab Stills: Left/Right step timestamps and Space toggles playback when a
  text control is not being edited.

## System requirements and privacy

Release packages target macOS Apple Silicon, macOS Intel and Windows x64.
Conversion and engine health checks run locally. The app contacts GitHub for
optional app-update checks and contacts the configured signed engine feed only
for explicit engine checks/downloads. Downloader requests go to the URL and
services selected by the user. Credentials and browser cookies are opt-in and
are not included in release logs.

## Contributing and support

See [AGENTS.md](AGENTS.md), open an issue on the
[GitHub repository](https://github.com/duongtruongdp/ND-ImgConverter), or send
feedback via [Facebook](https://www.facebook.com/nhatduong.truongnguyen).
The author welcomes contributions, attribution, feedback and contact from
people who modify or build upon ND Image Converter. This is a voluntary
request and does not add restrictions to rights granted by GPLv3.

---

## 👨‍💻 Development & Building from Source

If you want to contribute or build the application from source code:

### Prerequisites

* [Node.js](https://nodejs.org/) (v18.0 or newer)
* [Rust & Cargo](https://rustup.rs/) (stable toolchain)
* **macOS:** Xcode Command Line Tools (`xcode-select --install`)
* **Windows:** Visual Studio C++ Build Tools (with *Desktop development with C++*)

### Local Setup

### 1. Clone repository
```
git clone [https://github.com/duongtruongdp/ND-ImgConverter.git](https://github.com/duongtruongdp/ND-ImgConverter.git)
cd ND-ImgConverter
```

### 2. Install dependencies
```
npm install
```

### 3. Start development environment
```
npm run tauri dev
```

### 4. Packaging production release
```
npm run tauri build
```
The output installation files will be generated in:
- macOS: src-tauri/target/release/bundle/dmg/
- Windows: src-tauri/target/release/bundle/nsis/

For repository and contributor guidance, see [AGENTS.md](AGENTS.md).


## 🛠️ Troubleshooting

### Q&A

**Question**: Why does macOS show a Gatekeeper warning?
Unsigned test builds may be blocked when first downloaded. Verify the release checksum, then right-click the app in Finder and choose **Open**, or go to **System Settings -> Privacy & Security -> Open Anyway**. Production signed and notarized releases should not require an override.

**Question**: Why does Windows show "Windows protected your PC"?
This SmartScreen warning appears because ND Image Converter isn't code-signed yet. Code signing certificates cost $400+/year, which isn't feasible for a free project at this stage.

To install safely:

- Click "More info" on the warning dialog
- Click "Run anyway"
ND Image Converter is free and privacy-first. Core image/video conversion runs locally; verify every release checksum before installing.


## 🗺 Roadmap
- [x] **v0.1** — Core Engine, Batch Conversion, Fast Thumbnails, Native Drag & Drop.
- [x] **v0.2** — Before/After Comparison Slider, Presets Manager, Keyboard Shortcuts.
- [x] **v0.3** — Expanded input/output format support and dark minimalist UI.
- [x] **v0.4** — Watch Folder Automation, ICC Color Management, Output Size Estimation, Pixel-Level Comparison.
- [x] **v0.5** — GitHub Update Checker, HEIC Fast-Path Optimization, Installer Branding.
- [x] **v0.6** — Watermark Engine, EXIF Stripper, Linux Build Pipeline.
- [x] **v0.7** — Video workflows: Video to GIF and core video conversion.
- [x] **v0.8** — PDF/EXR fixes, Light Theme, VFR→CFR, multi-video conversion, Watch Folder profiles, Grab Stills.
- [x] **v0.9** — Online Video Downloader, queue workflows and downloader hardening/compatibility.
- [ ] **v1.0** — Stable milestone with full cross-platform parity and production hardening.


## 📄 License
This project is licensed under GPL-3.0-only. Read the authoritative [LICENSE](LICENSE),
the [Vietnamese reference](LICENSE-VI.txt), the [licensing guide](LICENSE-GUIDE.txt),
and [third-party notices](THIRD-PARTY-NOTICES.txt).

Created by **Trương Nguyễn Nhật Dương**. Support and feedback:
https://www.facebook.com/nhatduong.truongnguyen
