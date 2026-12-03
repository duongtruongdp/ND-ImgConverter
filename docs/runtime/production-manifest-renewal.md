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
- Revision: `3`
- Endpoint: `https://raw.githubusercontent.com/duongtruongdp/ND-ImgConverter-Engine-Feed/refs/heads/main/manifests/production/manifest.json`
- Key ID: `nd-media-production-1`
- Public fingerprint: `5fa072b6e4d72d7bde7feffeca72ee0a6a8b6e082de784f22b5385509240ff73`
- Published commit: `bac9369cea57135387805a69636e5ecb9b34ea88`
- Signed manifest SHA-256: `1e5f59798ec4001c1deec3671f6c698a55e0aa9c0677b9b98d7eb8e5f5c712d8`
- Issued: `2026-12-03T08:33:41Z` (`2026-12-03 15:33:41` ICT)
- Current expiry: `2027-01-02T08:33:41Z` (`2027-01-02 15:33:41` ICT)
- Recommended renewal start: `2026-12-26T08:33:41Z`
  (`2026-12-26 15:33:41` ICT)

Revision 3 is renewal-only: all six immutable artifact URLs, versions, target
metadata, sizes and SHA-256 values are unchanged from revision 2. The final
public raw endpoint returned HTTP 200 and revision 3 after CDN propagation.
The production ARM64 application probe accepted revision 3 and reported the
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
