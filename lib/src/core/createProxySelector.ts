import { isPlainObjectOrArray } from './shallow';
import { TROUBLESHOOTING_URL } from './docs';

export interface ProxySelectorOptions<R = any> {
  /**
   * Maximum number of tracked snapshots retained in `'lru'` mode (default: `10`).
   * Ignored in `'weakmap'` mode.
   */
  maxSize?: number;
  /**
   * Caching strategy:
   * - `'lru'` (default): bounded LRU list of tracked access trees (reuses results across switching inputs).
   * - `'weakmap'`: GC-friendly WeakMap cache keyed by root input object references, plus a single
   *   last-access-tree fast path so consecutive streaming updates still skip recomputation.
   */
  memoize?: 'lru' | 'weakmap';
  /**
   * Optional equality comparator used to preserve the previous result reference when a recomputed
   * result is considered equal (default: `Object.is`).
   */
  equalityFn?: (a: R, b: R) => boolean;
}

export interface ProxySelectorFunction<S, R> {
  (state: S): R;
  /** Clears cached snapshots and resets hit/miss counters. */
  clearCache: () => void;
  /** Returns cache telemetry (`size` is `0` in `'weakmap'` mode). */
  getStats: () => { hits: number; misses: number; size: number };
}

interface PropRecord {
  exists: boolean;
  value: unknown;
  child?: TrackNode;
}

interface DescRecord {
  exists: boolean;
  enumerable: boolean;
  configurable: boolean;
  writable: boolean;
  isAccessor: boolean;
}

interface TrackNode {
  props?: Map<PropertyKey, PropRecord>;
  hasProps?: Map<PropertyKey, boolean>;
  ownKeys?: PropertyKey[];
  descs?: Map<PropertyKey, DescRecord>;
  hasProto?: boolean;
  proto?: object | null;
  /** True when the proxied object itself reached the caller (reference identity matters). */
  compareRef?: boolean;
  /** True when the same object was read at more than one place in the state. */
  shared?: boolean;
  isArray?: boolean;
}

interface Tracked {
  proxy: object;
  node: TrackNode;
  /** Already read from some property. */
  placed: boolean;
}

function isEmptyNode(node: TrackNode): boolean {
  return (
    !node.props &&
    !node.hasProps &&
    !node.ownKeys &&
    !node.descs &&
    !node.hasProto
  );
}

interface CacheRecord<R> {
  root?: unknown;
  rootProxyable: boolean;
  node: TrackNode;
  /** Every object tracked by this evaluation, to notice when a tracked object moved elsewhere. */
  nodes?: WeakMap<object, TrackNode>;
  result: R;
}

/**
 * Creates an empty, extensible stand-in target for a non-extensible (frozen/sealed/
 * `preventExtensions`) object. Proxy invariants only constrain what a trap may report about
 * properties that exist on the *target*; an empty shadow therefore lets the traps report the
 * original object's keys and descriptors without copying them. Properties are defined on the
 * shadow lazily (as configurable) only when a descriptor is requested, so wrapping a large
 * frozen dictionary stays O(1) instead of O(keys).
 */
function createLazyShadow(orig: object): object {
  const proto = Object.getPrototypeOf(orig);
  if (Array.isArray(orig)) {
    const copy = new Array(orig.length);
    if (proto !== Array.prototype) Object.setPrototypeOf(copy, proto);
    return copy;
  }
  return Object.create(proto);
}

function readOnlyError(op: string, prop?: PropertyKey): TypeError {
  return new TypeError(
    `[react-lens-cache] createProxySelector: cannot ${op}${prop === undefined ? '' : ` property ${String(prop)}`} - state is ` +
      'read-only inside selectors. Copy before mutating (e.g. `[...s.items].sort()`, `{ ...s.user }`). ' +
      `See ${TROUBLESHOOTING_URL}`
  );
}

