# Changelog

## [1.6.7] - 2026-12-25

### Security
- **`createProxySelector` returned stale objects when the selector built a `Map`, a `Set` or a class instance from state objects**, e.g. `s => new Map(s.items.map(i => [i.id, i]))`. Only the fields read while building it were compared, so an item with the same `id` and a new `name` was missed. In server rendering, a selector at module level could return the objects of an earlier request this way. If you render such selectors on a server, update.

### Fixed
- **`useSmartSelector` without `slice` missed updates when the selector returned the whole state after reading a slice**, e.g. `s => (s.user.ready ? s : null)` or `s => ({ name: s.user.name, state: s })`.
- `useSmartSelector` did not update when an enhancer around `applyLensEnhancer` mapped `getState()` to another object. It now runs on every state change in that case.
- `createProxySelector` missed a change in `s.a === s.b` when the fields it had read stayed equal, and an array replaced by an object with the same items.
- `createProxySelector` dropped symbol keys from results that contain state objects, and copied state objects read out of a `Map` or `Set`.
- `Object.preventExtensions`, `Object.freeze` and `Object.setPrototypeOf` on a state object inside `createProxySelector` could change the state. They now throw the read-only error.

### Changed
- State objects inside `Map`s and `Set`s returned from `createProxySelector` are now the original objects instead of read-only proxies.
- `createProxySelector` recomputes in a few more cases, for example when a list it read is reordered.
- With a `slice` hint, returning the whole state now triggers the development warning about unlisted slices.

### Documentation
- Shorter README. It and the guide now say when the package does not make an app faster, with measurements.

## [1.6.6] - 2026-12-25

### Release Integrity
- Fix relative tarball path (`./$TGZ`) for npm 11 OIDC Trusted Publishing with SLSA provenance.
- Add `pnpm audit --audit-level=high` to CI and document releases in `RELEASING.md`.

## [1.6.5] - 2026-12-25

### Documentation
- Streamlined `README.md` for concise scannability and synced `lib/` documentation mirror.

## [1.6.4] - 2026-12-25

### Changed
- Hardened GitHub Actions workflows: split `deploy-demo.yml` into unprivileged `build` and privileged `deploy` jobs, added `--ignore-scripts` to `pnpm install`, and added `docs:sync`, tarball `SHA256SUMS`, and prerelease `--tag next` handling to `release.yml`.
- Converted relative README doc links to absolute GitHub URLs and synced `lib/` documentation mirror.

## [1.6.3] - 2026-12-24

### Fixed
- **`useSmartSelector` showed stale values after time travel in Redux DevTools** (jumping to, or importing, a state), until the next action. Slice versions now also follow states that the store serves without running the reducer. Apps without DevTools were not affected.

### Documentation
- `createProxySelector`: comparing two objects from the state (`t === s.active`) is not tracked; compare IDs.

## [1.6.2] - 2026-12-23

### Fixes
- **`shallowEqual` called any two `ArrayBuffer`s, `DataView`s, `WeakMap`s or `WeakSet`s equal.** Their contents are not own enumerable keys, so the key comparison found nothing to compare: `useSmartSelector(s => s.file.data, { shallow: true })` kept the old buffer after it was replaced. They now compare by reference (as `diffTopLevel` already did). More generally, two different objects without own enumerable keys are now equal only when both are plain objects or arrays (cross-realm and null-prototype plain objects included), so `SharedArrayBuffer`, `Blob`, `URL`, `Error`, `Headers` and classes holding only `#private` fields compare by reference too. Distinct instances that used to be "equal" are now "not equal", so they can no longer hide a change. **Behaviour change:** a selector that builds a new key-less instance on every call (`s => new URL(s.a.url)` with `shallow: true`) now yields a new reference whenever its slice changes. On its own that is one extra render per relevant dispatch (the hook still serves the memoized value while the slice versions are unchanged). But an effect that depends on that value and sets state re-runs on every render and can loop, which 1.6.1 hid by never reporting the change. Select the primitive (`s => s.a.url`) and build the instance in the component with `useMemo`, or memoize the selector (`createProxySelector`).
- **`shallowEqual` on typed arrays** compared items through `Object.keys`, which builds one string per index (about 700 ms for 5,000,000 items). Typed arrays now compare by constructor, length and an index loop with `Object.is` (NaN still equals NaN; `Uint8Array([1])` no longer equals `Int8Array([1])`; extra non-index properties on a typed array are no longer compared).

