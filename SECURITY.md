# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.6.x` | Yes       |
| `1.5.x` | Security fixes only |
| `< 1.5` | No        |

## Reporting a Vulnerability

Please report suspected security vulnerabilities privately via GitHub Security Advisories at:
https://github.com/ytahirkose/redux-lens-cache/security/advisories/new

Or email the maintainer at `ytahirkose@gmail.com`.

Please include a minimal reproduction, affected version, and impact summary. Do not open a public issue for unpatched security vulnerabilities.

## Security Model & Guarantees

- **Zero runtime dependencies:** Reduces supply-chain attack surface to zero third-party runtime packages.
- **Reproducible builds:** `pnpm-lock.yaml` is committed and CI and the demo deploy install with `--frozen-lockfile`. `pnpm audit` reports no known vulnerabilities as of 1.6.0. CI checks the package with `publint` and `@arethetypeswrong/cli`, smoke-tests the built package on Node 18, and tests the oldest supported peers (redux 4, RTK 1.9, React 18, react-redux 8).
- **No network, filesystem, eval, or dynamic code execution:** Pure in-memory selector caching and React/Redux state tracking.
- **Prototype pollution defenses:**
  - `createEntityLens` uses `Object.prototype.hasOwnProperty.call` on both slice lookup and entity ID lookup, preventing phantom hits for `toString`, `constructor`, or `__proto__`.
  - `diffTopLevel` and `applyLensEnhancer({ paths })` compare own properties only via `Object.prototype.hasOwnProperty.call`.
  - `getLensMetrics(store)` writes `sliceDirtyCounts` via `Object.defineProperty` so even a slice key named `'__proto__'` cannot mutate `Object.prototype`.
  - `createSmartSelector` uses `Map` / `WeakMap` (never plain object maps) for cache storage.
- **Defensive snapshots & immutability:**
  - `getLensMetrics(store)` returns fresh defensive copies of `sliceDirtyCounts` and `lastDirty`.
  - `createEntityLens` freezes shared empty singletons (`EMPTY_IDS`, `EMPTY_ENTITIES_MAP`).
  - `createProxySelector` exposes read-only Proxies (`set`, `deleteProperty` and `defineProperty` traps throw a descriptive `TypeError`) and unwraps returned proxies. Frozen/sealed objects are wrapped with empty shadow targets that are filled lazily, one property at a time, only when the selector inspects descriptors (e.g. enumerates the object); state is never mutated, and a plain property read copies nothing.
- **Bounded memory & GC hygiene:**
  - `LRU`, `createSmartSelector` (`'lru'`), `createEntityLens`, and `createProxySelector` (`'lru'`) enforce bounded capacities.
  - `'weakmap'` modes use `WeakMap` references so discarded state objects can be garbage collected. In `createSmartSelector({ memoize: 'weakmap' })`, branches for primitive-only arguments (or a custom `key` returning primitives) are kept in a `Map` that is not size-bounded; use `'lru'` for unbounded primitive key spaces.
  - Unique Symbols use `WeakMap` on ES2023+ runtimes and fall back to per-selector Maps cleared by `clearCache()` on legacy ES2020 runtimes.
- **Dev logging caveat:** `LensProvider` `dev={{ log: true }}` is opt-in and logs dirty slice **keys** (never slice values) via `console.log`. Keep it disabled in production builds.
