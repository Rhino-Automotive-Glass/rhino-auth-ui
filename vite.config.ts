import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import dts from 'vite-plugin-dts'
import { resolve } from 'path'

export default defineConfig({
  plugins: [
    react(),
    dts({
      rollupTypes: true,
      include: ['src'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/test'],
    }),
  ],
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      formats: ['es', 'cjs'],
      // "type": "module" makes Node read every .js file as ESM, so the
      // CommonJS build needs the .cjs extension.
      fileName: (format) => (format === 'es' ? 'index.js' : 'index.cjs'),
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'next',
        'next/image',
        'next/navigation',
        '@supabase/supabase-js',
      ],
      output: {
        // Rollup drops the per-file 'use client' directives when it bundles,
        // so restore it for the whole bundle: every export is a client
        // component.
        banner: "'use client';",
        // next has no "exports" map, so Node's ESM loader (used by Vitest and
        // other unbundled tools in consuming apps) needs the file extension.
        paths: {
          'next/image': 'next/image.js',
          'next/navigation': 'next/navigation.js',
        },
      },
    },
  },
})