### Docs
- GUIDE "Known limitations": the per-top-level-key version maps of `applyLensEnhancer` cost about 100 bytes per key ever seen (1,000,000 keys ≈ 87 MB), and `applyLensEnhancer({ paths })` bounds them (other keys share the `__other__` version). `shallowEqual` compares class instances that have own keys by those keys only (react-redux parity).
- `SECURITY.md`: 1.6.1 and earlier were published manually (registry signatures, no provenance); provenance applies to releases made by `release.yml`.

### Tooling & CI
- The esbuild override moved from `package.json` (`pnpm.overrides`) to `pnpm-workspace.yaml`, and the root `package.json` pins `"packageManager": "pnpm@10.34.9"` (pnpm/action-setup reads it). Dependabot's pnpm ignored the old location, so its lockfiles dropped the override (esbuild 0.27.7, GHSA-g7r4-m6w7-qqqr) and failed `--frozen-lockfile`.
- Lockfile entries younger than the 7-day cooldown (lru-cache 11.6.4, tinyexec 1.6.0, tldts 7.6.10) re-resolved to older releases.
- Dev dependencies: eslint 10.17.0 + @eslint/js 10.0.1 (eslint 9 is no longer supported upstream), globals 17.15.0, vite 8.4.4 (example; vitest now shares it), eslint-plugin-react-refresh 0.5.8 (example). Dependabot ignores `@testing-library/jest-dom` majors until the vitest 5 migration (8.x requires the peer vitest >= 5; the locked 6.10.0 already declares Node >= 22 in `engines`, which pnpm does not enforce).

## [1.6.1] - 2026-12-22

### Fixes
- **Revoked proxies in state no longer make the library throw.** `createProxySelector`, `useSmartSelector` (auto-tracking and `shallow: true`), `shallowEqual`, `diffTopLevel` and `applyLensEnhancer` inspected values with `Array.isArray`/`Object.getPrototypeOf`/`instanceof`/`Object.keys`, which throw for a revoked `Proxy`. Revoked proxies are now opaque values compared by reference (a revoked root state counts as a whole-state change).
- Added regression tests: removing a top-level key (from the initial or preloaded state, with auto-tracking, a `slice` hint, a `paths` whitelist, or RTK `combineSlices` + `replaceReducer`) always reaches `useSmartSelector`.

### Docs
- GUIDE "Known limitations": `applyLensEnhancer` keeps a version and a dirty count for every top-level key it has ever seen, so a root reducer whose top-level keys are dynamic grows with each new key; nest dynamic keys under one slice instead. Also: descriptor values read with `Object.getOwnPropertyDescriptor(s, k).value` inside `createProxySelector` are not tracked; `s.__proto__` is the read-only tracked prototype inside proxy selectors; getters on state run again during cache checks; a proxy selector called inside another proxy selector re-runs on every outer evaluation (results stay correct).
- Server Components: the bundle starts with `"use client"`, so every export (including `applyLensEnhancer`, `createEntityLens`, `createSmartSelector`) is a client reference in RSC bundlers. Create the store and selectors in client modules.
- `SECURITY.md`: Node support policy and provenance; `CONTRIBUTING.md`: release through the tag-triggered trusted-publishing workflow.

