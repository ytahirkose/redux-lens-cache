# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.6.x` | Yes (latest: 1.6.7) |
| `1.5.x` | Security fixes only |
| `< 1.5` | No        |

## Reporting a Vulnerability

Please report suspected security vulnerabilities privately via GitHub private vulnerability reporting ("Report a vulnerability" on the Security tab) at:
https://github.com/ytahirkose/redux-lens-cache/security/advisories/new

Or email the maintainer at `ytahirkose@gmail.com`.

Please include a minimal reproduction, the affected version and the impact. Do not open a public issue for an unpatched vulnerability.

This project has one maintainer. Expect a first answer within a week.

## Node.js support policy

The published package supports `engines.node >=18` (it has no Node-specific code). CI runs the test
suite on Node 20, 22, 24 and 26 and smoke-tests the built package on Node 18. Node 18 and 20 are
end-of-life upstream; they stay in CI as long as the `engines` range includes them, and narrowing the
range would be a semver-major change.

## Release integrity

Releases are published by the `release.yml` GitHub Actions workflow from a `v*` tag, through npm
trusted publishing (OIDC) with a provenance attestation (1.6.1 and earlier were published manually
and carry registry signatures but no provenance), so no long-lived npm token is stored in the
repository. Verify with `npm audit signatures` or the provenance badge on npmjs.com. GitHub Actions are
pinned by commit SHA, and dependency updates wait 7 days (Dependabot cooldown, pnpm
`minimumReleaseAge`).

## Security Model & Guarantees

- **No runtime dependencies.** Installing the package adds no third-party code and runs no install scripts.
- **Reproducible builds:** `pnpm-lock.yaml` is committed and CI and the demo deploy install with `--frozen-lockfile`. CI runs `pnpm audit`. CI checks the package with `publint` and `@arethetypeswrong/cli`, smoke-tests the built package on Node 18, and tests the oldest supported peers (redux 4, RTK 1.9, React 18, react-redux 8).
- **No network or filesystem access, no `eval`, no telemetry.** The package works under a strict Content Security Policy and with Trusted Types. `getLensMetrics` only counts in memory.
- **Caches on a server:** selectors created at module level are shared by all requests of a process. Results are looked up by the state or arguments they were computed from, so one request does not see another's data, with two exceptions you control: a custom `key` in `createSmartSelector` must include everything that differs between users, and `createProxySelector` must not return functions or class instances that hold state. Up to and including 1.6.6, a `createProxySelector` that returned a `Map` or `Set` of state objects could serve the objects of an earlier request; see the changelog.
- **Prototype pollution defenses:**
  - `createEntityLens` uses `Object.prototype.hasOwnProperty.call` on both slice lookup and entity ID lookup, preventing phantom hits for `toString`, `constructor`, or `__proto__`.
  - `diffTopLevel` and `applyLensEnhancer({ paths })` compare own properties only via `Object.prototype.hasOwnProperty.call`.
  - `getLensMetrics(store)` writes `sliceDirtyCounts` via `Object.defineProperty` so even a slice key named `'__proto__'` cannot mutate `Object.prototype`.
  - `createSmartSelector` uses `Map` / `WeakMap` (never plain object maps) for cache storage.
  - The library never writes along tracked paths: `createProxySelector` only reads, its write traps throw, and result copies are built with `Object.defineProperty` / `Object.create(proto, descriptors)`, so an own `__proto__` key stays an own key.
- **Defensive snapshots & immutability:**
  - `getLensMetrics(store)` returns fresh defensive copies of `sliceDirtyCounts` and `lastDirty`.
  - `createEntityLens` freezes shared empty singletons (`EMPTY_IDS`, `EMPTY_ENTITIES_MAP`).
  - `createProxySelector` exposes read-only Proxies (`set`, `deleteProperty` and `defineProperty` traps throw a descriptive `TypeError`) and unwraps returned proxies. Frozen/sealed objects are wrapped with empty shadow targets that are filled lazily, one property at a time, only when the selector inspects descriptors (e.g. enumerates the object); state is never mutated, and a plain property read copies nothing.
- **Bounded memory & GC hygiene:**
  - `LRU`, `createSmartSelector` (`'lru'`), `createEntityLens`, and `createProxySelector` (`'lru'`) enforce bounded capacities.
  - `applyLensEnhancer` keeps one version and one dirty count per top-level key it has ever seen (removed keys are kept so selectors always notice the removal). Bounded for fixed root reducers (`combineReducers`, `configureStore`, `combineSlices`); a root reducer with ever-changing top-level keys grows with every new key (about 100 bytes per key), so nest dynamic keys under one slice or pass `applyLensEnhancer({ paths })`, which keeps every other key under one shared version.
  - `'weakmap'` modes use `WeakMap` references so discarded state objects can be garbage collected. In `createSmartSelector({ memoize: 'weakmap' })`, branches for primitive-only arguments (or a custom `key` returning primitives) are kept in a `Map` that is not size-bounded; use `'lru'` for unbounded primitive key spaces.
  - Unique Symbols use `WeakMap` on ES2023+ runtimes and fall back to per-selector Maps cleared by `clearCache()` on legacy ES2020 runtimes.
- **Dev logging caveat:** `LensProvider` `dev={{ log: true }}` is opt-in and logs dirty slice **keys** (never slice values) via `console.log`. Keep it disabled in production builds.
