import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import { client, startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
before(async () => {
  ctx = await startTestApp({ AUTH_THROTTLE_LIMIT: '3' });
});
after(() => ctx.close());

it('throttles repeated login attempts with RATE_LIMITED', async () => {
  const api = client(ctx.baseUrl);
  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) {
    const r = await api('POST', '/auth/login', { body: { email: 'nobody@example.com', password: 'wrong-password' } });
    statuses.push(r.status);
    if (r.status === 429) assert.equal(r.body.code, 'RATE_LIMITED');
  }
  assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
});
