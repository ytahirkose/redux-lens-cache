import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  dts: true,
  sourcemap: true,
  format: ['esm', 'cjs'],
  clean: true,
  splitting: false,
  minify: false,
  target: 'es2020',
});
