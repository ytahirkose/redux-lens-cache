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

## Commands

This repository uses pnpm workspaces. Run commands from the repo root:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

(If corepack blocks bare `pnpm`, run with `npm_config_manage_package_manager_versions=false`.)

## Invariants & Conventions

1. **Zero runtime dependencies.** Keep `lib/package.json` free of `dependencies`.
2. **100% backwards compatibility.** Never remove or break existing public exports or option defaults.
3. **Byte-0 `"use client";` directive.** `lib/tsup.config.ts` sets `banner: { js: '"use client";' }` so both `lib/dist/index.js` and `lib/dist/index.cjs` start with `"use client";` at byte 0.
4. **No Node-only declaration leaks.** Published `.d.ts`/`.d.cts` must never reference `Buffer`, `BufferEncoding`, or `NodeJS.*`.
5. **Browser & SSR safe.** Guard any `process.env` reads with `typeof process !== 'undefined'`. Never require `window`/`document` at module evaluation time.
6. **Prototype safety.** Always use `Object.prototype.hasOwnProperty.call(...)` when checking dynamic keys on plain objects and `Object.defineProperty` when populating snapshots keyed by arbitrary slice names.
7. **Sync root & `lib/` metadata.** Keep `README.md`, `CHANGELOG.md`, `llms.txt`, `AGENTS.md`, `SECURITY.md`, and `skills/react-lens-cache/SKILL.md` synchronized between repo root and `lib/`. Keep `version` aligned in both `package.json` and `lib/package.json`.
8. **Proxy invariants.** Any `Proxy` wrapping frozen/sealed/non-configurable state (such as RTK/Immer dev state) must use a mutable shadow copy or return raw leaf values to avoid `TypeError`. Reset `tracking = false` in `finally`.