/**
 * `true` when every read recorded in `node` gives the same answer on `next`.
 *
 * Selectors may compare two state objects (`s.selected === s.items[0]`), which a proxy cannot see.
 * The result is therefore only reused while tracked objects keep their identity relations: an
 * object read at two places must not change, and two different ones must not become the same.
 */
function isNodeUnchanged(
  node: TrackNode,
  next: unknown,
  nodes: WeakMap<object, TrackNode> | undefined,
  visited: Map<object, TrackNode>,
  isRoot = false
): boolean {
  if (!isPlainObjectOrArray(next)) return false;
  if (node.compareRef) return false;
  if (!isRoot && isEmptyNode(node)) return false;
  if (Array.isArray(next) !== node.isArray) return false;

  const seenAs = visited.get(next);
  if (seenAs) return seenAs === node;
  visited.set(next, node);

  if (node.hasProto && Object.getPrototypeOf(next) !== node.proto) {
    return false;
  }

  if (node.ownKeys) {
    const nextKeys = Reflect.ownKeys(next);
    if (nextKeys.length !== node.ownKeys.length) return false;
    for (let i = 0; i < nextKeys.length; i++) {
      if (!Object.is(nextKeys[i], node.ownKeys[i])) return false;
    }
  }

  if (node.hasProps) {
    for (const [prop, existed] of node.hasProps) {
      if (Reflect.has(next, prop) !== existed) return false;
    }
  }

  if (node.descs) {
    for (const [prop, rec] of node.descs) {
      const d = Object.getOwnPropertyDescriptor(next, prop);
      if (!d) {
        if (rec.exists) return false;
        continue;
      }
      if (!rec.exists) return false;
      const isAccessor = 'get' in d || 'set' in d;
      if (
        d.enumerable !== rec.enumerable ||
        d.configurable !== rec.configurable ||
        Boolean(d.writable) !== rec.writable ||
        isAccessor !== rec.isAccessor
      ) {
        return false;
      }
    }
  }

  if (node.props) {
    for (const [prop, rec] of node.props) {
      const nextExists = Reflect.has(next, prop);
      if (nextExists !== rec.exists) return false;
      if (!nextExists) continue;
      const nextVal = Reflect.get(next, prop);
      if (Object.is(nextVal, rec.value)) continue;
      if (rec.child && isPlainObjectOrArray(nextVal)) {
        // A cycle back to an object that is already being compared.
        if (visited.get(nextVal) === rec.child) continue;
        if (rec.child.shared || nodes?.has(nextVal)) return false;
        if (!isNodeUnchanged(rec.child, nextVal, nodes, visited)) return false;
        continue;
      }
      return false;
    }
  }

  return true;
}

/** `'map'` / `'set'` for plain `Map`s and `Set`s, which can be copied (subclasses cannot). */
function collectionKind(x: object): 'map' | 'set' | undefined {
  try {
    const proto = Object.getPrototypeOf(x);
    // `has` throws unless `x` really is one (e.g. for `Object.create(Map.prototype)`).
    if (proto === Map.prototype) return Map.prototype.has.call(x, 0), 'map';
    if (proto === Set.prototype) return Set.prototype.has.call(x, 0), 'set';
  } catch {
    // Not a collection, or a revoked proxy: opaque.
  }
  return undefined;
}

/**
 * Class instances cannot be copied, so tracked objects stored in their fields stay proxies.
 * Mark those objects, so that the instance is rebuilt when one of them is replaced.
 */
function markInstanceFields(
  instance: object,
  proxyToOrig: WeakMap<object, object>,
  origToNode: WeakMap<object, TrackNode>
): void {
  try {
    for (const key of Object.keys(instance)) {
      const field: unknown = Object.getOwnPropertyDescriptor(instance, key)?.value;
      const orig = typeof field === 'object' && field !== null ? proxyToOrig.get(field) : undefined;
      const node = orig && origToNode.get(orig);
      if (node) node.compareRef = true;
    }
  } catch {
    // Revoked proxy: opaque.
  }
}

