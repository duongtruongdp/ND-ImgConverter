# Distribution profiles

The application uses one source tree with two compile-time distribution profiles:

- `direct` is the default and preserves GitHub/Homebrew updates, managed media
  engines, browser-cookie import, and Developer Support.
- `store` is enabled only with Cargo feature `store-profile` and a matching
  frontend build value `VITE_ND_DISTRIBUTION_PROFILE=store`.

The native build also requires `ND_DISTRIBUTION_PROFILE=store` when the Cargo
feature is enabled; contradictory or unsupported profile settings fail during
the native build configuration step.

The Rust backend is authoritative. Profile selection is not runtime-switchable,
is not read from user settings, and is not controlled by a remote flag. The
frontend receives the validated capability contract through
`get_distribution_policy`; restricted backend commands fail closed even if a
stale or modified frontend attempts to call them.

Store profile policy:

- bundled media engines only;
- managed engine download, activation, rollback, and external overrides denied;
- browser-cookie import denied for Universal Downloader;
- Universal Downloader remains available for ordinary HTTP/HTTPS workflows;
- application updates are delivered by Microsoft Store guidance;
- Developer Support and payment-specific UI are excluded from the Store UI.

This is policy infrastructure only. MSIX packaging, package identity, signing,
WACK validation, Store certification, and final package-resource inspection are
deferred to M5.3/M5.4.

## ND Lean Release Workflow V3

Use `dev` for development and protected `main` for stable source. Ordinary
pushes do not run release builds. Use targeted frontend/backend validation for
affected changes, one canonical local application build when native evidence is
needed, and a manual selective release workflow for platform targets. Direct
GitHub/Homebrew publication and Microsoft Store publication remain independent;
accepted release candidates are immutable and are not rebuilt solely for
publication.

The Store profile does not enable managed-engine updates until a separately
approved policy and certification decision exists.

## Deferred M5.3/M5.4 validation checklist

Run one selective Windows batch after owner review and storage recovery:

1. Compile Direct and Store profiles with matching native/frontend profile
   values; run frontend type checking and focused Rust/frontend tests.
2. Inspect Store frontend output for absence of the Developer Support module,
   QR assets, payment identifiers, and payment-specific localization payloads.
3. Verify backend policy enforcement for engine resolution, updater commands,
   downloader cookie requests, persisted settings, and process execution.
4. Build the Windows Store-profile application once, stage an MSIX, inspect
   package contents, and run WACK plus clean-device tests.
5. Perform native Windows acceptance for installation, updates, settings,
   engine execution, Downloader behavior, and user-data preservation.

MSIX package contents and native acceptance are not established by source
inspection alone.
