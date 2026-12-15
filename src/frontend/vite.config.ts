/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, isPreview }) => ({
  // The site is a GitHub Pages project page, served under the repository's
  // name (ADR 0003); `pnpm preview` serves the build the same way. The dev
  // server and the tests stay at the root.
  base: command === 'build' || isPreview ? '/freighter-viewer/' : '/',
  plugins: [react()],
  build: {
    // three.js, React Three Fiber and drei alone minify to about 1.1 MB
    // (about 320 kB gzipped). Warn only past that; code splitting and lazy
    // loading are Phase 5 work (CLAUDE.md §5.3).
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
  },
}))