function containsProxy(
  value: unknown,
  proxyToOrig: WeakMap<object, object>,
  origToNode: WeakMap<object, TrackNode>,
  rawObjects: WeakSet<object>,
  seen: WeakSet<object>
): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as object;
  if (proxyToOrig.has(obj)) return true;
  if (rawObjects.has(obj) || seen.has(obj)) return false;
  seen.add(obj);
  const check = (v: unknown): boolean => containsProxy(v, proxyToOrig, origToNode, rawObjects, seen);
  if (!isPlainObjectOrArray(obj)) {
    const kind = collectionKind(obj);
    if (kind === 'map') {
      for (const [k, v] of obj as unknown as Map<unknown, unknown>) if (check(k) || check(v)) return true;
    } else if (kind === 'set') {
      for (const v of obj as unknown as Set<unknown>) if (check(v)) return true;
    } else {
      markInstanceFields(obj, proxyToOrig, origToNode);
    }
    return false;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(obj, i)) continue;
      if (check(obj[i])) return true;
    }
    return false;
  }
  for (const key of Reflect.ownKeys(obj)) {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || 'get' in desc || 'set' in desc) continue;
    if (check(desc.value)) return true;
  }
  return false;
}

function unwrapResult<T>(
  value: T,
  proxyToOrig: WeakMap<object, object>,
  origToNode: WeakMap<object, TrackNode>,
  rawObjects: WeakSet<object>,
  inProgress: WeakMap<object, object>
): T {
  // Parts without tracked objects are returned as they are: they may be state objects (read out of a
  // `Map`, for example), whose identity matters.
  if (!containsProxy(value, proxyToOrig, origToNode, rawObjects, new WeakSet())) return value;
  const obj = value as unknown as object;
  if (proxyToOrig.has(obj)) {
    const orig = proxyToOrig.get(obj)!;
    const node = origToNode.get(orig);
    if (node) node.compareRef = true;
    return orig as T;
  }
  if (inProgress.has(obj)) return inProgress.get(obj) as T;
  const unwrap = <V>(v: V): V => unwrapResult(v, proxyToOrig, origToNode, rawObjects, inProgress);
  const kind = collectionKind(obj);
  if (kind === 'map') {
    const copy = new Map<unknown, unknown>();
    inProgress.set(obj, copy);
    for (const [k, v] of obj as unknown as Map<unknown, unknown>) copy.set(unwrap(k), unwrap(v));
    return copy as unknown as T;
  }
  if (kind === 'set') {
    const copy = new Set<unknown>();
    inProgress.set(obj, copy);
    for (const v of obj as unknown as Set<unknown>) copy.add(unwrap(v));
    return copy as unknown as T;
  }

  if (Array.isArray(obj)) {
    const copy = new Array(obj.length);
    inProgress.set(obj, copy);
    for (let i = 0; i < obj.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(obj, i)) continue;
      copy[i] = unwrap(obj[i]);
    }
    return copy as unknown as T;
  }

  const proto = Object.getPrototypeOf(obj);
  const copy: Record<string, unknown> = Object.create(proto);
  inProgress.set(obj, copy);
  for (const k of Reflect.ownKeys(obj)) {
    const desc = Object.getOwnPropertyDescriptor(obj, k);
    if (!desc) continue;
    if ('get' in desc || 'set' in desc) {
      Object.defineProperty(copy, k, desc);
      continue;
    }
    Object.defineProperty(copy, k, {
      value: unwrap(desc.value),
      writable: desc.writable,
      enumerable: desc.enumerable,
      configurable: desc.configurable
    });
  }
  return copy as unknown as T;
}

