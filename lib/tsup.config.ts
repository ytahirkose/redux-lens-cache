import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  dts: true,
  sourcemap: true,
  format: ['esm', 'cjs'],
  clean: true,
  splitting: false,
  minify: true,
  treeshake: true,
  target: 'es2020',
  outExtension({ format }) {
    return {
      js: format === 'cjs' ? '.cjs' : '.js'
    };
  },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-redux', 'redux', '@reduxjs/toolkit']
});
