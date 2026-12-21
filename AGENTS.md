# AGENTS.md — react-lens-cache

Repository instructions for AI coding agents working on `redux-lens-cache` (`react-lens-cache`).

## Layout

- `lib/` — Publishable npm package (`react-lens-cache`). Run `npm publish` from `lib/` only.
  - `lib/src/core/` — Pure framework-agnostic core: `lru.ts`, `shallow.ts`, `types.ts`, `createProxySelector.ts`.
  - `lib/src/redux/` — Store enhancer (`applyLensEnhancer.ts`) and normalized entity helper (`createEntityLens.ts`).
  - `lib/src/react/` — React hooks & provider: `useSmartSelector.ts`, `createSmartSelector.ts`, `LensProvider.tsx`.
  - `lib/src/transition/` — `dispatchTransition.ts`.
  - `lib/src/devtools/` — `log.ts`, `metrics.ts`.
  - `lib/src/__tests__/` — Vitest + React Testing Library tests.
  - `lib/dist/` — Built ESM (`.js`), CJS (`.cjs`), and declarations (`.d.ts`, `.d.cts`).
- `demo/index.html` — Standalone interactive demo deployed to GitHub Pages.
- `docs/GUIDE.md` — Extended API and recipe documentation.
- `examples/rtk-app/` — Example Vite + RTK app.
- `scripts/sync-docs.mjs` — Mirrors root docs into `lib/` and builds `llms-full.txt` (`pnpm docs:sync`).

## Commands

This repository uses pnpm workspaces. Run commands from the repo root:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm docs:sync   # after editing root docs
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
8. **Regression tests.** Every bug fix gets a test in `lib/src/__tests__/` (current release file: `v1.5.test.tsx`). The GUIDE streaming recipe is mirrored by a test, so keep both in sync.
9. **Lockfile.** `pnpm-lock.yaml` is committed and CI uses `--frozen-lockfile`. After changing dependencies, run `pnpm install` and commit the lockfile.
10. **Proxy invariants.** Any `Proxy` wrapping frozen/sealed/non-configurable state (such as RTK/Immer dev state) must use a mutable shadow copy or return raw leaf values to avoid `TypeError`. Reset `tracking = false` in `finally`.
