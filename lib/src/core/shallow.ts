export function isObjectLike(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null;
}

export function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (!isObjectLike(a) || !isObjectLike(b)) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

export function diffTopLevel(prev: any, next: any, paths?: string[]): string[] {
  if (Object.is(prev, next)) return [];
  if (!isObjectLike(prev) || !isObjectLike(next)) return ['__root__'];
  const dirty: string[] = [];
  if (paths && paths.length > 0) {
    for (const k of paths) {
      if (!Object.is(prev[k], next[k])) dirty.push(k);
    }
    return dirty;
  }
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const k of keys) {
    if (!Object.is(prev[k], next[k])) dirty.push(k);
  }
  return dirty;
}
