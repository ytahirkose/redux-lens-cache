# Contributing to react-lens-cache

Thank you for your interest in contributing to react-lens-cache! This document provides guidelines and information for contributors.

## 🚀 Getting Started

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

## 📝 How to Contribute

### Reporting Issues

- Use the GitHub issue tracker
- Provide a clear description of the problem
- Include steps to reproduce
- Specify your environment (Node.js version, React version, etc.)

### Suggesting Features

- Use the GitHub issue tracker with the "enhancement" label
- Describe the feature and its benefits
- Provide use cases and examples

### Code Contributions

1. **Create a feature branch**
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. **Make your changes**
   - Follow the existing code style
   - Add tests for new functionality
   - Update documentation if needed

3. **Test your changes**
   ```bash
   pnpm test
   pnpm build
   ```
   Every bug fix needs a regression test that fails before the fix (see `AGENTS.md`).

4. **Commit your changes**
   ```bash
   git commit -m "feat: add your feature"
   ```

5. **Push and create a pull request**
   ```bash
   git push origin feature/your-feature-name
   ```

## 🎯 Development Guidelines

### Code Style

- Use TypeScript for all new code
- Follow the existing naming conventions
- Use meaningful variable and function names
- Add JSDoc comments for public APIs

### Testing

- Write tests for new features
- Ensure all tests pass
- Test both positive and negative cases
- Include performance tests for optimization features. Prefer deterministic counts (selector runs, renders, operations) over timings, as in `lib/src/__tests__/benchmark-counts.test.tsx`

### Documentation

- Update README.md for new features
- Add examples for new APIs
- Update CHANGELOG.md for significant changes
- Keep documentation clear and concise

## 🏗️ Project Structure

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

## 🐛 Bug Reports

When reporting bugs, please include:

1. **Environment information**
   - Node.js version
   - React version
   - Redux version
   - Browser (if applicable)

2. **Steps to reproduce**
   - Clear, numbered steps
   - Minimal code example
   - Expected vs actual behavior

3. **Additional context**
   - Screenshots (if applicable)
   - Console errors
   - Network requests (if applicable)

## 💡 Feature Requests

When suggesting features, please include:

1. **Problem description**
   - What problem does this solve?
   - Why is it important?

2. **Proposed solution**
   - How should it work?
   - Any implementation ideas?

3. **Use cases**
   - Real-world examples
   - Code examples

## 📋 Pull Request Process

1. **Fork the repository**
2. **Create a feature branch**
3. **Make your changes**
4. **Add tests**
5. **Update documentation**
6. **Submit a pull request**

### Pull Request Guidelines

- Use clear, descriptive titles
- Reference related issues
- Include screenshots for UI changes
- Ensure all CI checks pass
- Request review from maintainers

## 🏷️ Release Process

1. **Update `version` in both `package.json` and `lib/package.json`** (plus `llms.txt`, `SECURITY.md` and the version strings in `demo/index.html`)
2. **Update `CHANGELOG.md`**, then run `pnpm docs:sync`
3. **Publish before `main` points at the new version.** Pushing `main` deploys the demo, whose esm.sh fallback pins `react-lens-cache@X.Y.Z`. The `Release` workflow requires the tag to be on `main`, so merge locally and push branch and tag in one atomic push: `git push --atomic origin main vX.Y.Z` (the demo serves its own `dist` first; only the esm.sh fallback waits for the publish job). For a manual fallback release, run `npm publish` from `lib/` first and push `main` afterwards.
4. **The `Release` workflow publishes `lib/` to npm.** Its `build` job checks that the tag is on `main` and matches the version, runs type checks, lint, tests, build and the dist smoke test, and packs the tarball without access to an OIDC token. The `publish` job (environment `npm`) publishes that tarball with `npm publish --provenance --ignore-scripts` through npm trusted publishing (no npm token is stored); a version already on npm is skipped.

One-time setup (maintainer): on npmjs.com add a trusted publisher for GitHub Actions (`ytahirkose/redux-lens-cache`, workflow `release.yml`, environment `npm`) and create the `npm` environment in the GitHub repository settings. Manual `npm publish` from `lib/` (with 2FA) remains possible as a fallback but produces no provenance.

Dependency updates: Dependabot and `pnpm add/update` only pick versions published at least 7 days ago (`minimumReleaseAge` in `pnpm-workspace.yaml`).

## 📞 Getting Help

- **GitHub Issues**: For bugs and feature requests
- **Discussions**: For questions and general discussion
- **Email**: ytahirkose@gmail.com

## 📄 License

By contributing to react-lens-cache, you agree that your contributions will be licensed under the MIT License.

## 🙏 Recognition

Contributors will be recognized in:
- README.md contributors section
- Release notes
- GitHub contributors page

Thank you for contributing to react-lens-cache! 🚀
