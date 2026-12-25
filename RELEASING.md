# Releasing react-lens-cache

`.github/workflows/release.yml` publishes `lib/` on pushed `v*` tags using npm trusted publishing (OIDC) with SLSA provenance attestation.

## One-time setup

1. On npmjs.com (`https://www.npmjs.com/package/react-lens-cache/access`), register **Trusted Publisher → GitHub Actions**:
   - Owner: `ytahirkose`
   - Repository: `redux-lens-cache`
   - Workflow filename: `release.yml`
   - Environment: `npm`
2. Ensure GitHub Environment `npm` exists (`Settings → Environments → npm`).

## Each release

1. Bump version in `package.json` and `lib/package.json`, update `CHANGELOG.md`, `demo/index.html`, `llms.txt`, `llms-full.txt`, and `SECURITY.md`.
2. Run `pnpm run docs:sync` and `npm --prefix lib run prepublishOnly`.
3. Push `main`, then `git tag vX.Y.Z && git push origin vX.Y.Z`.
