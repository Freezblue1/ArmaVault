import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    projects: [
      { extends: true, test: { name: 'core', include: ['tests/unit/**/*.test.ts'], exclude: ['tests/unit/ui/**'], environment: 'node' } },
      { extends: true, test: { name: 'ui', include: ['tests/unit/ui/**/*.test.{ts,tsx}'], environment: 'jsdom', setupFiles: ['tests/unit/ui/setup.ts'] } },
    ],
  },
});
