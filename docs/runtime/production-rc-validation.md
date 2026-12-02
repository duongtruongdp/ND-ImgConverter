# Production trust validation build

This repository is ready to build a production-profile validation candidate,
but the public v0.9.1 application remains unchanged and production engine
updates remain disabled until the production key and endpoint are approved.

## Compile-time profile

Production builds must set all of these at compile time in the protected
native build job:

```text
ND_ENGINE_UPDATE_BUILD_IDENTITY=production
ND_ENGINE_UPDATE_ENABLE=1
ND_ENGINE_UPDATE_CHANNEL=production
ND_ENGINE_UPDATE_KEY_ID=<approved production key id>
ND_ENGINE_UPDATE_PUBLIC_KEY=<approved base64 Ed25519 public key>
ND_ENGINE_UPDATE_HOST=<approved HTTPS host>
ND_ENGINE_UPDATE_MANIFEST_URL=https://<approved host>/<immutable manifest>
```

Release builds do not read these trust-root or endpoint values from runtime
environment variables. The Rust updater also requires a complete, internally
consistent profile before it performs a network check. Missing key, key ID,
channel, HTTPS endpoint or host mapping returns `notConfigured` and leaves
the bundled/managed runtime untouched.

Staging and production are separate identities and channels. A production
profile rejects staging signatures and a staging profile rejects production
signatures before any artifact is downloaded.

## Current gate

No production key or production feed is provisioned at the M4.4 checkpoint.
Do not create a production installer or tag from this state. The native
staging acceptance from M4.3 remains the regression baseline; it is not
production acceptance.

Before a public production application release, run native Windows x64,
macOS arm64 and macOS Intel builds with the approved profile, then verify
installed-app inventory, update, rollback, fallback and GUI behavior against
the real production feed. Keep build artifacts private until those checks
pass.
