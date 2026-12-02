import { execSync } from 'node:child_process';

/** Builds the debug app (frontend embedded) unless E2E_SKIP_BUILD=1. */
export default function globalSetup(): void {
  if (process.env.E2E_SKIP_BUILD === '1') return;
  execSync('npm run app:build', { stdio: 'inherit' });
}
