import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLocalDemoDatabase, verifyLocalDemoDatabase } from '../scripts/lib/localDemoDatabase.js';
test('demo guard rejects remote, tunneled production names and production modes', () => {
  for (const env of [
    { DATABASE_URL: 'postgresql://remote/db' },
    { DATABASE_URL: 'postgresql://localhost/showroom' },
    { DATABASE_URL: 'postgresql://localhost/production' },
    { DATABASE_URL: 'postgresql://localhost/dev', NODE_ENV: 'production' },
    { DATABASE_URL: 'postgresql://localhost/dev', SHOWROOM_ENVIRONMENT: 'staging' },
  ]) assert.throws(() => assertLocalDemoDatabase(env), /local development/);
});
test('demo guard verifies actual server identity as well as connection URL', async () => {
  const env = { DATABASE_URL: 'postgresql://localhost/review' };
  await assert.rejects(verifyLocalDemoDatabase({ $queryRaw: async () => [{ address: '10.0.0.1', database: 'review' }] }, env));
  await assert.rejects(verifyLocalDemoDatabase({ $queryRaw: async () => [{ address: '127.0.0.1', database: 'showroom' }] }, env));
  await verifyLocalDemoDatabase({ $queryRaw: async () => [{ address: '127.0.0.1', database: 'review' }] }, env);
});
