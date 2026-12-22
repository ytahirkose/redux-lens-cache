/** Stable docs anchor appended to dev warnings/errors so humans and coding agents can self-correct. */
export const TROUBLESHOOTING_URL =
  'https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#troubleshooting';

/** `" (selectorName)"` when the function has a useful name, otherwise `''`. */
export function describeFn(fn: unknown): string {
  const name = typeof fn === 'function' ? (fn as { name?: unknown }).name : undefined;
  return typeof name === 'string' && name !== '' && name !== 'anonymous' ? ` (${name})` : '';
}