### Tooling & CI
- GitHub Actions pinned by full commit SHA on their node24 majors (checkout v7.0.1, setup-node v7.2.0, pnpm/action-setup v6.1.1, configure-pages v6.0.0, upload-pages-artifact v5.0.1, deploy-pages v5.0.1); `persist-credentials: false`, job timeouts, CI concurrency, Pages permissions scoped to the deploy job, demo deploy on Node 24.
- Test matrix: Node 20, 22, 24 and 26. Node 20 is end-of-life but stays tested because `engines.node` is `>=18` (Node 18 keeps its dist smoke job).
- New `release.yml`: pushing a `v*` tag (which must be on `main` and match the package version) runs the checks and `npm pack` in a job without an OIDC token, then a separate `npm`-environment job publishes that tarball with `npm publish --provenance --ignore-scripts` through npm trusted publishing (OIDC), without a stored npm token. An already published version is skipped.
- New Dependabot config (npm + GitHub Actions, grouped, 7-day cooldown) and pnpm `minimumReleaseAge` of 7 days; `peers-min` and canary consumers install with `--ignore-scripts`.
- Dev dependencies: `@types/react` 19.3.4, `typescript-eslint` 8.76.0.

## [1.6.0] - 2026-12-22

### Fixes
- **`useSmartSelector` ignored `<Provider serverState>`.** Server rendering and hydration used the live store state, while `useSelector` uses `serverState`, so apps passing `serverState` could hit hydration mismatches. The hook now uses react-redux's `getServerState` for its server snapshot when it is set (react-redux >= 8), and the store state otherwise (unchanged). `equalityFn`/`shallow` also apply between the hydrated value and the first client snapshot, so a content-equal client state causes no extra post-hydration render (same render count as `useSelector` + `shallowEqual`).
- **`createProxySelector` inside `useSmartSelector` on a frozen root state** (a `createSlice`/Immer reducer used as the root reducer) enumerated every top-level key while wrapping the root. With a `slice` hint this gave a false `sliceCheck` warning (`the selector read "other", "(whole state)"`); with auto-tracking the first evaluation subscribed to every slice. Fixed by the lazy shadow targets below.
- **`useSmartSelector` auto-tracking leaked its tracking proxy** when the state was nested in the result (`s => [s]`, `s => ({ root: s })`). It is now replaced with the real state one level deep in extensible plain arrays/objects with at most 64 items/keys (the copy is built from property descriptors, so non-writable properties are preserved). Frozen, larger, deeper and `Map`/`Set` results are returned unchanged; see GUIDE "Known limitations".
- **Docs:** the GUIDE `createSmartSelector` example used `key: (items, category) => \`${items.length}:${category}\``, which returns stale results when `items` changes but keeps its length. The RTK Query recipe created an endpoint selector on every render. Both fixed.

### Performance
- **`createProxySelector` no longer copies frozen/sealed objects.** Non-extensible objects (RTK/Immer state) are wrapped with an empty, lazily filled shadow target instead of an eager descriptor-by-descriptor copy, so reading one entry of a large frozen dictionary is O(1) instead of O(keys). In a probe with 20,000 frozen entities and 200 forced recomputations, the selector's overhead over plain access dropped from ~1,170 ms to ~19 ms. The shadow decision uses `Object.isExtensible` (O(1)) instead of `Object.isFrozen`/`isSealed`.
- **`createEntityLens` is memoized on the `ids`/`entities` references** instead of the slice object. Changing a non-entity field of the slice (`status`, `error`) no longer produces new `selectAll`/`selectMany`/`selectWhere` arrays (RTK `getSelectors` parity), and `selectMany`/`selectWhere` keep their previous array when the entities they return are unchanged. Updating an entity or reordering `ids` still produces new arrays. No API change, but note: results are now keyed on the `ids`/`entities` **references**, so a reducer that mutates `entities`/`ids` in place and only returns a new slice object (a Redux anti-pattern; Immer/RTK reducers never do this) is no longer picked up by `selectById`/`selectAll`/`selectMany`/`selectWhere`.
- **`createEntityLens` list selectors** read `entities` directly instead of churning the per-slice `byId` LRU: `selectAll` over 20,000 entities is about 3.8× faster (probe: 343 ms → 90 ms for 50 update+select rounds; RTK `selectAll` 81 ms).