/**
 * Memoized selector that records the nested properties it reads and reuses its result until one
 * of them changes, even when sibling fields do (e.g. a streaming buffer in the same slice).
 *
 * Safely handles frozen/sealed objects (RTK/Immer state; wrapped lazily, without copying),
 * cycles, arrays, `in`/`Object.keys`, `Map`/`Set`/`Date`/`RegExp`/class instances (treated as
 * atomic values), and throwing selectors. State is read-only inside the selector. Comparing
 * tracked values with references from outside the selector (`indexOf(raw)`, `=== raw`) does not
 * match, because tracked objects are proxies during evaluation: compare IDs instead. Return plain
 * data (`Map` and `Set` included), not functions or class instances that hold state objects.
 * `maxSize` values that are not finite fall back to `10`.
 *
 * @example
 * const selectMessages = createProxySelector((s: RootState) => s.chat.messages, { memoize: 'weakmap' });
 * // Re-runs only when `chat.messages` changes, not on `chat.streamingBuffer` token updates.
 * const messages = useSmartSelector(selectMessages, { slice: 'chat' });
 */
export function createProxySelector<S, R>(
  selector: (state: S) => R,
  options: ProxySelectorOptions<R> = {}
): ProxySelectorFunction<S, R> {
  const mode = options.memoize ?? 'lru';
  const rawMaxSize = options.maxSize ?? 10;
  const maxSize = Math.max(1, Number.isFinite(rawMaxSize) ? Math.floor(rawMaxSize) : 10);
  const equalityFn = options.equalityFn ?? Object.is;

  let hits = 0;
  let misses = 0;

  // For `'lru'` mode, keep entries ordered least-recent -> most-recent so the common streaming
  // case checks the last entry in O(1).
  let lruEntries: Array<CacheRecord<R>> = [];

  // For `'weakmap'` mode, map root object refs directly to results and retain one last tracked
  // access tree so consecutive updates with sibling mutations still hit without leaking old roots.
  let weakCache = new WeakMap<object, R>();
  let lastWeakRecord: CacheRecord<R> | undefined;
  let hasLastPrimitive = false;
  let lastPrimitiveInput: unknown;
  let lastPrimitiveResult: R | undefined;

  const evaluateTracked = (
    state: S
  ): { node: TrackNode; nodes?: WeakMap<object, TrackNode>; result: R; proxyable: boolean } => {
    if (!isPlainObjectOrArray(state)) {
      return { node: {}, result: selector(state), proxyable: false };
    }

    const origToProxy = new WeakMap<object, Tracked>();
    const origToNode = new WeakMap<object, TrackNode>();
    const proxyToOrig = new WeakMap<object, object>();
    const rawObjects = new WeakSet<object>();
    let tracking = true;

    const wrap = (orig: object): Tracked => {
      const existing = origToProxy.get(orig);
      if (existing) return existing;

      rawObjects.add(orig);
      const node: TrackNode = { isArray: Array.isArray(orig) };
      // A read after the selector returned means the proxy left it unseen (a closure, a getter, a
      // private field): from now on only the very same object counts as unchanged.
      const escaped = (): void => {
        node.compareRef = true;
      };
      // `isExtensible` is O(1) and, unlike `isFrozen`/`isSealed`, never enumerates keys (which
      // would also trip the top-level tracking proxy of `useSmartSelector`).
      const lazy = !Object.isExtensible(orig);
      const shadow = lazy ? createLazyShadow(orig) : orig;

      const proxy = new Proxy(shadow as Record<PropertyKey, unknown>, {
        get(t, prop, receiver) {
          const exists = Reflect.has(orig, prop);
          const value = Reflect.get(orig, prop, receiver);
          if (!tracking) {
            escaped();
            return value;
          }

          const targetDesc = Object.getOwnPropertyDescriptor(t, prop);
          const canWrapProp =
            !targetDesc || targetDesc.configurable || targetDesc.writable || 'get' in targetDesc;

          if (!node.props) node.props = new Map<PropertyKey, PropRecord>();
          const prevRec = node.props.get(prop);

          if (exists && isPlainObjectOrArray(value) && canWrapProp) {
            const wrappedChild = wrap(value);
            if (!prevRec || !Object.is(prevRec.value, value) || prevRec.child !== wrappedChild.node) {
              if (wrappedChild.placed) wrappedChild.node.shared = true;
              wrappedChild.placed = true;
              node.props.set(prop, { exists, value, child: wrappedChild.node });
            }
            return wrappedChild.proxy;
          }

          // Values from the state never hold proxies: no need to scan them in the result.
          if (typeof value === 'object' && value !== null) rawObjects.add(value);
          node.props.set(prop, { exists, value });
          return value;
        },
        has(t, prop) {
          const result = Reflect.has(orig, prop);
          if (tracking) {
            if (!node.hasProps) node.hasProps = new Map<PropertyKey, boolean>();
            node.hasProps.set(prop, result);
          } else escaped();
          // The lazy shadow is extensible and only holds configurable keys (plus an array's
          // `length`, which `orig` also has), so reporting `orig`'s answer keeps invariants valid.
          return result;
        },
        ownKeys(t) {
          const keys = Reflect.ownKeys(lazy ? orig : t);
          if (tracking) {
            node.ownKeys = keys.slice();
          } else escaped();
          return keys;
        },
        getOwnPropertyDescriptor(t, prop) {
          const origDesc = Reflect.getOwnPropertyDescriptor(orig, prop);
          let desc: PropertyDescriptor | undefined;
          if (!lazy) {
            desc = origDesc;
          } else if (origDesc) {
            desc = Reflect.getOwnPropertyDescriptor(t, prop);
            // Mirror once per evaluation: `orig` is non-extensible state, so a mirrored
            // descriptor stays valid (an array's own `length` comes from the shadow itself).
            if (!desc) {
              // Mirror the property onto the shadow as configurable (the shape the 1.x eager
              // shadow copy reported), so the trap result is compatible with the target.
              const mirrored: PropertyDescriptor =
                'get' in origDesc || 'set' in origDesc
                  ? { get: origDesc.get, set: origDesc.set, enumerable: origDesc.enumerable, configurable: true }
                  : { value: origDesc.value, writable: true, enumerable: origDesc.enumerable, configurable: true };
              Object.defineProperty(t, prop, mirrored);
              desc = mirrored;
            }
          }
          if (tracking) {
            if (!node.descs) node.descs = new Map<PropertyKey, DescRecord>();
            node.descs.set(
              prop,
              origDesc
                ? {
                    exists: true,
                    enumerable: Boolean(origDesc.enumerable),
                    configurable: Boolean(origDesc.configurable),
                    writable: Boolean(origDesc.writable),
                    isAccessor: 'get' in origDesc || 'set' in origDesc
                  }
                : {
                    exists: false,
                    enumerable: false,
                    configurable: false,
                    writable: false,
                    isAccessor: false
                  }
            );
          } else escaped();
          return desc;
        },
        getPrototypeOf(t) {
          const proto = Reflect.getPrototypeOf(t);
          if (tracking) {
            node.hasProto = true;
            node.proto = proto;
          } else escaped();
          return proto;
        },
        set(_t, prop) {
          throw readOnlyError('set', prop);
        },
        deleteProperty(_t, prop) {
          throw readOnlyError('delete', prop);
        },
        defineProperty(_t, prop) {
          throw readOnlyError('define', prop);
        },
        // Without these two, `Object.freeze(s.x)` / `Object.setPrototypeOf(s.x, ...)` would reach
        // the state object itself.
        preventExtensions() {
          throw readOnlyError('freeze, seal or prevent extensions of an object');
        },
        setPrototypeOf() {
          throw readOnlyError('set the prototype of an object');
        }
      });

      const entry: Tracked = { proxy, node, placed: false };
      origToProxy.set(orig, entry);
      origToNode.set(orig, node);
      proxyToOrig.set(proxy, orig);
      return entry;
    };

    const root = wrap(state as unknown as object);
    let rawResult: R;
    try {
      rawResult = selector(root.proxy as unknown as S);
    } finally {
      tracking = false;
    }

    const result = unwrapResult(rawResult, proxyToOrig, origToNode, rawObjects, new WeakMap());
    return { node: root.node, nodes: origToNode, result, proxyable: true };
  };

  const proxySelector = ((state: S): R => {
    const proxyable = isPlainObjectOrArray(state);

    if (mode === 'weakmap') {
      if (proxyable) {
        const obj = state as unknown as object;
        if (weakCache.has(obj)) {
          hits++;
          return weakCache.get(obj)!;
        }
        if (
          lastWeakRecord &&
          !lastWeakRecord.node.compareRef &&
          isNodeUnchanged(lastWeakRecord.node, state, lastWeakRecord.nodes, new Map(), true)
        ) {
          hits++;
          weakCache.set(obj, lastWeakRecord.result);
          return lastWeakRecord.result;
        }
        misses++;
        const { node, nodes, result } = evaluateTracked(state);
        const settled =
          lastWeakRecord && equalityFn(lastWeakRecord.result, result)
            ? lastWeakRecord.result
            : result;
        weakCache.set(obj, settled);
        lastWeakRecord = { rootProxyable: true, node, nodes, result: settled };
        return settled;
      }

      if (typeof state === 'object' && state !== null) {
        const obj = state as unknown as object;
        if (weakCache.has(obj)) {
          hits++;
          return weakCache.get(obj)!;
        }
        misses++;
        const result = selector(state);
        weakCache.set(obj, result);
        return result;
      }

      if (typeof state === 'function') {
        const fn = state as unknown as object;
        if (weakCache.has(fn)) {
          hits++;
          return weakCache.get(fn)!;
        }
        misses++;
        const result = selector(state);
        weakCache.set(fn, result);
        return result;
      }

      if (hasLastPrimitive && Object.is(lastPrimitiveInput, state)) {
        hits++;
        return lastPrimitiveResult as R;
      }
      misses++;
      const result = selector(state);
      const settled =
        hasLastPrimitive && equalityFn(lastPrimitiveResult as R, result)
          ? (lastPrimitiveResult as R)
          : result;
      hasLastPrimitive = true;
      lastPrimitiveInput = state;
      lastPrimitiveResult = settled;
      return settled;
    }

    // `'lru'` mode: scan from most-recent to least-recent
    for (let i = lruEntries.length - 1; i >= 0; i--) {
      const entry = lruEntries[i];
      const matched =
        Object.is(entry.root, state) ||
        (proxyable && entry.rootProxyable && isNodeUnchanged(entry.node, state, entry.nodes, new Map(), true));
      if (matched) {
        hits++;
        if (i !== lruEntries.length - 1) {
          lruEntries.splice(i, 1);
          lruEntries.push(entry);
        }
        return entry.result;
      }
    }

    misses++;
    const evaluated = evaluateTracked(state);
    const prev = lruEntries.length > 0 ? lruEntries[lruEntries.length - 1] : undefined;
    const settled = prev && equalityFn(prev.result, evaluated.result) ? prev.result : evaluated.result;
    lruEntries.push({
      root: state,
      rootProxyable: evaluated.proxyable,
      node: evaluated.node,
      nodes: evaluated.nodes,
      result: settled
    });
    if (lruEntries.length > maxSize) {
      lruEntries.shift();
    }
    return settled;
  }) as ProxySelectorFunction<S, R>;

  proxySelector.clearCache = () => {
    lruEntries = [];
    weakCache = new WeakMap<object, R>();
    lastWeakRecord = undefined;
    hasLastPrimitive = false;
    lastPrimitiveInput = undefined;
    lastPrimitiveResult = undefined;
    hits = 0;
    misses = 0;
  };

  proxySelector.getStats = () => ({
    hits,
    misses,
    size: mode === 'weakmap' ? 0 : lruEntries.length
  });

  return proxySelector;
}
