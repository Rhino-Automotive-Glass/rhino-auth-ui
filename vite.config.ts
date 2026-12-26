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
      entry: {
        index: resolve(__dirname, 'src/index.ts'),
        server: resolve(__dirname, 'src/server/index.ts'),
        deployment: resolve(__dirname, 'src/deployment.ts'),
      },
      formats: ['es', 'cjs'],
      // "type": "module" makes Node read every .js file as ESM, so the
      // CommonJS build needs the .cjs extension.
      fileName: (format, entryName) =>
        `${entryName}.${format === 'es' ? 'js' : 'cjs'}`,
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'next',
        'next/image',
        'next/link',
        'next/navigation',
        'next/server',
        '@supabase/ssr',
        '@supabase/supabase-js',
      ],
      output: {
        // Rollup drops the per-file 'use client' directives when it bundles,
        // so restore it for the client entry, whose exports are client
        // components. The server entry must not have it: route handlers and
        // proxies would get client references instead of functions.
        banner: (chunk) =>
          chunk.isEntry && chunk.name === 'index' ? "'use client';" : '',
        // next has no "exports" map, so Node's ESM loader (used by Vitest and
        // other unbundled tools in consuming apps) needs the file extension.
        paths: {
          'next/image': 'next/image.js',
          'next/link': 'next/link.js',
          'next/navigation': 'next/navigation.js',
          'next/server': 'next/server.js',
        },
      },
    },
  },
})
