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
