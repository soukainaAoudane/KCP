import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

/** Applies the real migrations to the TEST database before the integration tests run. */
export default function setup(): void {
  config();
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) {
    console.warn('\n[tests] TEST_DATABASE_URL absente : les tests d’intégration PostgreSQL seront IGNORÉS.\n');
    return;
  }
  if (testUrl === process.env.DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL doit être différente de DATABASE_URL (les tests vident la base).');
  }
  if (!/test/i.test(new URL(testUrl).pathname)) {
    throw new Error('Par sécurité, le nom de la base de test doit contenir « test ».');
  }
  execSync('npx prisma migrate deploy', {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'inherit',
  });
}
