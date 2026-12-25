import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { testTimeout: 120_000 },
  base: './',
  build: { assetsInlineLimit: 1_000_000, modulePreload: false, chunkSizeWarningLimit: 800 },
})
