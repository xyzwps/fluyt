import { defineConfig } from 'vitest/config'

// Unit tests live under src/**/tests.
export default defineConfig({
  test: {
    include: ['src/**/tests/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**']
  }
})