### Features
- **`stabilityCheck: 'once' | 'always' | 'never'`** on `useSmartSelector` (default **`'never'`**, opt-in, dev-only): calls the selector a second time with the same state and warns when the results are not equal (react-redux `stabilityCheck` parity). New type `StabilityCheckMode`.
- **`resetLensMetrics(store)`**: zeroes `totalDispatches`, `noopDispatches` and `sliceDirtyCounts` without touching slice versions.
- **`createEntityLens.withTypes<RootState>()(sliceKey, options?)`** infers the entity type from `RootState[sliceKey]`. New types `EntityOfSlice`, `CreateEntityLens`, `CreateEntityLensWithTypes`.
- Dev warnings and errors now name the selector (when it has a name) and link to the new [Troubleshooting](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#troubleshooting) section.
- TSDoc with `@example` on every runtime export (what editors and coding agents read in `dist/index.d.ts`).

### Docs & Demo
- **`dispatchTransition` docs corrected:** it does not make Redux-driven renders non-urgent. React renders `useSyncExternalStore` updates (`useSelector`, `useSmartSelector`) as blocking even inside `startTransition`; only `useState`/`useReducer` updates in the callback become transition updates. Runtime behaviour is unchanged.
- The GUIDE benchmark table is replaced with deterministic counts from `benchmark-counts.test.tsx` (52 components, 10 keystrokes: 520 vs 10 selector executions, 10 renders in both cases). `examples/rtk-app` performance notes are rewritten with these reproducible numbers; the stale `test-performance.js` (it drove UI that no longer exists) is removed and the Vite-template README is replaced.
- New GUIDE sections: server rendering & `serverState`, frame-batched token streaming, Troubleshooting, Known limitations. Documented the `createProxySelector` identity caveat (`indexOf`/`includes`/`===` against outside references), unbounded primitive branches in `createSmartSelector({ memoize: 'weakmap' })`, and `Infinity`/`NaN` fallbacks for `maxSize`/`cacheSize`.
- README comparison now includes react-redux `useSelector` and `react-tracked`, plus a "when not to use" note. `llms.txt` gains a correct-vs-incorrect usage table; npm vs repository naming is stated in llms.txt, AGENTS.md and the skill.
- `CONTRIBUTING.md` rewritten for the pnpm workspace; `SECURITY.md` updated (read-only traps throw, lazy shadows, weakmap bounds).
- Demo: new "Toggle `rows.status`" button showing that `selectAll`/`selectMany` keep their arrays when a non-entity field changes; version strings bumped to 1.6.0.

### Tooling & CI
- `engines.node` stays `>=18` and is now verified: the `node-18-dist` job smoke-tests the built package on Node 18 (`lib/scripts/smoke-dist.mjs`, no test runner needed; vitest 4 itself requires Node 20+). The test suite runs on Node 20, 22 and 24.
- New `peers-min` job: installs the packed tarball with the oldest supported peers (redux 4, RTK 1.9, React 18, react-redux 8), type-checks a consumer file without `skipLibCheck` and runs the smoke test on Node 22 and 18.
- New informational `next-peers-canary` job (`continue-on-error`) for `react-redux@next` / `@reduxjs/toolkit@next` (ESM-only).
- Test files are now type-checked (`typecheck:test`; fixed one hidden type error). CI also runs `publint --strict`, `@arethetypeswrong/cli` (the `.txt` subpaths excluded), a docs-sync drift check and a 9 KiB gzip bundle budget. ESM bundle: 7,435 → 8,037 bytes gzip.
- Dev dependency `jsdom` 26 → 29 to clear a new high-severity `parse5` advisory (GHSA-wp8c-jm64-5g84, dev/test only; the published package has no runtime dependencies). `pnpm audit` is clean again.

## [1.5.0] - 2026-12-21

### Fixes
- **`useSmartSelector({ slice: [] })`** froze the selected value forever (an empty version list always "matched"). An empty array now means automatic slice tracking, like omitting `slice`.
- **`createEntityLens`:** `selectAll`, `selectMany(ids)` and `selectWhere(...)` returned a new `[]` on every call when the entity slice was missing, which triggers react-redux `useSelector` stability-check warnings and needless re-renders. They now return a shared, frozen empty array.
- **`createProxySelector`:** mutating state inside a selector (`s.items.sort()`, `delete s.a`, `Object.defineProperty`) now throws a `TypeError` explaining that state is read-only inside selectors. Previously it was silently ignored in sloppy-mode code and produced an opaque proxy-trap error in strict mode.
- **Dev-mode detection:** `LensProvider`'s missing-Provider warning was gated on `typeof process !== 'undefined'`, so it never fired in Vite and other browser dev builds. Dev checks now read `process.env.NODE_ENV` literally (bundlers can replace it) inside a `try/catch`, and are skipped when neither `process` nor a bundler replacement exists.
- **`useSmartSelector` typing:** `slice` accepts readonly arrays (`as const` tuples).

### Features
- **Dev-only slice-hint check (`sliceCheck: 'once' | 'always' | 'never'`, default `'once'`):** when `slice` is given, `useSmartSelector` verifies on its first computation (non-production builds only) that the selector reads no other top-level slices, and `console.warn`s with the missing keys. A wrong hint previously made components silently miss updates.
- **`useSmartSelector.withTypes<RootState>()`** (react-redux `useSelector.withTypes` parity). Typed hooks from `withTypes` and `createTypedSmartSelectorHook` now type-check `slice` against the top-level keys of `RootState`.
- **`context` option** on `useSmartSelector` for apps using `<Provider context={MyContext}>`.
- New exported types: `UseSmartSelector`, `TypedUseSmartSelector`, `SliceCheckMode`.
- The error thrown outside a `<Provider>` is clearer.

### Tooling, CI & Security
- Cleared all `pnpm audit` advisories in dev dependencies: `vitest` 3 → 4.1.12 (fixes `tinypool` critical and `@vitest/mocker` moderate), and `esbuild` overridden to `>=0.28.1`. The published package still has zero runtime dependencies.
- `pnpm-lock.yaml` is now committed, and CI and the Pages deploy install with `--frozen-lockfile`, so builds are reproducible.
- CI now runs on Node 20, 22 and 24 and:
  - checks the `"use client"` banner in the dist and the tarball contents;
  - builds the example app;
  - has a React 18 + react-redux 8 compatibility job.
- Added an SSR (`renderToString`) regression test.

### Docs & Demo
- The demo has a new **AI chat token-streaming** panel: 200 streamed tokens cause 200 recomputations with a plain selector and 1 with `createProxySelector`.
- README, GUIDE, `llms.txt`, the new `llms-full.txt` (exported as `react-lens-cache/llms-full.txt`), `AGENTS.md` and the agent skill now cover the new options and include a streaming-chat recipe.

## [1.4.0] - 2026-12-20

### Features
- **`createProxySelector(selector, options?)`** (`proxy-memoize` parity): Tracks only accessed nested properties with a read-only `Proxy`, reusing memoized results when unrelated sibling keys or high-frequency AI streaming buffers mutate. Supports `maxSize` (default `10`), `memoize: 'lru' | 'weakmap'`, `equalityFn`, `.clearCache()`, and `.getStats()`. Safely handles frozen/sealed RTK/Immer state via shadow copies, Proxy invariants, cyclic inputs/outputs, `in` / `Object.keys` / spread / `getOwnPropertyDescriptor` / `getPrototypeOf`, non-proxyable built-ins (`Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer`, typed arrays, private-field class instances), and proxy unwrapping with `compareRef` identity invalidation.
- **`memoize?: 'lru' | 'weakmap'` on `createSmartSelector`** (Reselect v5 parity): Adds GC-friendly WeakMap-trie memoization keyed by object/function/unique-symbol references with safe `Map` + `-0` branch fallback for primitives. Keeps `'lru'` as the default (100% backwards-compatible).
- **`getLensMetrics(store)`**: Returns a defensive, JSON-serializable snapshot `{ version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }` backed by a `WeakMap<LensMeta, InternalLensMetrics>`. Returns a zeroed snapshot gracefully for stores without `applyLensEnhancer` (or `null`/`undefined`).
- **AI Discoverability & Trust Files**: Added `llms.txt` (exported at `react-lens-cache/llms.txt`), `AGENTS.md`, `SECURITY.md`, and `skills/react-lens-cache/SKILL.md` at both repo root and inside `lib/` (shipped in the npm tarball).

### Fixes & Security Hardening
- **RSC / Next.js App Router directive:** Added `"use client";` banner at byte 0 of both `dist/index.js` and `dist/index.cjs`.
- **`createEntityLens` prototype safety:** Guarded slice lookup (`state[sliceKey]`) and entity lookup (`slice.entities[id]`) with `Object.prototype.hasOwnProperty.call` so `'toString'`, `'constructor'`, and `'__proto__'` no longer return prototype properties. Froze shared empty singletons (`EMPTY_IDS`, `EMPTY_ENTITIES_MAP`).
- **`applyLensEnhancer` & `diffTopLevel`:** Replaced `for..in` in `otherKeysChanged` with `Object.keys` + `hasOwnProperty` (ignoring inherited properties and detecting non-whitelisted keys added with `undefined`). Used `hasOwnProperty` in `diffTopLevel` and handled non-plain built-ins (`Date`, `RegExp`, `Map`, `Set`, `ArrayBuffer`, typed arrays). Fixed `@@INIT` guard (`ready = true` after `createStore`) so `totalDispatches` starts at `0` even with `preloadedState`. Made `replaceReducer` atomic when `nextReducer` throws and avoided double-bumping `meta.version`. Populated `metrics.sliceDirtyCounts` via `Object.defineProperty` to stay immune to `'__proto__'` keys.
- **`shallowEqual`:** Now distinguishes arrays vs plain objects and compares `Date`, `RegExp`, `Map`, and `Set` contents instead of treating distinct instances with zero own keys as equal.
- **`useSmartSelector`:** Checked `committed.store === store` so switching `<Provider store={...}>` never returns a stale cached value from a previous store with matching slice versions. Reset `tracking = false` in `finally` on throwing selectors, skipped Proxy wrapping for non-plain root state (e.g. `Map`), treated symbol property accesses on root state as `ROOT_KEY`, copied `opts.slice` arrays defensively, and length-prefixed `explicitSliceKey` to prevent `\0` collisions.
- **`createSmartSelector`:** Eliminated unbounded module-level `symbolIds` retention by feature-detecting ES2023 WeakMap symbol keys and falling back to per-selector Maps cleared by `clearCache()` on legacy ES2020 engines. Fixed `ttl <= 0` / `Infinity` / `NaN` handling so expired/zero TTL entries never evict live entries, and fixed `.invalidate()` on already-expired entries to return `false` and report `'expired'`.
- **`logLastDirty`:** Guarded against `undefined`/`null` store inputs.

## [1.3.0] - 2026-12-13

### Fixes
- **`applyLensEnhancer({ paths })`:** top-level keys outside the whitelist previously never received a version, so selectors reading them stayed at version `0` and served stale values forever. Non-whitelisted changes now bump a shared `__other__` catch-all version that those selectors depend on (`LensMeta.paths` exposes the whitelist).
- **`useSmartSelector`:** `getSnapshot` is now a pure, closure-memoized function of (state, slice versions, selector, slice hint); refs are only written in an effect after commit, so discarded concurrent renders no longer corrupt the cache. A stable selector no longer recomputes when only an inline `equalityFn` changes.
- **`useSmartSelector` auto-tracking:** `'key' in state` is now tracked, enumerating the state (`Object.keys`, spread) depends on the whole state, and a selector returning the state itself (`s => s`) gets the real state instead of the internal tracking Proxy.
- **`createSmartSelector` keys:** distinct Symbols with the same description (`Symbol('a')`) no longer collide, and `-0` / `0` are now distinct keys (`Object.is` semantics).
- **`createSmartSelector` TTL:** expired entries are pruned on cache writes, `.cacheSize` and `.getStats()` (so they no longer count toward capacity or push live entries out).
- **`lastDirty`:** a dispatch that does not change state now clears `store.__lens.lastDirty` instead of keeping the previous dispatch's slices.
- **Package `exports`:** CommonJS consumers now resolve `./dist/index.d.cts` types (`require` condition) instead of the ESM `.d.ts`; `./package.json` is exported.
- **Peer dependencies:** removed `react-dom` (never imported by the library).
- **Package contents:** `lib/LICENSE` added so the published tarball actually ships the license listed in `files`.
- **Example app (`examples/rtk-app`):** removed stale `tsc`-emitted `src/App.js`, `src/main.js`, `src/store.js` and `vite.config.js` (Vite resolved `./App`/`./store` to these `.js` files ahead of the `.tsx`/`.ts` sources); `tsconfig.json` now uses project references so `tsc -b` no longer emits next to sources; fixed `store.ts` (the same slice reducer was mounted under three keys) and the TS errors this exposed; ignored the generated files.

### Features
- **`LensProvider dev={{ log: true, label? }}`** is now wired: it logs the dirty slices (`logLastDirty`) after every state-changing dispatch. `useLensConfig()` returns the normalized config.
- **`dispatchTransition(dispatch, work)`:** `work` may be a callback that now receives `dispatch`, a single action, or an array of actions. Existing zero-argument callbacks keep working.
- **`createEntityLens`:** `selectById(id)` and `selectMany(ids)` return cached, referentially stable selectors per argument (bounded by `maxSize`), so inline use in render no longer creates a new selector each time.
- **`LRU.keys()`** iterator; new exported types `SmartSelectorEvictReason`, `TransitionWork`, `LensConfig`, `LensProviderProps`.

### Behaviour changes
- `createSmartSelector` `onEvict` now fires for every removal with a third `reason` argument: `'capacity' | 'expired' | 'invalidated' | 'cleared'` (previously capacity evictions only).
- `dispatchTransition` callbacks receive `dispatch` as their first argument; non-function values are dispatched.
- With `paths`, selectors reading non-whitelisted keys now update (and recompute when any non-whitelisted key changes).

### Docs
- GUIDE API tables now cover `selectAll`, `selectEntities`, `selectWhere`, `ttl`, `onEvict`, `has`, `invalidate`, `LensProvider` and `dispatchTransition`; entity caches are documented as per slice *object* (not per version); dev logging is documented as actually wired.
- Root `CHANGELOG.md` and `lib/CHANGELOG.md` are reconciled (identical).

## 1.2.0 - 2026-12-07

### Fixes
- **Dynamic Conditional Slice Tracking (`useSmartSelector`):** Replaced render-time `trackAccessedSlices` + raw `selector` evaluation with a single-pass `evaluateAndTrackSlices` on initial snapshot or cache miss (slice version change, selector identity change, or explicit slice change). Newly discovered conditional slices are now tracked immediately without stale cache hits, while cache hits remain O(1) with zero Proxy allocations.

### Features
- **`LRU` Eviction Callback:** Added optional `onEvict?: (key: K, value: V) => void` parameter to `LRU` constructor (and `peek(k)` helper).
- **`createSmartSelector` TTL, Eviction & Cache Controls:** Extended `SmartSelectorOptions` with optional `ttl?: number` (ms) and `onEvict?: (key: K, value: R) => void`, and added `.has(...args): boolean` and `.invalidate(...args): boolean` methods.
- **`createEntityLens` Selectors:** Added `selectAll`, `selectEntities`, and `selectWhere(predicate, cacheKey?)` (memoized per slice object via `WeakMap` + `LRU`).

## 1.1.0 - 2026-12-05

### Features
- **Normalized Entity Selectors (`createEntityLens`):** Added `createEntityLens<TState, TEntity, K>(sliceKey, options?)` for Redux Toolkit `createEntityAdapter` slices (`{ ids, entities }`), exposing `selectById`, `selectIds`, `selectTotal`, and `selectMany` backed by per-slice `WeakMap` + bounded `LRU` caching (`maxSize`, default `500`). Unrelated slice dispatches never recompute lookups and `selectMany()` preserves stable array references until the entity slice or requested IDs change.
- **Interactive 5,000-Row Stress Benchmark (`demo/index.html`):** Added a real browser JS benchmark comparing Naive `useSelector` array/filter computation (250,000 wasted recomputations over 50 unrelated dispatches) against `react-lens-cache` (`0` wasted recomputations) with live elapsed time and speedup metrics.
- **Documentation:** Added Redux Toolkit `createEntityAdapter` and RTK Query recipes in `docs/GUIDE.md`.

## 1.0.0 - 2026-12-05

### Release Highlights
- **1.0.0 Production Release:** Graduated `react-lens-cache` out of `0.x` with full React 18/19 and Redux Toolkit 2 support.
- **Collision-Free Selector Cache Keys:** Updated `createSmartSelector` argument serialization to use length-prefixed string tokens (`s<len>:`) and a distinct `bi:` BigInt prefix so pipe-delimited string combinations can never collide.
- **Browser-Safe `LensProvider`:** Guarded `process.env.NODE_ENV` check with `typeof process !== 'undefined'` for native browser ESM environments without bundler polyfills.
- **Dynamic Slice Tracking Polish:** `useSmartSelector` now re-tracks accessed slices automatically if `opts.slice` transitions from an explicit slice hint back to `undefined`.
- **Safe `LRU` Capacity:** Clamped non-finite `LRU` limits safely to default `200` (min `1`).
- **Interactive Demo & Docs:** Added interactive side-by-side Redux comparison + LRU inspector (`demo/index.html`) deployed to GitHub Pages, slimmed package `README.md`, and published full `docs/GUIDE.md`.

## 0.2.0 - 2026-12-05

### Fixes
- **Critical Synchronous Dispatch Fix:** `applyLensEnhancer` now tracks slice versions inside a wrapped reducer (and `replaceReducer`) before Redux notifies `store.subscribe()` listeners, eliminating missed updates on first dispatch.
- **Production & Multi-Slice Auto-Tracking:** Replaced dev-only single-key inference with production-safe multi-slice Proxy access tracking in `useSmartSelector`.
- **Plain Redux Fallback:** `useSmartSelector` now works seamlessly even when `applyLensEnhancer` is not attached to the store.
- **Prop-Dependent Selectors & `undefined` Values:** Inline selectors closing over changing props always recompute when the selector changes, and `undefined` selected values no longer bypass equality checks.
- **Safe Cache Keys in `createSmartSelector`:** Replaced `JSON.stringify(args)` with a `WeakMap`-backed identity serializer so circular objects, functions, and BigInts never throw.

### Features
- Added `createTypedSmartSelectorHook<RootState>()` for ergonomic TypeScript usage.
- Added `slice?: string | string[]` multi-slice hint support in `useSmartSelector`.
- Added `.clearCache()`, `.cacheSize`, `.getStats()` on `createSmartSelector` and `.has()`, `.delete()`, `.clear()`, `.size` on `LRU`.
- Removed duplicate root source files, standardized package `exports` map, and added a full Vitest + React Testing Library test suite.
