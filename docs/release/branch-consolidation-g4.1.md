# G4.1 branch and release topology

Observed on 2026-12-03:

- `main` and `origin/main`: `92e88f744483b1fa6a449a3f6ea8370dc2d0e1a2`.
- `m4.4-production-trust-bootstrap` and its remote: `d3d7bf75a09283d1f5dbc19ad3b5f23a899a3171`.
- The feature branch is 9 commits ahead of `main` and 0 commits behind it.
- No `v0.9.2` tag or GitHub Release exists.
- Existing `v0.9.0` stable and `v0.9.1` pre-release are preserved.
- Existing pull requests are historical merged documentation changes; no open
  PR currently represents the production-bootstrap feature branch.

## Safe consolidation plan

1. Keep this feature branch as the release-candidate source of truth while
   G4.1 changes are reviewed and CI-tested.
2. Run native packaging and production acceptance from one immutable candidate
   commit. Do not merge partial UI/docs changes into `main`.
3. Open one focused pull request from this branch to `main` containing only
   the accepted product polish, licensing, docs and release-packaging changes.
4. Require the release workflow and native acceptance checks on that PR. Merge
   only after owner release approval; create `v0.9.2` from the merge commit,
   never from an older RC artifact.
5. Keep the publisher and public engine-feed repositories independent. Do not
   rewrite their history or republish the production manifest for this work.
