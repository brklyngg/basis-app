import { defineConfig } from 'vitest/config';
import path from 'path';

// Ensure consistent date handling across timezones
// (financial-statement.ts uses new Date() with date-only strings which are parsed as UTC)
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
