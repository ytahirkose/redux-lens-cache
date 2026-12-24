export function isObjectLike(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null;
}

/**
 * `true` for arrays and objects whose prototype is `Object.prototype` or `null`.
 * Never throws: a revoked `Proxy` (whose `Array.isArray` / `getPrototypeOf` throw) is reported as
 * `false`, so selectors treat it as an opaque value like a plain selector would.
 */
export function isPlainObjectOrArray(x: unknown): x is Record<PropertyKey, unknown> {
  if (typeof x !== 'object' || x === null) return false;
  try {
    if (Array.isArray(x)) return true;
    const proto = Object.getPrototypeOf(x);
    return proto === Object.prototype || proto === null;
  } catch {
    return false;
  }
}

const hasOwn = Object.prototype.hasOwnProperty;

/**
 * `true` for a revoked `Proxy`: `Array.isArray` throws only for those. Such values cannot be
 * inspected, so they are compared by reference only.
 */
export function isRevokedProxy(x: object): boolean {
  try {
    Array.isArray(x);
    return false;
  } catch {
    return true;
  }
}

function isSpecialBuiltin(x: object): boolean {
  return (
    x instanceof Date ||
    x instanceof RegExp ||
    x instanceof Map ||
    x instanceof Set ||
    x instanceof ArrayBuffer ||
    ArrayBuffer.isView(x)
  );
}

/** `ArrayBuffer`, `DataView`, `WeakMap`, `WeakSet`: values that hold no own enumerable keys. */
function isOpaqueBuiltin(x: object): boolean {
  return (
    x instanceof ArrayBuffer ||
    x instanceof DataView ||
    x instanceof WeakMap ||
    x instanceof WeakSet
  );
}

/**
 * `true` for arrays and for objects whose prototype is `null` or a root prototype (`Object.prototype`
 * of this or another realm). Class instances and built-ins such as `Error` or `URL` are not plain.
 */
function isPlainLike(x: object): boolean {
  if (Array.isArray(x)) return true;
  const proto = Object.getPrototypeOf(x);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

/**
 * Shallow equality: `Object.is` on own enumerable keys of objects and on array items.
 * `Date`, `RegExp`, `Map` and `Set` are compared by content, typed arrays by constructor, length
 * and items; `ArrayBuffer`, `DataView`, `WeakMap` and `WeakSet` by reference. Two different objects
 * without own enumerable keys are equal only when both are plain (e.g. `{}`), so key-less
 * instances (`Blob`, `URL`, `Error`, classes with `#private` fields) compare by reference. Arrays
 * never equal plain objects.
 *
 * @example
 * useSmartSelector((s: RootState) => ({ a: s.x.a, b: s.y.b }), { equalityFn: shallowEqual });
 */
export function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (!isObjectLike(a) || !isObjectLike(b)) return false;
  if (isRevokedProxy(a) || isRevokedProxy(b)) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (hasOwn.call(a, i) !== hasOwn.call(b, i)) return false;
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }

  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
  }

  if (a instanceof RegExp || b instanceof RegExp) {
    return a instanceof RegExp && b instanceof RegExp && a.source === b.source && a.flags === b.flags;
  }

  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) return false;
    for (const [k, v] of a) {
      if (!b.has(k) || !Object.is(v, b.get(k))) return false;
    }
    return true;
  }

  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false;
    for (const v of a) {
      if (!b.has(v)) return false;
    }
    return true;
  }

  // Their contents are not own enumerable keys, so a key comparison would call any two of them
  // equal. Compare by reference (already known to differ).
  if (isOpaqueBuiltin(a) || isOpaqueBuiltin(b)) return false;

  // Typed arrays: constructor, length and an index loop (Object.keys would build one string per
  // item). Items use `Object.is`, as the key comparison did (NaN equals NaN, 0 differs from -0).
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b)) return false;
    const ta = a as unknown as ArrayLike<unknown>;
    const tb = b as unknown as ArrayLike<unknown>;
    // A DataView has no `length` (a cross-realm one also fails `instanceof DataView` above).
    if (ta.length === undefined || tb.length === undefined) return false;
    if (a.constructor !== b.constructor || ta.length !== tb.length) return false;
    for (let i = 0; i < ta.length; i++) {
      if (!Object.is(ta[i], tb[i])) return false;
    }
    return true;
  }

  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  // No keys to compare: only two plain objects are equal; anything else keeps its data elsewhere.
  if (aKeys.length === 0 && !(isPlainLike(a) && isPlainLike(b))) return false;
  for (const k of aKeys) {
    if (!hasOwn.call(b, k)) return false;
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

/**
 * Returns the own top-level keys whose values differ (`Object.is`) between two state objects,
 * limited to `paths` when given. Returns `['__root__']` for primitives and non-plain built-ins.
 *
 * @example
 * diffTopLevel({ a: 1, b: 2 }, { a: 1, b: 3 }); // ['b']
 */
export function diffTopLevel(prev: any, next: any, paths?: string[]): string[] {
  if (Object.is(prev, next)) return [];
  if (!isObjectLike(prev) || !isObjectLike(next)) return ['__root__'];
  if (isRevokedProxy(prev) || isRevokedProxy(next)) return ['__root__'];
  const dirty: string[] = [];
  if (paths && paths.length > 0) {
    for (const k of paths) {
      const prevHas = hasOwn.call(prev, k);
      const nextHas = hasOwn.call(next, k);
      if (prevHas !== nextHas || (prevHas && !Object.is(prev[k], next[k]))) {
        dirty.push(k);
      }
    }
    return dirty;
  }
  if (isSpecialBuiltin(prev) || isSpecialBuiltin(next)) {
    return ['__root__'];
  }
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const k of keys) {
    const prevHas = hasOwn.call(prev, k);
    const nextHas = hasOwn.call(next, k);
    if (prevHas !== nextHas || (prevHas && !Object.is(prev[k], next[k]))) {
      dirty.push(k);
    }
  }
  return dirty;
}
