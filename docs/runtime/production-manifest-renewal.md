# Production engine manifest renewal

The production feed is intentionally immutable per artifact and the manifest
is signed offline. Do not change the public manifest in the application
repository or regenerate a published revision as part of ordinary QA.

Production policy:

- Standard validity is exactly 30 days from `publishedAt` to `expiresAt`.
- Begin renewal 7 days before expiry (a normal renewal cadence is about 23
  days when no engine version changes are required).
- A production manifest with a validity interval greater than 30 days is
  rejected by the application verifier. Existing 7-day manifests remain
  valid until their normal expiry.
- Staging keeps its separate 7-day publisher default and trust identity.

Current accepted record:

- Channel: `production`
- Revision: `2`
- Endpoint: `https://raw.githubusercontent.com/duongtruongdp/ND-ImgConverter-Engine-Feed/refs/heads/main/manifests/production/manifest.json`
- Key ID: `nd-media-production-1`
- Public fingerprint: `5fa072b6e4d72d7bde7feffeca72ee0a6a8b6e082de784f22b5385509240ff73`
- Published commit: `0366f23c919ab4e32f822327e6c12ba56edac29e`
- Signed manifest SHA-256: `c2dfb27782b3ad16e8b6c0df05027b87c2e9fc801859cd907d55de22fc398eee`
- Issued: `2026-12-03T07:55:04Z` (`2026-12-03 14:55:04` ICT)
- Current expiry: `2026-12-10T07:55:04Z` (`2026-12-10 14:55:04` ICT)
- Recommended renewal start under the 30-day policy: `2026-12-03T07:55:04Z`
  (`2026-12-03 14:55:04` ICT). Revision 2 is historical and expires before
  the policy change can be used for its next renewal.

Revision 2 is renewal-only: all six immutable artifact URLs, versions, target
metadata, sizes and SHA-256 values are unchanged from revision 1. The final
public raw endpoint returned HTTP 200 and revision 2 after CDN propagation.
The production ARM64 application probe accepted revision 2 and reported the
expected managed update candidates without modifying the user's managed
runtime.

## Renewal runbook

1. Confirm the current manifest is still reachable and its signature verifies
   with the production public key.
2. Prepare a new monotonic revision in the private publisher workspace. Keep
   the same engine scope unless a separate release decision approves a change.
3. Verify upstream provenance, architecture, executable startup, notices,
   sizes and SHA-256 for every asset.
4. Set `expiresAt = publishedAt + 30 days` using UTC seconds, sign offline
   with the owner-controlled `nd-media-production-1` key, and verify the
   signature using the application verifier. Never put the private key in
   GitHub or an application bundle.
5. Upload immutable artifacts first. Verify anonymous HTTPS retrieval and
   checksums. Publish the signed manifest last.
6. Run the existing native production acceptance harness on Windows x64,
   macOS ARM64 and macOS Intel before activating a new public revision.

If new engine versions are released, renew early rather than waiting for the
seven-day window. If a manifest is already expired, the updater fails closed;
the installed managed runtime and bundled fallback remain untouched. A
corrective manifest must use a new monotonic revision and a new signature.

If renewal is late, production updates fail closed; the installed managed
runtime and bundled fallback remain untouched. Do not extend expiry by editing
the live JSON without a new signature and revision.
