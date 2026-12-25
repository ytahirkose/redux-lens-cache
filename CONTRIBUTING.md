# Contributing to react-lens-cache

How to set up the repository, what a pull request needs and how releases are made.

## Getting Started

### Prerequisites

- Node.js 20+ for development (vitest 4 needs Node 20). The published package itself supports Node 18+, which CI verifies with a smoke test of the built package.
- pnpm 10 (the repository is a pnpm workspace with a committed `pnpm-lock.yaml`)
- Git

### Development Setup

1. **Fork and clone the repository**
   ```bash
   git clone https://github.com/your-username/redux-lens-cache.git
   cd redux-lens-cache
   ```

2. **Install dependencies** (from the repository root)
   ```bash
   pnpm install --frozen-lockfile
   ```

3. **Check everything** (the same steps CI runs)
   ```bash
   pnpm typecheck
   pnpm --filter react-lens-cache typecheck:test
   pnpm lint
   pnpm test
   pnpm build
   pnpm --filter react-lens-cache smoke
   ```

4. **Docs:** edit `README.md`, `CHANGELOG.md`, `llms.txt`, `AGENTS.md`, `SECURITY.md`, `skills/react-lens-cache/SKILL.md` and `docs/GUIDE.md` at the repository root, then run `pnpm docs:sync` (mirrors them into `lib/` and regenerates `llms-full.txt`; CI fails if the mirror is stale).

5. **Example app:** `pnpm example` (Vite dev server for `examples/rtk-app`).

## Reporting bugs and suggesting features

Open a GitHub issue. For a bug, include a minimal reproduction, what you expected, what happened, and your React, react-redux, Redux and Node.js versions. For a feature, describe the problem first and then the API you have in mind.

Report security problems privately, as described in [SECURITY.md](./SECURITY.md).

## Pull requests

1. Create a branch from `main`.
2. Make the change and add tests. A bug fix needs a regression test that fails without the fix (see `AGENTS.md`).
3. Run the checks listed above.
4. Update the documentation if behaviour changed, and add a line under `## [Unreleased]` in `CHANGELOG.md`.
5. Open the pull request and link the issue it solves.

For performance work, prefer deterministic counts (selector runs, renders, operations) over timings, as in `lib/src/__tests__/benchmark-counts.test.tsx`.

## Project Structure

```
redux-lens-cache/
├── lib/                    # Main library code
│   ├── scripts/           # dist smoke test, consumer type-check (not published)
│   ├── src/
│   │   ├── core/          # Core utilities, createProxySelector
│   │   ├── react/         # React hooks and components
│   │   ├── redux/         # Store enhancer, createEntityLens
│   │   ├── devtools/      # metrics and logging
│   │   ├── transition/    # dispatchTransition
│   │   └── __tests__/     # Vitest + Testing Library
│   ├── package.json
│   └── README.md
├── examples/              # Example applications
│   └── rtk-app/          # Redux Toolkit example
├── demo/                 # GitHub Pages demo (index.html)
├── scripts/              # docs:sync
├── .github/              # GitHub workflows
└── docs/                 # GUIDE.md
```

## Release Process

1. **Update `version` in both `package.json` and `lib/package.json`** (plus `llms.txt`, `SECURITY.md` and the version strings in `demo/index.html`)
2. **Update `CHANGELOG.md`**, then run `pnpm docs:sync`
3. **Publish before `main` points at the new version.** Pushing `main` deploys the demo, whose esm.sh fallback pins `react-lens-cache@X.Y.Z`. The `Release` workflow requires the tag to be on `main`, so merge locally and push branch and tag in one atomic push: `git push --atomic origin main vX.Y.Z` (the demo serves its own `dist` first; only the esm.sh fallback waits for the publish job). For a manual fallback release, run `npm publish` from `lib/` first and push `main` afterwards.
4. **The `Release` workflow publishes `lib/` to npm.** Its `build` job checks that the tag is on `main` and matches the version, runs type checks, lint, tests, build and the dist smoke test, and packs the tarball without access to an OIDC token. The `publish` job (environment `npm`) publishes that tarball with `npm publish --provenance --ignore-scripts` through npm trusted publishing (no npm token is stored); a version already on npm is skipped.

One-time setup (maintainer): on npmjs.com add a trusted publisher for GitHub Actions (`ytahirkose/redux-lens-cache`, workflow `release.yml`, environment `npm`) and create the `npm` environment in the GitHub repository settings. Manual `npm publish` from `lib/` (with 2FA) remains possible as a fallback but produces no provenance.

Dependency updates: Dependabot and `pnpm add/update` only pick versions published at least 7 days ago (`minimumReleaseAge` in `pnpm-workspace.yaml`).

## Getting Help

- **GitHub Issues**: For bugs and feature requests
- **Discussions**: For questions and general discussion
- **Email**: ytahirkose@gmail.com

## License

By contributing to react-lens-cache, you agree that your contributions will be licensed under the MIT License.
