import { readFile, writeFile } from 'node:fs/promises';
import { defineConfig } from 'tsup';

const CLIENT_DIRECTIVE = '"use client";\n';

async function prependClientDirective(file: string): Promise<void> {
  const code = await readFile(file, 'utf8');
  if (!code.startsWith('"use client";') && !code.startsWith("'use client';")) {
    await writeFile(file, CLIENT_DIRECTIVE + code, 'utf8');
    const mapFile = `${file}.map`;
    try {
      const rawMap = await readFile(mapFile, 'utf8');
      const parsed = JSON.parse(rawMap) as { mappings?: string };
      if (typeof parsed.mappings === 'string') {
        parsed.mappings = `;${parsed.mappings}`;
        await writeFile(mapFile, JSON.stringify(parsed), 'utf8');
      }
    } catch {
      // ignore if sourcemap file is not present
    }
  }
}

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
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-redux', 'redux', '@reduxjs/toolkit'],
  async onSuccess() {
    // Rollup (used by `treeshake: true`) strips esbuild's `banner` directive, so apply it post-bundle.
    await Promise.all([
      prependClientDirective('dist/index.js'),
      prependClientDirective('dist/index.cjs')
    ]);
  }
});
