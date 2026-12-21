/**
 * Returns `true` when running a non-production build.
 *
 * `process.env.NODE_ENV` is written out literally so bundlers (Vite, webpack, esbuild, Next.js)
 * can statically replace it. In environments with no `process` global and no bundler
 * replacement (native browser ESM), the `ReferenceError` is caught and the build is treated
 * as production, so dev-only warnings are silently skipped.
 */
export function isDevEnv(): boolean {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return false;
  }
}
