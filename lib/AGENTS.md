# AGENTS.md — react-lens-cache

Repository instructions for AI coding agents working on the `redux-lens-cache` repository, which publishes the npm package `react-lens-cache`.

## Layout

- `lib/` — Publishable npm package (`react-lens-cache`). Run `npm publish` from `lib/` only.
  - `lib/src/core/` — Pure framework-agnostic core: `lru.ts`, `shallow.ts`, `types.ts`, `createProxySelector.ts`, `env.ts` (`isDevEnv`), `docs.ts` (troubleshooting URL for dev messages).
  - `lib/src/redux/` — Store enhancer (`applyLensEnhancer.ts`) and normalized entity helper (`createEntityLens.ts`).
  - `lib/src/react/` — React hooks & provider: `useSmartSelector.ts`, `createSmartSelector.ts`, `LensProvider.tsx`.
  - `lib/src/transition/` — `dispatchTransition.ts`.
  - `lib/src/devtools/` — `log.ts`, `metrics.ts`.
  - `lib/src/__tests__/` — Vitest + React Testing Library tests (type-checked via `lib/tsconfig.test.json`). `benchmark-counts.test.tsx` produces the deterministic numbers quoted in GUIDE/README.
  - `lib/scripts/smoke-dist.mjs` — runner-free smoke test of the built package (ESM + CJS, SSR, `serverState`); runs on Node 18. `lib/scripts/consumer-types.ts` — consumer type-check used by the CI `peers-min` job. Not published.
  - `lib/dist/` — Built ESM (`.js`), CJS (`.cjs`), and declarations (`.d.ts`, `.d.cts`).
- `demo/index.html` — Standalone interactive demo deployed to GitHub Pages.
- `docs/GUIDE.md` — Extended API and recipe documentation.
- `examples/rtk-app/` — Example Vite + RTK app.
- `scripts/sync-docs.mjs` — Mirrors root docs into `lib/` and builds `llms-full.txt` (`pnpm docs:sync`).

## Commands

This repository uses pnpm workspaces. Run commands from the repo root:

```bash
pnpm typecheck
pnpm --filter react-lens-cache typecheck:test   # type-check the tests
pnpm lint
pnpm test
pnpm build
pnpm --filter react-lens-cache smoke            # smoke-test lib/dist (works on Node 18)
pnpm docs:sync   # after editing root docs (CI fails if the mirror is stale)
```

(If corepack blocks bare `pnpm`, run with `npm_config_manage_package_manager_versions=false`.)

## Invariants & Conventions

1. **Zero runtime dependencies.** Keep `lib/package.json` free of `dependencies`.
2. **100% backwards compatibility.** Never remove or break existing public exports or option defaults.
3. **Byte-0 `"use client";` directive.** `lib/tsup.config.ts` prepends `"use client";` in `onSuccess` (Rollup tree-shaking strips esbuild `banner` directives), so both `lib/dist/index.js` and `lib/dist/index.cjs` start with it at byte 0. CI verifies this.
4. **No Node-only declaration leaks.** Published `.d.ts`/`.d.cts` must never reference `Buffer`, `BufferEncoding`, or `NodeJS.*`.
5. **Browser & SSR safe.** Gate dev-only code with `isDevEnv()` from `lib/src/core/env.ts`. It reads `process.env.NODE_ENV` literally so bundlers can replace it, inside a `try/catch`. Never require `window`/`document` at module evaluation time.
6. **Prototype safety.** Always use `Object.prototype.hasOwnProperty.call(...)` when checking dynamic keys on plain objects and `Object.defineProperty` when populating snapshots keyed by arbitrary slice names.
7. **Sync root & `lib/` metadata.** Edit `README.md`, `CHANGELOG.md`, `llms.txt`, `AGENTS.md`, `SECURITY.md`, `skills/react-lens-cache/SKILL.md` and `docs/GUIDE.md` at the repo root, then run `pnpm docs:sync`. It mirrors them into `lib/` and regenerates `llms-full.txt` (llms.txt + GUIDE). Keep `version` aligned in both `package.json` and `lib/package.json`.
8. **Regression tests.** Every bug fix gets a test in `lib/src/__tests__/` (stale or wrong cached results go in `stale-results.test.tsx`). After touching a cache, also run the randomised comparison with plain selectors with more seeds: `FUZZ_ROUNDS=20000 pnpm --filter react-lens-cache exec vitest --run --testTimeout 600000 differential`. The GUIDE streaming recipe (including the frame-batching helper) is mirrored by tests, so keep both in sync. Numbers in docs come from `benchmark-counts.test.tsx`; never quote unmeasured numbers.
9. **Lockfile.** `pnpm-lock.yaml` is committed and CI uses `--frozen-lockfile`. After changing dependencies, run `pnpm install` and commit the lockfile.
10. **Proxy invariants.** A `Proxy` over a non-extensible object (frozen/sealed RTK/Immer state) must use an empty, extensible *lazy shadow* target (`createLazyShadow` in `createProxySelector.ts`): traps answer from the original object and mirror a property onto the shadow (as configurable) only when its descriptor is requested. Never copy all keys eagerly (O(n) per wrap) and never call `Object.isFrozen`/`isSealed` on state (they enumerate keys and trip `useSmartSelector`'s tracking proxy); use `Object.isExtensible`. Reset `tracking = false` in `finally`.
11. **Engines & peers are tested.** `engines.node >=18` is verified by the CI `node-18-dist` job (dist smoke; vitest needs Node 20+); the suite runs on Node 20, 22, 24 and 26. The oldest peers are verified by `peers-min`. Do not widen either range without a CI job.
12. **Supply chain.** GitHub Actions are pinned by full commit SHA with a version comment and use `persist-credentials: false`. Releases go through `.github/workflows/release.yml` (tag `v*`, npm trusted publishing with provenance). Never add an `NPM_TOKEN` secret or runtime dependencies.
